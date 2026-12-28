import { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import { assess, choicesOf, compareGrades } from '../engine/assessment.ts'
import { fingeringSignature, pinsFor } from '../engine/explore.ts'
import { barTimes } from '../engine/book.ts'
import { markedXML, notationFor } from '../engine/musicxml.ts'
import type { Result } from '../engine/simulate.ts'
import {
  completeFingering,
  pitchName,
  requiredHand,
  sides,
  type Choice,
  type PinMap,
  type Pin,
  fitsPin,
  fingeringConflict,
  handOnly,
  type FingeringMap,
  type Notation,
  type Side,
} from '../engine/types.ts'
import Simulator from '../worker.ts?worker&inline'
import { musicalClock } from '../engine/grid.ts'
import { percent, showComfort } from './score.ts'
import { pedalStaff } from './pedals.ts'

const $ = (id: string) => document.getElementById(id)!
const button = (id: string) => $(id) as HTMLButtonElement
const digit = (f?: Pin) => (f ? (f.side === 'left' ? 'L' : 'R') + (f.finger ?? '·') : '–')
type Evaluation = ReturnType<typeof assess>
type Trial = { label: string; result: Result; grade: Evaluation; choices: FingeringMap }
type Reference = { choices: FingeringMap; plan?: Result['solution'] }
type Simulation = { kind: 'preview'; label: string; reference: Reference } |
  { kind: 'auto' | 'edit'; fixed: PinMap } | { kind: 'search' }

export function sheetMusic(
  seek: (t: number, adjacent?: boolean) => void,
  apply: (r: Result) => void,
  save: (xml: string) => void,
  notify: (text: string) => void,
  hideTraces: () => void,
) {
  const panel = $('sheet'),
    staffLock = $('sheet-staff-lock') as HTMLInputElement,
    compareWith = $('compare-fingering') as HTMLSelectElement,
    playback = $('playback-fingering') as HTMLSelectElement,
    paper = $('paper'),
    page = $('page'),
    engraving = $('engraving'),
    labels = $('annotations')
  let clock: ReturnType<typeof musicalClock>
  let automatic: Trial,
    initial: Result,
    best: Trial | undefined,
    bestFit: Trial | undefined,
    current: Trial,
    preview: Pick<Trial, 'label' | 'result'> | undefined,
    pins: PinMap = {},
    handOverride: Side | undefined,
    draft: PinMap = {},
    played: FingeringMap = {}
  let source: Notation | undefined,
    selected = 0,
    t = 0,
    renderId = 0,
    layoutKey = ''
  let grade: Evaluation | undefined,
    job: Worker | undefined,
    pending: Simulation | undefined,
    status = ''
  const seen = new Map<string, string>()
  const references = new Map<string, Reference>()
  const excluded = new Set<string>()
  const edits: { id: number; previous?: Pin }[] = []
  const heads = new Map<number, SVGElement[]>(),
    marks = new Map<number, HTMLButtonElement>()
  const buttons = new Map<HTMLButtonElement, Choice>()
  let playing = new Set<number>()
  let syncPedal: ((time: number) => void) | undefined

  function addReference(label: string, choices: FingeringMap, plan?: Result['solution']) {
    if (!references.has(label)) {
      compareWith.add(new Option(label, label))
      playback.add(new Option(label === 'MusicXML' ? 'Reference' : label, label))
    }
    // Keep compact plans, not a full set of 360 Hz frames for every trial.
    references.set(label, { choices, plan })
  }
  function reportReference() {
    const label = compareWith.value || 'MusicXML'
    const choices = references.get(label)?.choices
    return choices && { label, choices }
  }
  compareWith.onchange = () => {
    update()
    panel.focus({ preventScroll: true })
  }
  function sharedLabel(id: number) {
    const count = initial.score.unisons?.[id]
    return count ? count + ' voices · 1 key' : ''
  }
  // Passage previews reuse the same result object on return. Keep the
  // original reference score and pending pins attached to that replay.
  function snapshot() {
    return { automatic, current, preview, best, bestFit, draft, grade, selected, edits: [...edits], seen: [...seen],
      references: [...references], comparison: compareWith.value }
  }
  const previews = new WeakMap<Result, ReturnType<typeof snapshot>>()
  function lockedHand() {
    const n = initial.score.notes[selected]
    return requiredHand({ ...n, handPin: handOnly(pins[n.id]) }, initial.settings)
  }
  function entryHand(id: number): Side {
    const locked = lockedHand()
    if (locked) return locked
    if (handOverride) return handOverride
    if (pins[id]) return pins[id].side
    // Both written copies edit the same hand, including cross-staff voices.
    if (initial.score.unisons?.[id] && draft[id]) return draft[id].side
    return source?.staffHands[id] ?? draft[id]?.side ?? 'right'
  }
  // The comparison remains relative to the overall best. Loading a result
  // must also respect the user's current constraints.
  function compatible(trial: Trial) {
    if (!Object.entries(pins).every(([id, f]) => fitsPin(trial.choices[+id], f))) return false
    return trial.result.solution.assignments.every((n) => {
      const required = requiredHand({ ...n, handPin: handOnly(pins[n.id]) }, initial.settings)
      return !required || required === n.side
    })
  }
  function consider(trial?: Trial) {
    if (
      trial?.grade.possible &&
      compatible(trial) &&
      (!bestFit || compareGrades(trial.grade, bestFit.grade) < 0)
    )
      bestFit = trial
  }
  function refreshBestFit() {
    if (bestFit && !compatible(bestFit)) bestFit = undefined
    consider(best)
    consider(automatic)
    consider(current)
    // A previous search may have discarded a candidate that is now the
    // best match. Only skip trials we can still load for the new pins.
    excluded.clear()
    for (const trial of [bestFit, current, automatic])
      if (trial && compatible(trial)) excluded.add(fingeringSignature(trial.result.solution))
  }
  function compare(result: Result) {
    const signature = fingeringSignature(result.solution)
    const label = seen.get(signature) ?? (result.search.reference ? 'MusicXML' : seen.size ? 'Trial ' + seen.size : 'Initial')
    const trial = { label, result, grade: assess(result), choices: choicesOf(result) }
    if (trial.grade.possible && (!best || compareGrades(trial.grade, best.grade) < 0)) best = trial
    consider(trial)
    if (!seen.has(signature) && !result.search.reference) addReference(label, trial.choices, result.solution)
    seen.set(signature, label)
    excluded.add(signature)
    return trial
  }
  function update() {
    if (!initial) return
    const searching = pending?.kind === 'search'
    const lockedEdits = searching || pending?.kind === 'edit'
    const autoSolving = pending?.kind === 'auto'
    const previewing = pending?.kind === 'preview' ? pending.label : undefined
    playback.disabled = !!job && !previewing
    playback.setAttribute('aria-busy', String(!!job))
    playback.value = previewing ?? preview?.label ?? current.label
    $('playback-status').textContent = previewing ? 'Preparing preview…' : autoSolving ? 'Solving pins…' :
      preview ? 'Preview · Sheet: ' + current.label : ''
    $('cancel-preview').hidden = !autoSolving && !previewing
    const n = initial.score.notes[selected]
    const shared = sharedLabel(n.id)
    $('note-name').textContent = source?.labels[n.id] ?? pitchName(n.pitch)
    $('note-name').title =
      'Note ' + (selected + 1) + ' · ' + clock.label(n.start) + (shared ? ' · ' + shared : '')
    const f = draft[n.id]
    const side = entryHand(n.id)
    const locked = lockedHand()
    staffLock.checked = initial.settings.lockStaffHands !== false
    staffLock.disabled = lockedEdits || initial.settings.mode !== 'both'
    $('entry-hand').textContent = side === 'left' ? 'L' : 'R'
    $('entry-hand').className = side
    $('entry-hand').title = 'Type 1–5 for the ' + side + ' hand' + (locked ? '' : ', or L / R to change hand')
    for (const hand of sides) {
      const el = button('pin-' + hand)
      el.disabled = lockedEdits || (initial.settings.mode !== 'both' && initial.settings.mode !== hand)
      el.setAttribute('aria-pressed', String(pins[n.id]?.side === hand && !pins[n.id]?.finger))
    }
    const fixed = !!pins[n.id]
    const count = Object.keys(pins).length
    $('pin-count').hidden = !count
    $('pin-count').textContent = count + ' pinned'
    const pin = button('pin-current')
    pin.textContent = fixed ? 'Unpin' : 'Pin'
    pin.disabled = lockedEdits || !f
    pin.setAttribute('aria-pressed', String(fixed))
    pin.title = fixed
      ? 'Release ' + (pins[n.id].finger ? digit(f) : pins[n.id].side + ' hand') + ' (Delete, Backspace or 0)'
      : 'Pin the displayed finger ' + digit(f)
    for (const [el, choice] of buttons) {
      el.setAttribute('aria-pressed', String(digit(choice) === digit(f)))
      el.disabled = lockedEdits || (!!locked && choice.side !== locked)
      const shortcut = choice.side === side ? String(choice.finger) : digit(choice)[0] + ' then ' + choice.finger
      el.title = 'Pin ' + choice.side + ' finger ' + choice.finger +
        (locked && choice.side !== locked ? ' · Hand locked' : ' (' + shortcut + ')')
    }
    button('note-prev').disabled = selected === 0
    button('note-next').disabled = selected === initial.score.notes.length - 1
    button('undo-finger').disabled = !edits.length || lockedEdits
    button('solve-free').disabled = !!job
    button('score-fingers').disabled = searching || !!previewing
    button('score-fingers').textContent = lockedEdits && !searching ? 'Cancel' : 'Score fingering'
    button('auto-fingers').disabled = lockedEdits
    button('auto-fingers').textContent = count ? 'Clear pins' : automatic.result.search.reference ? 'Reset' : 'Auto'
    button('auto-fingers').title = automatic.result.search.reference ?
      'Clear all pins and restore the reference fingering' : 'Clear all pins and restore the initial automatic fingering'
    button('find-best').textContent = searching ? 'Stop search' : 'Search'
    button('find-best').disabled = !!job && !searching
    button('restore-best').disabled = !!job || !bestFit
    button('restore-best').textContent = bestFit && bestFit !== best ? 'Use best fit' : 'Use best'
    button('restore-best').title = bestFit
      ? 'Best with these pins · ' + percent(bestFit.grade.comfort)
      : 'No feasible result yet for these pins'
    const state = $('feasible')
    state.className = !grade ? 'draft' : grade.possible && grade.contactPassed ? '' : 'bad'
    state.textContent = !grade
      ? job && !searching
        ? 'Simulating…'
        : 'Unscored changes'
      : grade.possible
        ? grade.contactPassed ? 'Possible' : 'Contact checks failed'
        : 'Impossible in model'
    showComfort($('comfort'), grade?.possible ? grade.comfort : undefined,
      grade?.reason || 'Replay unchanged', 'Ergonomics ')
    const comparison: string[] = []
    if (!best) comparison.push('No feasible solution yet')
    else if (seen.size > 1 || grade !== best.grade) comparison.push('Best ' + percent(best.grade.comfort))
    if (grade?.sharedShortfallMs) comparison.push('Shared holds short by ' + grade.sharedShortfallMs + ' ms')
    if (seen.size > 1) {
      if (automatic.grade.possible && automatic !== best && automatic.grade !== grade)
        comparison.push('Auto ' + percent(automatic.grade.comfort))
      comparison.push(seen.size + ' tested')
    }
    $('best-score').textContent = comparison.join(' · ')
    $('sheet-hint').classList.toggle('shared', !!shared)
    $('sheet-hint').textContent = status || shared ||
      (grade && !grade.possible
        ? grade === current.grade ? 'Replay failed checks' : 'Previous replay retained'
        : '')
    const failed = new Set(grade?.failed)
    const reference = references.get(compareWith.value)?.choices
    let conflicts = 0
    for (const { id } of initial.score.notes) {
      const f = draft[id]
      const other = reference?.[id]
      const conflict = fingeringConflict(f, other)
      if (conflict) conflicts++
      const el = marks.get(id)
      if (!el) continue
      el.classList.toggle('conflict', conflict)
      el.classList.toggle('matched', !!reference && !conflict)
      const description = el.dataset.noteLabel + ' · ' + digit(f) +
        (pins[id] ? (pins[id].finger ? ' pinned' : ' hand pinned') : ' suggested') +
        (reference ? ' · Reference ' + digit(other) + (conflict ? ' · Conflict' : '') : '')
      el.title = description
      const normal = f?.finger && source?.staffHands[id] === f.side
      const label = normal ? String(f.finger) : digit(f)
      if (el.textContent !== label) el.textContent = label
      el.classList.toggle('compact', !!normal)
      el.classList.toggle('hand-only', !!pins[id] && !pins[id].finger)
      el.dataset.fingering = digit(f)
      for (const side of sides) el.classList.toggle(side, f?.side === side)
      el.classList.toggle('pinned', !!pins[id])
      el.classList.toggle('failed', failed.has(id))
      el.classList.toggle('changed', digit(f) !== digit(played[id]))
      el.classList.toggle('selected', id === n.id)
      el.classList.toggle('playing', playing.has(id))
      el.setAttribute('aria-pressed', String(id === n.id))
      el.setAttribute('aria-label', description)
    }
    $('comparison-status').textContent = reference
      ? conflicts + (conflicts === 1 ? ' conflict' : ' conflicts') + ' · Displayed ' + digit(f) + ' · Reference ' + digit(reference[n.id])
      : ''
    for (const [id, els] of heads) for (const el of els) el.classList.toggle('selected', n.id === id)
  }
  function reveal(id: number, mode: 'selection' | 'replay' | 'seek' = 'selection') {
    const el = marks.get(id)
    if (!el) return
    // Both staves share one horizontal system. Playback must never chase
    // the fingering labels above and below it or undo manual vertical scroll.
    if (mode === 'selection') {
      const visible = paper.clientHeight - $('pedal-staff').offsetHeight
      const top = el.offsetTop - 4, bottom = el.offsetTop + el.offsetHeight + 4
      if (top < paper.scrollTop) paper.scrollTop = top
      else if (bottom > paper.scrollTop + visible) paper.scrollTop = bottom - visible
    }
    const replay = mode === 'replay'
    const x = el.getBoundingClientRect().left - paper.getBoundingClientRect().left
    if (x < 0 || x + el.offsetWidth > paper.clientWidth - (replay ? 36 : 0)) {
      paper.scrollTo({ left: paper.scrollLeft + x - paper.clientWidth * .3, behavior: replay ? 'smooth' : 'instant' })
    }
  }
  const barJump = $('jump-to-bar') as HTMLSelectElement
  let starts: number[] = []
  barJump.onchange = () => {
    const start = starts[barJump.selectedIndex]
    const end = starts[barJump.selectedIndex + 1]
    const i = initial.score.notes.findIndex((n) => n.start >= start - 1e-6 && n.start < end - 1e-6)
    if (i >= 0) select(i)
    else {
      seek(start)
      const bar = engraving.querySelector('.osmd-staffline')?.querySelectorAll('.vf-stave')[
        barJump.selectedIndex
      ]
      bar?.scrollIntoView({ block: 'nearest', inline: 'center' })
    }
  }
  function select(index: number, clicked = false) {
    handOverride = undefined
    if (!job) status = ''
    const { notes } = initial.score
    const from = playing.has(notes[selected].id) ? selected : notes.findLastIndex(n => n.start <= t + .001)
    selected = index
    const n = notes[index]
    seek(n.start, from >= 0 && Math.abs(index - from) === 1)
    update()
    if (!clicked) reveal(n.id)
  }
  function revert(id: number) {
    const n = initial.score.notes.find((note) => note.id === id)!
    const hand = requiredHand(n, initial.settings)
    return hand && played[id]?.side !== hand ? automatic.choices[id] : played[id]
  }
  function changed() {
    if (job) cancel()
    handOverride = undefined
    status = ''
    refreshBestFit()
    if ((!Object.keys(pins).length || automatic.grade.possible) && compatible(automatic)) use(automatic)
    else {
      run({ kind: 'auto', fixed: pins })
      refreshLayout()
    }
  }
  function pinnedLayout() {
    return Object.entries(pins).filter(([id, pin]) => pin.side !== source?.staffHands[+id])
      .map(([id, pin]) => id + ':' + pin.side).sort().join(',')
  }
  function refreshLayout() {
    if (source && !panel.hidden && layoutKey !== pinnedLayout()) void render()
  }
  function setPin(choice?: Pin) {
    const id = initial.score.notes[selected].id
    const previous = pins[id]
    if (choice?.finger && handOnly(previous) === choice.side) choice = { ...choice, overrideStaff: true }
    if (digit(previous) !== digit(choice)) {
      edits.push({ id, previous })
      if (choice) pins[id] = choice
      else delete pins[id]
      draft[id] = choice ?? revert(id)
      changed()
    }
  }
  function pinHand(side: Side) {
    const pinned = pins[initial.score.notes[selected].id]
    setPin(pinned?.side === side && !pinned.finger ? undefined : { side })
    panel.focus({ preventScroll: true })
  }
  for (const side of sides) button('pin-' + side).onclick = () => pinHand(side)
  for (const side of sides)
    for (let finger = 1; finger <= 5; finger++) {
      const el = document.createElement('button')
      const choice = { side, finger }
      el.className = side
      el.textContent = digit(choice)
      buttons.set(el, choice)
      el.onclick = () => setPin(choice)
      $('fingers').append(el)
    }
  $('note-prev').onclick = () => select(selected - 1)
  $('note-next').onclick = () => select(selected + 1)
  $('pin-current').onclick = () => {
    const id = initial.score.notes[selected].id
    setPin(pins[id] ? undefined : draft[id])
  }
  $('undo-finger').onclick = () => {
    const e = edits.pop()!
    if (e.previous) pins[e.id] = e.previous
    else delete pins[e.id]
    draft[e.id] = e.previous ?? revert(e.id)
    changed()
    select(initial.score.notes.findIndex((n) => n.id === e.id))
  }
  function cancel() {
    job?.terminate()
    job = undefined
    pending = undefined
    status = ''
    update()
  }
  function use(trial: Trial) {
    if (!compatible(trial)) return
    const reload = preview || current !== trial
    preview = undefined
    handOverride = undefined
    current = trial
    grade = trial.grade
    played = trial.choices
    draft = { ...played }
    if (reload) apply(trial.result)
    update()
    refreshLayout()
  }
  $('auto-fingers').onclick = () => {
    if (job) cancel()
    status = ''
    pins = {}
    edits.length = 0
    refreshBestFit()
    use(automatic)
  }
  $('restore-best').onclick = () => {
    status = ''
    if (bestFit) use(bestFit)
  }
  $('save-xml').onclick = () => {
    try {
      if (initial) save(markedXML(source ?? notationFor(initial.score, current.choices), draft, false, pins))
    } catch (e) {
      notify((e as Error).message)
    }
  }
  function playPreview(label: string, result: Result) {
    preview = label === current.label ? undefined : { label, result }
    apply(result)
    update()
  }
  playback.onchange = () => {
    const label = playback.value
    if (job) cancel()
    playback.blur()
    const cached = [current, automatic, best, bestFit].find(trial => trial?.label === label)
    if (cached && (cached === current || cached === automatic || cached.grade.possible)) {
      playPreview(label, cached.result)
      return
    }
    run({ kind: 'preview', label, reference: references.get(label)! })
  }
  $('cancel-preview').onclick = cancel
  function run(request: Simulation) {
    if (job) cancel()
    const { score, settings } = initial
    const worker = (job = new Simulator())
    handOverride = undefined
    pending = request
    const before = excluded.size
    status = request.kind === 'search' ? 'Comparing candidates…' :
      request.kind === 'preview' ? 'Preparing preview…' : 'Solving fingering…'
    if ('fixed' in request) grade = undefined
    update()
    worker.onerror = () => {
      if (worker !== job) return
      cancel()
      notify('Simulation could not start. Try a shorter passage.')
    }
    worker.onmessage = ({ data }) => {
      if (worker !== job) return
      if (data.kind === 'candidate') {
        compare(data.candidate.result)
        update()
        return
      }
      cancel()
      if (request.kind === 'preview') {
        const check = data.error ? undefined : assess(data.result)
        if (!check?.possible)
          notify('Preview unavailable · ' + (data.error || check?.reason || 'Impossible in model') + ' · Previous replay retained')
        else playPreview(request.label, data.result)
        return
      }
      if (data.error) {
        if ('fixed' in request || Object.keys(pins).length)
          grade = {
            failed: [],
            possible: false,
            contactPassed: false,
            comfort: 0,
            handComfort: 0,
            pedalPenalty: initial.pedaling.penalty,
            sharedShortfallMs: 0,
            fidelityError: Infinity,
            fingerChangePenalty: 0,
            contactPenalty: 0,
            reason: data.error,
          }
        else notify(data.error)
      } else if (data.kind === 'complete') {
        status = bestFit
          ? 'Best with pins · ' + percent(bestFit.grade.comfort)
          : excluded.size === before
            ? 'No new alternatives found'
            : 'No feasible result found'
      } else {
        const trial = compare(data.result)
        grade = trial.grade
        if (grade.possible) use(trial)
      }
      if (request.kind === 'auto' && grade && !grade.possible)
        notify((grade.reason || 'Impossible in model') + ' · Previous replay retained')
      update()
    }
    if (request.kind === 'search') {
      worker.postMessage({ kind: 'search', score, settings, pins, excluded: [...excluded], beamWidth: 28 })
    } else if (request.kind === 'edit' && automatic.result.search.reference) {
      worker.postMessage({ kind: 'solve', score, settings, pins: request.fixed })
    } else if (request.kind === 'preview' && request.label === 'MusicXML' && completeFingering(score)) {
      worker.postMessage({ kind: 'reference', score, settings })
    } else if (request.kind === 'preview' && request.reference.plan) {
      worker.postMessage({ kind: 'preview', score, settings, plan: request.reference.plan })
    } else {
      const fixed = request.kind === 'preview' ? request.reference.choices : request.fixed
      worker.postMessage({ kind: 'edits', score, settings, baseline: automatic.result.solution, pins: fixed })
    }
  }
  $('solve-free').onclick = () => run({ kind: 'edit', fixed: pins })
  $('score-fingers').onclick = () => {
    if (job && pending?.kind !== 'auto') {
      cancel()
      return
    }
    if (grade?.possible && initial.score.notes.every((n) => digit(draft[n.id]) === digit(played[n.id]))) {
      if (preview) playPreview(current.label, current.result)
      status = 'Current replay already scored'
      update()
    } else {
      const fixed = { ...draft }
      for (const [id, pin] of Object.entries(pins))
        if (handOnly(pin)) fixed[+id] = { ...fixed[+id], overrideStaff: true }
      run({ kind: 'edit', fixed })
    }
  }
  $('find-best').onclick = () => job ? cancel() : run({ kind: 'search' })

  function keydown(event: KeyboardEvent) {
    if (!initial || panel.hidden || document.body.classList.contains('expanded') || event.isComposing)
      return false
    // With Num Lock off browsers report navigation keys for the keypad.
    const key = /^Numpad[0-5]$/.test(event.code) ? event.code.slice(-1) : event.key.toLowerCase()
    const target = event.target as HTMLElement
    if (target.closest?.('input, textarea, select, [contenteditable], [role="textbox"]')) return false
    const noteFocus = target === document.body || target === panel || target === $('show-sheet') || target.closest('.note-nav') ||
      labels.contains(target) || engraving.contains(target)
    if (noteFocus && !event.shiftKey && (key === 'arrowleft' || key === 'arrowright')) {
      const index = selected + (key === 'arrowleft' ? -1 : 1)
      if (initial.score.notes[index]) select(index)
      return true
    }
    if (key === 'enter' && target === panel) {
      if (!job && !event.repeat) run({ kind: 'edit', fixed: pins })
      return true
    }
    if (key === 'escape' && handOverride) {
      handOverride = undefined
      update()
      return true
    }
    if (!['l', 'r', '0', 'backspace', 'delete'].includes(key) && !/^[1-5]$/.test(key)) return false
    if (pending?.kind === 'edit' || pending?.kind === 'search' || event.repeat) return true
    if (key === 'l' || key === 'r') {
      const hand = key === 'l' ? 'left' : 'right'
      if (event.shiftKey && !button('pin-' + hand).disabled) {
        pinHand(hand)
        return true
      }
      handOverride = hand
      const locked = lockedHand()
      if (locked && locked !== handOverride) {
        notify(
          initial.settings.mode === 'both'
            ? 'Use Hand L or R for one exception, or turn off Staff lock.'
            : 'Select both hands in Model settings to change hands.',
        )
        return true
      }
      update()
    } else if (/^[1-5]$/.test(key)) {
      const side = entryHand(initial.score.notes[selected].id)
      // Reject the whole shortcut. A blocked L2 must never become R2.
      if (handOverride && handOverride !== side) {
        handOverride = undefined
        update()
        return true
      }
      setPin({ side, finger: Number(key) })
    } else setPin()
    panel.focus({ preventScroll: true })
    return true
  }

  async function render() {
    const token = ++renderId
    const { score } = initial
    const host = document.createElement('div')
    engraving.replaceChildren(host)
    page.style.cssText = ''
    engraving.style.paddingBottom = ''
    labels.replaceChildren()
    marks.clear()
    heads.clear()
    try {
      source ??= notationFor(score, choicesOf(initial))
      starts=barTimes(score,source)
      barJump.replaceChildren(...starts.slice(1).map((_,i)=>new Option(score.barNumbers?.[i]??String(i+1),String(i))))
      barJump.selectedIndex=Math.max(0,starts.slice(0,-1).findLastIndex(s=>s<=t+.000001))
      layoutKey = pinnedLayout()
      update()
      const osmd = new OpenSheetMusicDisplay(host, {
        backend: 'svg',
        autoResize: false,
        disableCursor: true,
        drawingParameters: 'compacttight',
        drawTitle: false,
        drawPartNames: false,
        drawFingerings: false,
        renderSingleHorizontalStaffline: true,
        coloringEnabled: true,
        drawMeasureNumbers: true,
        autoBeam: true,
        measureNumberInterval: 1,
      })
      // Allow room for the fingering labels and use more of the available
      // width for short studies.
      osmd.Zoom = score.notes.length > 150 ? 0.66 : 0.8
      // The interactive pedal line lives below the fingering labels.
      osmd.EngravingRules.RenderPedals = false
      osmd.EngravingRules.VoiceSpacingMultiplierVexflow *= score.notes.length <= 16 ? 2.45 : 1.36
      await osmd.load(markedXML(source, {}, true, pins))
      if (token !== renderId) {
        osmd.dispose()
        return
      }
      osmd.render()
      osmd.dispose()
      const svg = host.querySelector('svg')!
      const rect = svg.getBoundingClientRect()
      const indices = new Map(score.notes.map((n, i) => [n.id, i]))
      const points: { id: number; x: number; y: number; band: number }[] = []
      const staves = [...svg.querySelectorAll('.osmd-staffline')]
        .map((line) => line.querySelector('.vf-stave')!)
        .filter(Boolean)
      const upper = staves[0]?.getBoundingClientRect()
      const lower = staves.at(-1)?.getBoundingClientRect()
      const split = !lower || staves.length < 2 ? Infinity : (upper.bottom + lower.top) / 2
      const edges = [(upper?.top ?? rect.top) - rect.top - 22, (lower?.bottom ?? rect.bottom) - rect.top + 22]
      for (const path of svg.querySelectorAll<SVGElement>('[fill^="#41"]')) {
        if (!path.closest('.vf-notehead')) continue
        const id = parseInt(path.getAttribute('fill')!.slice(1), 16) - 0x410000
        const index = indices.get(id)
        if (index == null) continue
        path.dataset.note = String(id)
        path.onclick = () => {
          select(index, true)
          panel.focus({ preventScroll: true })
        }
        const box = path.getBoundingClientRect()
        if (!heads.has(id)) {
          heads.set(id, [])
          const stave = path.closest('.vf-measure')?.querySelector('.vf-stave')?.getBoundingClientRect()
          points.push({
            id,
            x: box.left - rect.left + box.width / 2,
            y: box.top - rect.top + box.height / 2,
            band: (stave?.top ?? box.top) < split ? 0 : 1,
          })
        }
        heads.get(id)!.push(path)
      }
      // Separate chord labels into rows, ordered like the noteheads.
      const occupied: { x: number; y: number }[][] = [[], []]
      let top = 0,
        bottom = rect.height
      const positions = new Map<number, number>()
      const order = points.sort((a, b) => a.x - b.x || a.band - b.band || (a.band ? a.y - b.y : b.y - a.y))
      for (const { id, x, y, band } of order) {
        const index = indices.get(id)!
        const n = score.notes[index]
        const el = document.createElement('button')
        el.dataset.id = String(id)
        el.dataset.noteLabel = (source.labels[n.id] ?? pitchName(n.pitch)) + ' · ' + clock.label(n.start)
        if (sharedLabel(id)) el.dataset.noteLabel += ' · ' + sharedLabel(id)
        el.style.left = x + 'px'
        // A single ledger line or dense chord should only use extra space
        // locally. Leave clear space around the noteheads in that column.
        const nearby = occupied[band].filter((p) => p.x > x - 23)
        let at = band ? Math.max(edges[1], y + 18) : Math.min(edges[0], y - 18) - 17
        while (nearby.some((p) => Math.abs(p.y - at) < 19)) at += band ? 19 : -19
        occupied[band] = [...nearby, { x, y: at }]
        top = Math.min(top, at)
        bottom = Math.max(bottom, at + 17)
        positions.set(id, at)
        el.onclick = () => {
          select(index, true)
          panel.focus({ preventScroll: true })
        }
        marks.set(id, el)
        labels.append(el)
      }
      page.style.width = Math.ceil(rect.width) + 'px'
      page.style.paddingTop = 5 - top + 'px'
      engraving.style.paddingBottom = bottom - rect.height + 5 + 'px'
      syncPedal = pedalStaff(initial, source, svg, points, seek)
      syncPedal?.(t)
      for (const [id, y] of positions) marks.get(id)!.style.top = y - top + 5 + 'px'
      paper.scrollTop = (page.offsetHeight - paper.clientHeight) / 2
      if (points.length < score.notes.length)
        notify('Some notes have no visible head. Use the note arrows to edit them.')
      update()
      reveal(score.notes[selected].id)
    } catch (e) {
      if (token === renderId) {
        host.textContent = 'Could not engrave the score. Use the note arrows to edit fingerings.'
        notify((e as Error).message)
      }
    }
  }
  function show() {
    handOverride = undefined
    hideTraces()
    document.body.classList.add('notating')
    panel.hidden = false
    $('show-roll').setAttribute('aria-pressed', 'false')
    $('show-sheet').setAttribute('aria-pressed', 'true')
    if (initial) {
      const notes = initial.score.notes
      if (Math.abs(notes[selected].start - t) > 0.001) {
        const next = notes.findIndex((n) => n.start >= t - 0.001)
        const active = notes.findLastIndex((n) => n.start <= t + 0.001 && n.end > t)
        selected = active >= 0 ? active : next < 0 ? notes.length - 1 : next
      }
      sync(t)
      update()
    }
    if (initial && (!engraving.childElementCount || layoutKey !== pinnedLayout())) void render()
    else if (initial) reveal(initial.score.notes[selected].id)
  }
  function sync(time: number, replay = false) {
    t = time
    if (!initial || panel.hidden) return
    if(starts.length) {
      const i=barJump.selectedIndex
      if(i<0||t<starts[i]||t>=starts[i+1])barJump.selectedIndex=Math.min(starts.length-2,starts.findLastIndex(s=>s<=t+.000001))
    }
    syncPedal?.(t)
    const active = initial.score.notes.filter((n) => n.start <= t + 0.001 && n.end > t)
    const next = new Set(active.map((n) => n.id))
    for (const id of playing) if (!next.has(id)) marks.get(id)?.classList.remove('playing')
    for (const id of next) if (!playing.has(id)) marks.get(id)?.classList.add('playing')
    // Follow one onset per chord, ignoring notes held over from earlier bars.
    const lead = active.at(-1)
    if (lead && !playing.has(lead.id)) reveal(lead.id, replay ? 'replay' : 'seek')
    playing = next
  }
  $('show-sheet').onclick = show
  return {
    show,
    addReference,
    reportReference,
    inspect(index: number) {
      if (!initial?.score.notes[index]) return
      show()
      select(index)
    },
    cancel,
    keydown,
    selection: () => selected,
    load(result: Result, keep?: PinMap, focus?: number) {
      if (current && !job) previews.set(preview?.result ?? current.result, snapshot())
      const saved = previews.get(result)
      cancel()
      initial = saved?.automatic.result ?? result
      clock = musicalClock(initial.score)
      playing.clear()
      marks.clear()
      heads.clear()
      labels.replaceChildren()
      engraving.replaceChildren()
      syncPedal = undefined
      $('pedal-staff').hidden = true
      $('pedal-staff').replaceChildren()
      renderId++
      starts=[]
      barJump.replaceChildren()
      source = undefined
      layoutKey = ''
      selected = saved?.selected ?? focus ?? 0
      $('sheet-staff-control').hidden = !result.score.notes.some((n) => n.staff)
      t = 0
      best = bestFit = undefined
      handOverride = undefined
      seen.clear()
      excluded.clear()
      edits.length = 0
      pins = pinsFor(result.score, keep ?? result.score.notation?.pins ?? {})
      compareWith.replaceChildren(new Option('Off', ''))
      playback.replaceChildren()
      preview = saved?.preview
      references.clear()
      if (saved) {
        for (const [label, { choices, plan }] of saved.references) addReference(label, choices, plan)
        compareWith.value = saved.comparison
        automatic = saved.automatic
        current = saved.current
        best = saved.best
        bestFit = saved.bestFit
        grade = saved.grade
        draft = saved.draft
        edits.push(...saved.edits)
        for (const [key, label] of saved.seen) seen.set(key, label)
        refreshBestFit()
      } else {
        const imported = result.score.notation?.fingers
        if (imported && Object.keys(imported).length) addReference('MusicXML', imported)
        automatic = current = compare(result)
        grade = current.grade
        // A hand-only pin must not erase the printed digit on import.
        draft = result.search.reference ? { ...current.choices } : { ...current.choices, ...pins }
      }
      played = current.choices
      update()
      if (result.score.notation && !keep) show()
      else if (!panel.hidden) {
        sync(t)
        void render()
      }
      if (!saved && Object.keys(pins).some((id) => !fitsPin(played[+id], pins[+id])))
        run({ kind: 'auto', fixed: pins })
    },
    time: sync,
    draft: () => ({ ...draft }),
    choices: () => current.choices,
    busy: () => !!job,
    pins() {
      return { ...pins }
    },
  }
}
