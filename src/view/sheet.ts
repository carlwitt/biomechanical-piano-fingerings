import { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import { assess, choicesOf, compareGrades } from '../engine/assessment.ts'
import { importedFingers } from '../engine/ergonomics.ts'
import { fingeringSignature, pinsFor } from '../engine/explore.ts'
import { markedXML, notationFor } from '../engine/musicxml.ts'
import type { Result } from '../engine/simulate.ts'
import {
  pitchName,
  requiredHand,
  sides,
  type Choice,
  type PinMap,
  type Pin,
  fitsPin,
  handOnly,
  type FingeringMap,
  type Notation,
  type Side,
} from '../engine/types.ts'
import Simulator from '../worker.ts?worker&inline'
import { formatTime } from './roll.ts'
import { pedalStaff } from './pedals.ts'

const $ = (id: string) => document.getElementById(id)!
const button = (id: string) => $(id) as HTMLButtonElement
const digit = (f?: Pin) => (f ? (f.side === 'left' ? 'L' : 'R') + (f.finger ?? '·') : '–')
type Evaluation = ReturnType<typeof assess>
type Trial = { result: Result; grade: Evaluation; choices: FingeringMap }

export function sheetMusic(
  seek: (t: number) => void,
  apply: (r: Result) => void,
  save: (xml: string) => void,
  notify: (text: string) => void,
  hideTraces: () => void,
) {
  const panel = $('sheet'),
    staffLock = $('sheet-staff-lock') as HTMLInputElement,
    paper = $('paper'),
    page = $('page'),
    engraving = $('engraving'),
    labels = $('annotations')
  let automatic: Trial,
    initial: Result,
    best: Trial | undefined,
    bestFit: Trial | undefined,
    current: Trial,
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
    searching = false,
    status = ''
  const seen = new Set<string>()
  const excluded = new Set<string>()
  const edits: { id: number; previous?: Pin }[] = []
  const heads = new Map<number, SVGElement[]>(),
    marks = new Map<number, HTMLButtonElement>()
  const buttons = new Map<HTMLButtonElement, Choice>()
  let playing = new Set<number>()
  let syncPedal: ((time: number) => void) | undefined
  function sharedLabel(id: number) {
    const count = initial.score.unisons?.[id]
    return count ? count + ' voices · 1 key' : ''
  }
  // Passage previews reuse the same result object on return. Keep the
  // original reference score and pending pins attached to that replay.
  function snapshot() {
    return { automatic, current, best, bestFit, draft, grade, selected, edits: [...edits], seen: [...seen] }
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
    const trial = { result, grade: assess(result), choices: choicesOf(result) }
    if (trial.grade.possible && (!best || compareGrades(trial.grade, best.grade) < 0)) best = trial
    consider(trial)
    const signature = fingeringSignature(result.solution)
    seen.add(signature)
    excluded.add(signature)
    return trial
  }
  function update() {
    if (!initial) return
    const n = initial.score.notes[selected]
    const shared = sharedLabel(n.id)
    $('note-name').textContent = source?.labels[n.id] ?? pitchName(n.pitch)
    $('note-name').title =
      'Note ' + (selected + 1) + ' · ' + formatTime(n.start, 3) + (shared ? ' · ' + shared : '')
    const f = draft[n.id]
    const side = entryHand(n.id)
    const locked = lockedHand()
    staffLock.checked = initial.settings.lockStaffHands !== false
    staffLock.disabled = !!job || initial.settings.mode !== 'both'
    $('entry-hand').textContent = side === 'left' ? 'L' : 'R'
    $('entry-hand').className = side
    $('entry-hand').title = 'Type 1–5 for the ' + side + ' hand' + (locked ? '' : ', or L / R to change hand')
    for (const hand of sides) {
      const el = button('pin-' + hand)
      el.disabled = !!job || (initial.settings.mode !== 'both' && initial.settings.mode !== hand)
      el.setAttribute('aria-pressed', String(pins[n.id]?.side === hand && !pins[n.id]?.finger))
    }
    const fixed = !!pins[n.id]
    const count = Object.keys(pins).length
    $('pin-count').textContent = count + ' pinned'
    const pin = button('pin-current')
    pin.textContent = fixed ? 'Unpin' : 'Pin'
    pin.disabled = !!job || !f
    pin.setAttribute('aria-pressed', String(fixed))
    pin.title = fixed
      ? 'Release ' + (pins[n.id].finger ? digit(f) : pins[n.id].side + ' hand') + ' (Delete)'
      : 'Pin the displayed finger ' + digit(f)
    for (const [el, choice] of buttons) {
      el.setAttribute('aria-pressed', String(digit(choice) === digit(f)))
      el.disabled = !!job || (!!locked && choice.side !== locked)
    }
    button('note-prev').disabled = selected === 0
    button('note-next').disabled = selected === initial.score.notes.length - 1
    button('undo-finger').disabled = !edits.length || !!job
    button('solve-free').disabled = !!job
    button('score-fingers').disabled = searching
    button('score-fingers').textContent = job && !searching ? 'Cancel' : 'Score fingering'
    button('auto-fingers').disabled = !!job
    button('auto-fingers').textContent = count ? 'Clear pins' : 'Auto'
    button('save-xml').disabled = !source
    button('find-best').textContent = searching ? 'Stop search' : 'Search'
    button('find-best').disabled = !!job && !searching
    button('restore-best').disabled = !!job || !bestFit
    button('restore-best').textContent = bestFit && bestFit !== best ? 'Use best fit' : 'Use best'
    button('restore-best').title = bestFit
      ? 'Best with these pins · ' + bestFit.grade.comfort.toFixed(1) + ' / 100'
      : 'No feasible result yet for these pins'
    const state = $('feasible')
    state.className = !grade ? 'draft' : grade.possible ? '' : 'bad'
    state.textContent = !grade
      ? job && !searching
        ? 'Simulating…'
        : 'Unscored changes'
      : grade.possible
        ? 'Possible'
        : 'Impossible in model'
    $('comfort').textContent = grade?.possible
      ? 'Ergonomics ' + grade.comfort.toFixed(1) + ' / 100'
      : grade?.reason || 'Replay unchanged'
    const delta =
      grade?.possible && best && grade.sharedShortfallMs === best.grade.sharedShortfallMs
        ? grade.comfort - best.grade.comfort
        : undefined
    $('best-score').textContent =
      (best
        ? 'Best ' +
          best.grade.comfort.toFixed(1) +
          (delta === undefined ? '' : ' · ' + (delta < 0 ? '−' : '') + Math.abs(delta).toFixed(1) + ' pts')
        : 'No feasible solution yet') +
      (grade?.sharedShortfallMs ? ' · Shared holds short by ' + grade.sharedShortfallMs + ' ms' : '') +
      (grade?.possible && grade.fidelityError ? ' · MIDI error ' + grade.fidelityError.toFixed(2) : '') +
      (seen.size > 1 && automatic.grade.possible ? ' · Auto ' + automatic.grade.comfort.toFixed(1) : '') +
      ' · ' +
      seen.size +
      ' tested'
    $('sheet-hint').classList.toggle('shared', !!shared)
    $('sheet-hint').textContent =
      (handOverride === side ? 'Type 1–5 for the ' + handOverride + ' hand' : status) ||
      (shared && shared + ' · ' + Math.round((n.end - n.start) * 1000) + ' ms') ||
      (grade && !grade.possible
        ? grade === current.grade
          ? 'Replay failed checks'
          : 'Previous replay retained'
        : locked
          ? 'Type 1–5 · Del to unpin'
          : 'Type 1–5 · L / R for hand · Del to unpin')
    const failed = new Set(grade?.failed)
    for (const [id, el] of marks) {
      const f = draft[id]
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
      el.setAttribute(
        'aria-label',
        el.title +
          ' · ' +
          digit(f) +
          (pins[id] ? (pins[id].finger ? ' pinned' : ' hand pinned') : ' suggested'),
      )
    }
    for (const [id, els] of heads) for (const el of els) el.classList.toggle('selected', n.id === id)
  }
  function scrollTo(id: number) {
    const el = marks.get(id)
    if (!el) return
    const y = el.offsetTop
    const visible = paper.clientHeight - $('pedal-staff').offsetHeight
    if (y < paper.scrollTop || y + 20 > paper.scrollTop + visible)
      paper.scrollTop = y < page.clientHeight / 2 ? Math.max(0, y - 6) : y - visible + 26
    const x = el.offsetLeft
    if (x < paper.scrollLeft + 28 || x > paper.scrollLeft + paper.clientWidth - 38)
      paper.scrollLeft = Math.max(0, x - paper.clientWidth * 0.3)
  }
  function select(index: number) {
    handOverride = undefined
    if (!job) status = ''
    selected = index
    const n = initial.score.notes[index]
    seek(n.start)
    update()
    scrollTo(n.id)
  }
  function revert(id: number) {
    const n = initial.score.notes.find((note) => note.id === id)!
    const hand = requiredHand(n, initial.settings)
    return hand && played[id]?.side !== hand ? automatic.choices[id] : played[id]
  }
  function changed() {
    handOverride = undefined
    status = ''
    refreshBestFit()
    grade = initial.score.notes.every((n) => digit(draft[n.id]) === digit(played[n.id]))
      ? current.grade
      : undefined
    update()
    refreshLayout()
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
    }
    changed()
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
      el.title = (side === 'right' ? 'Right' : 'Left') + ' hand · ' + finger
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
    searching = false
    status = ''
    update()
  }
  function use(trial: Trial) {
    if (!compatible(trial)) return
    handOverride = undefined
    current = trial
    grade = trial.grade
    played = trial.choices
    draft = { ...played }
    apply(trial.result)
    update()
    refreshLayout()
  }
  $('auto-fingers').onclick = () => {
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
      if (source) save(markedXML(source, draft, false, pins))
    } catch (e) {
      notify((e as Error).message)
    }
  }
  function run(fixed?: PinMap) {
    if (job) {
      cancel()
      return
    }
    const { score, settings } = initial
    const worker = (job = new Simulator())
    handOverride = undefined
    searching = !fixed
    const before = excluded.size
    status = searching ? 'Comparing candidates…' : 'Testing the full score…'
    if (fixed) grade = undefined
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
      if (data.error) {
        if (fixed || Object.keys(pins).length)
          grade = {
            failed: [],
            possible: false,
            comfort: 0,
            handComfort: 0,
            pedalPenalty: initial.pedaling.penalty,
            sharedShortfallMs: 0,
            fidelityError: Infinity,
            contactPenalty: 0,
            reason: data.error,
          }
        else notify(data.error)
      } else if (data.kind === 'complete') {
        status = bestFit
          ? 'Best with pins · ' + bestFit.grade.comfort.toFixed(1) + ' / 100'
          : excluded.size === before
            ? 'No new alternatives found'
            : 'No feasible result found'
      } else {
        const trial = compare(data.result)
        grade = trial.grade
        if (grade.possible) use(trial)
      }
      update()
    }
    worker.postMessage(
      fixed
        ? { kind: 'edits', score, settings, pins: fixed, baseline: automatic.result.solution }
        : { kind: 'search', score, settings, pins, excluded: [...excluded], beamWidth: 28 },
    )
  }
  $('solve-free').onclick = () => run(pins)
  $('score-fingers').onclick = () => {
    if (job) {
      cancel()
      return
    }
    if (grade?.possible && initial.score.notes.every((n) => digit(draft[n.id]) === digit(played[n.id]))) {
      status = 'Current replay already scored'
      update()
    } else {
      const fixed = { ...draft }
      for (const [id, pin] of Object.entries(pins))
        if (handOnly(pin)) fixed[+id] = { ...fixed[+id], overrideStaff: true }
      run(fixed)
    }
  }
  $('find-best').onclick = () => run()

  function keydown(event: KeyboardEvent) {
    if (!initial || panel.hidden || document.body.classList.contains('expanded') || event.isComposing)
      return false
    // With Num Lock off browsers report navigation keys for the keypad.
    const key = /^Numpad[0-5]$/.test(event.code) ? event.code.slice(-1) : event.key.toLowerCase()
    const target = event.target as HTMLElement
    if (target.closest?.('input, textarea, select, [contenteditable], [role="textbox"]')) return false
    const noteFocus = target === panel || labels.contains(target) || engraving.contains(target)
    if (noteFocus && !event.shiftKey && (key === 'arrowleft' || key === 'arrowright')) {
      const index = selected + (key === 'arrowleft' ? -1 : 1)
      if (initial.score.notes[index]) select(index)
      return true
    }
    if (key === 'enter' && target === panel) {
      if (!job && !event.repeat) run(pins)
      return true
    }
    if (key === 'escape' && handOverride) {
      handOverride = undefined
      update()
      return true
    }
    if (!['l', 'r', '0', 'backspace', 'delete'].includes(key) && !/^[1-5]$/.test(key)) return false
    if (job || event.repeat) return true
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
          select(index)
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
        el.title = (source.labels[n.id] ?? pitchName(n.pitch)) + ' · ' + formatTime(n.start, 3)
        if (sharedLabel(id)) el.title += ' · ' + sharedLabel(id)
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
          select(index)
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
      scrollTo(score.notes[selected].id)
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
    else if (initial) scrollTo(initial.score.notes[selected].id)
  }
  function sync(time: number) {
    t = time
    if (!initial || panel.hidden) return
    syncPedal?.(t)
    const active = initial.score.notes.filter((n) => n.start <= t + 0.001 && n.end > t)
    const next = new Set(active.map((n) => n.id))
    for (const id of playing) if (!next.has(id)) marks.get(id)?.classList.remove('playing')
    for (const id of next)
      if (!playing.has(id)) {
        marks.get(id)?.classList.add('playing')
        scrollTo(id)
      }
    playing = next
  }
  $('show-sheet').onclick = show
  return {
    show,
    inspect(index: number) {
      if (!initial?.score.notes[index]) return
      show()
      select(index)
    },
    cancel,
    keydown,
    selection: () => selected,
    load(result: Result, keep?: PinMap, focus?: number) {
      if (current && !job) previews.set(current.result, snapshot())
      const saved = previews.get(result)
      cancel()
      initial = saved?.automatic.result ?? result
      playing.clear()
      marks.clear()
      heads.clear()
      labels.replaceChildren()
      engraving.replaceChildren()
      syncPedal = undefined
      $('pedal-staff').hidden = true
      $('pedal-staff').replaceChildren()
      renderId++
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
      const imported = keep ? pins : importedFingers(result.score, result.settings)
      if (saved) {
        automatic = saved.automatic
        current = saved.current
        best = saved.best
        bestFit = saved.bestFit
        grade = saved.grade
        draft = saved.draft
        edits.push(...saved.edits)
        for (const key of saved.seen) seen.add(key)
        refreshBestFit()
      } else {
        automatic = current = compare(result)
        grade = current.grade
        draft = { ...current.choices, ...imported }
      }
      played = current.choices
      update()
      if (result.score.notation && !keep) show()
      else if (!panel.hidden) {
        sync(t)
        void render()
      }
      if (!saved && Object.keys(imported).some((id) => digit(imported[+id]) !== digit(played[+id])))
        run(imported)
    },
    time: sync,
    pins() {
      return { ...pins }
    },
  }
}
