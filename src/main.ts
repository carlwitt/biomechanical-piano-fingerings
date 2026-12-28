import './style.css'
import clairURL from '../examples/clair-de-lune-claude-debussy.mxl?url&inline'
import {
  createElement, FileMusic, ChevronDown, Upload, Download, CircleHelp, Box, Scan, Hash, Bone,
  Maximize, Minimize, Mouse, SkipBack, Play, Pause, SkipForward, Repeat2, Volume2, VolumeX,
  Piano, Activity, ChevronLeft, Info, ZoomIn, SlidersHorizontal, CircleCheck, CircleAlert, ListMusic, ChevronRight, X, Table2, Check, RefreshCw,
} from 'lucide'
import { Player } from './audio.ts'
import { examples as builtInExamples, leftScale, rightScale } from './engine/examples.ts'
import { readMidi, writeMidi } from './engine/midi.ts'
import { handAssignedXML, midiStaff, readMusicXML } from './engine/musicxml.ts'
import { musicalClock } from './engine/grid.ts'
import { choicesOf } from './engine/assessment.ts'
import { thumbNailPenalty } from './engine/contact-audit.ts'
import { printedRange, scoreBook, type Book, type Range } from './engine/book.ts'
import { passages } from './view/passages.ts'
import { sheetMusic } from './view/sheet.ts'
import { digit, rows, asCsv, peakTransfer, pedalCsv } from './engine/report.ts'
import { pedalSummary, showPedals, pedalIndicators } from './view/pedals.ts'
import { scaleFingers } from './view/scale.ts'
import { HZ, type Result } from './engine/simulate.ts'
import { clamp, defaults, sides } from './engine/types.ts'
import type { PinMap, Score, Mode, Settings } from './engine/types.ts'
import { createScene } from './view/scene.ts'
import type { CameraView } from './view/scene.ts'
import { measurements, partName } from './view/measurements.ts'
import { alternatives } from './view/alternatives.ts'
import { timeline, formatTime } from './view/roll.ts'
import Simulator from './worker.ts?worker&inline'
import type { SimulationReply } from './worker.ts'

const exercises = [rightScale, leftScale, ...builtInExamples.filter(s => s !== rightScale && s !== leftScale)]
const clair = { name: 'Clair de lune', bars: ['29-30', '41-42'] }
const examples = [...exercises, clair]

const icons = { FileMusic, ChevronDown, Upload, Download, CircleHelp, Box, Scan, Hash, Bone,
  Maximize, Minimize, Mouse, SkipBack, Play, Pause, SkipForward, Repeat2, Volume2, VolumeX,
  Piano, Activity, ChevronLeft, Info, ZoomIn, SlidersHorizontal, CircleCheck, CircleAlert, ListMusic, ChevronRight, X, Table2, Check, RefreshCw }
type Icon = keyof typeof icons
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
function icon(name: Icon) {
  const slug = name.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase()
  return createElement(icons[name], { class: 'lucide lucide-' + slug, 'aria-hidden': 'true' })
}
document.querySelectorAll<HTMLElement>('[data-icon]').forEach(node => node.replaceWith(icon(node.dataset.icon as Icon)))

let notice: number
function message(text: string) {
  clearTimeout(notice)
  $('message').textContent = text
  $('message').hidden = false
  notice = window.setTimeout(() => { $('message').hidden = true }, 6000)
}
let scene: ReturnType<typeof createScene> | undefined
try { scene = createScene($('scene')) }
catch (e) {
  console.error(e)
  $('scene').textContent = 'This 3D view requires WebGL 2. Enable hardware acceleration or try another browser.'
  $('scene').classList.add('unsupported')
}
const player = new Player()
let resume = false, loop = false, animation = 0
let result: Result | undefined, worker: Worker | undefined
let example = 0
let book: Book | undefined, activeRange: Range | undefined, cancelSolve: (() => void) | undefined
let bookIndex = -1
const browser = passages(solveSelection, returnToReplay)
let settings: Settings = { ...defaults }
let importMode: Mode = defaults.mode
let highlightFinger: ((t: number) => void) | undefined
const explorer = alternatives((data, index, pins) => { stop(); load(data, index, false, pins) }, message)
$('alternatives').onclick = () => {
  if (!result) return
  stop()
  explorer.open(result, example, player.time, sheet.pins())
}
let onsets: number[] = []
let clock: ReturnType<typeof musicalClock>
const roll = timeline($('roll'), seek, start => {
  if (start) { resume = player.active; stop() }
  else if (resume) play()
})
const measures = measurements(roll, seek, stop)
const sheet = sheetMusic(selectNote, data => {
  stop()
  const t = player.time
  load(data, example, true)
  seek(t)
}, xml => save(xml, 'application/vnd.recordare.musicxml+xml', ' - fingering.musicxml'), message, () => measures.show(false))
const position = $<HTMLInputElement>('position')
position.oninput = () => seek(position.valueAsNumber)
function updateClock(t: number) {
  const { bar, count } = clock.at(t)
  $('now').textContent = 'Bar ' + bar + ' · ' + count
  $('now').title = 'Go to bar and count (e.g. 15 3) or time (' + formatTime(t, 3) + ')'
  position.setAttribute('aria-valuetext', 'Bar ' + bar + ', count ' + count)
}
function update(t: number, adjacent = false) {
  updateClock(t)
  position.valueAsNumber = t
  fill(position)
  if (result) pedalIndicators(result, t)
  highlightFinger?.(t)
  roll.time(t)
  measures.time(t)
  sheet.time(t, player.active)
  scene?.time(Math.round(t * HZ) / HZ, adjacent)
}
function seek(time: number, adjacent = false) {
  if (!result) return
  const t = clamp(time, 0, result.duration)
  player.seek(t)
  update(t, adjacent && !player.active)
}
function selectNote(time: number, adjacent = false) {
  stop()
  seek(time, adjacent)
}
const seekTime = $<HTMLInputElement>('seek-time')
$('now').onclick = () => {
  if (!result) return
  stop()
  const { bar, count } = clock.at(player.time)
  seekTime.value = bar + ' ' + count
  $('now').hidden = true
  seekTime.hidden = false
  seekTime.select()
}
seekTime.onblur = () => {
  seekTime.hidden = true
  $('now').hidden = false
}
seekTime.onkeydown = e => {
  e.stopPropagation()
  if (e.key === 'Escape') seekTime.blur()
  if (e.key !== 'Enter' || !result) return
  const value = seekTime.value.trim().replace(',', '.')
  const precise = /^(\d+):(\d+(?:\.\d+)?)$/.exec(value)
  const [bar, count, extra] = value.split(/\s+/)
  const seconds = precise && Number(precise[2]) < 60
    ? 60 * Number(precise[1]) + Number(precise[2])
    : extra === undefined ? clock.seek(bar, count === 'end' ? count : Number(count ?? 1)) : undefined
  if (seconds === undefined || seconds > result.duration) {
    message('Enter a bar and optional count in this replay, or a time such as 0:16.55.')
    return
  }
  seekTime.blur()
  seek(precise ? Math.round(seconds * HZ) / HZ : seconds)
}
function step(dir: number) {
  const t = player.time
  const index = dir < 0 ? onsets.findLastIndex(time => time < t - .004) : onsets.findIndex(time => time > t + .004)
  if (index < 0) seek(dir < 0 ? 0 : result?.duration ?? 0)
  else seek(onsets[index], true)
}
function stop() {
  cancelAnimationFrame(animation)
  const playing = player.active
  player.pause()
  if (playing && result) update(Math.min(player.time, result.duration))
  $('play').replaceChildren(icon('Play'))
  $('play').setAttribute('aria-label', 'Play')
}
function tick() {
  if (!result || !player.active) return
  if (player.time >= result.duration) {
    if (loop) player.seek(0)
    else { stop(); seek(result.duration); return }
  }
  update(player.time)
  animation = requestAnimationFrame(tick)
}
function play() {
  if (!result || player.active) return
  if (player.time >= result.duration - .001) player.seek(0)
  player.play()
  $('play').replaceChildren(icon('Pause'))
  $('play').setAttribute('aria-label', 'Pause')
  tick()
}
$('play').onclick = () => player.active ? stop() : play()
$('prev').onclick = () => step(-1)
$('next').onclick = () => step(1)

function toggle(id: string, change: (on: boolean) => void) {
  const el = $(id)
  el.onclick = () => {
    const on = el.getAttribute('aria-pressed') !== 'true'
    el.setAttribute('aria-pressed', String(on))
    change(on)
  }
}
toggle('loop', value => { loop = value })
toggle('labels', value => scene?.numbers(value))
toggle('skeleton', value => scene?.skeleton(value))
toggle('expand', value => {
  document.body.classList.toggle('expanded', value)
  $('expand').replaceChildren(icon(value ? 'Minimize' : 'Maximize'))
  $('expand').setAttribute('aria-label', value ? 'Restore timeline' : 'Expand scene')
  $('expand').title = value ? 'Restore timeline (F)' : 'Expand scene (F)'
})
$('fit').onclick = () => scene?.fit()

function fill(el: HTMLInputElement) {
  el.style.setProperty('--fill', (el.valueAsNumber - Number(el.min)) / (Number(el.max) - Number(el.min)) * 100 + '%')
}
const volume = $<HTMLInputElement>('volume')
let lastVolume = 70
function setVolume() {
  const level = volume.valueAsNumber
  player.setVolume(level / 100)
  if (level) lastVolume = level
  $('mute').replaceChildren(icon(level ? 'Volume2' : 'VolumeX'))
  $('mute').setAttribute('aria-label', level ? 'Mute' : 'Unmute')
  fill(volume)
}
volume.oninput = setVolume
$('mute').onclick = () => { volume.valueAsNumber = volume.valueAsNumber ? 0 : lastVolume; setVolume() }

function closeMenus() {
  document.querySelectorAll<HTMLElement>('.menu').forEach(el => { el.hidden = true })
  document.querySelectorAll('[data-menu]').forEach(el => el.setAttribute('aria-expanded', 'false'))
}
document.addEventListener('click', e => {
  const el = (e.target as Element).closest<HTMLElement>('[data-menu]')
  const menu = el && $(el.dataset.menu!)
  const open = menu?.hidden
  closeMenus()
  if (open && el) {
    menu.hidden = false
    el.setAttribute('aria-expanded', 'true')
  }
})
function menuOptions<T>(id: string, values: T[], selected: T, label: (value: T) => string, change: (value: T) => void) {
  const buttons = values.map(value => {
    const button = document.createElement('button')
    button.textContent = label(value)
    if (value === selected) {
      button.classList.add('selected')
      button.append(icon('Check'))
    }
    button.onclick = () => change(value)
    return button
  })
  $(id).replaceChildren(...buttons)
}
function cameraMenu(view: CameraView) {
  $('view').textContent = view
  menuOptions<CameraView>('camera-menu', ['Perspective', 'Overhead', 'Side', 'Keyboard', 'Pianist'], view, v => v, v => {
    scene?.fit(v)
    cameraMenu(v)
  })
}
function speedMenu(rate: number) {
  $('speed').firstElementChild!.textContent = rate + '×'
  menuOptions('speed-menu', [.25, .5, .75, 1, 1.25, 1.5, 2], rate, r => r + '×', r => {
    player.seek(player.time, r)
    speedMenu(r)
  })
}
function playExample(i: number) {
  if (i === exercises.length) {
    const bytes = Uint8Array.from(atob(clairURL.split(',')[1]), c => c.charCodeAt(0))
    const next = scoreBook(readMusicXML(bytes, clair.name))
    const presets = clair.bars.map(bars => printedRange(next.labels, bars))
    openBook(next, i, presets)
    return
  }
  const score = exercises[i]
  const mode = score === rightScale ? 'right' : score === leftScale ? 'left' : 'both'
  compute(score, i, { ...settings, mode })
}
function pieceMenu() {
  menuOptions('examples', examples.map((_, i) => i), example, i =>
    examples[i].name + (examples[i] === rightScale ? ' · Right hand' : examples[i] === leftScale ? ' · Left hand' : ''), playExample)
}
cameraMenu('Perspective')
speedMenu(1)
pieceMenu()

function load(data: Result, index: number, edited = false, keep?: PinMap, focus?: number) {
  result = data
  example = index
  settings = data.settings
  const { score, strikes, quality, duration } = data
  // MIDI has no written staff. Keep the two staves from the first
  // two-hand solve stable through edits, searches and passage previews.
  if (!score.notation && settings.mode === 'both' && !score.notes.some(n => n.staff)) {
    const choices = choicesOf(data)
    for (const n of score.notes) n.staff = midiStaff(n, choices)
  }
  onsets = Array.from(new Set([...score.notes, ...strikes].map(n => Math.round(n.start * 1000) / 1000))).sort((a, b) => a - b)
  player.load(data.sounding)
  position.max = String(duration)
  position.value = '0'
  fill(position)
  pedalSummary(data)
  highlightFinger = scaleFingers($('scale-fingers'), data, selectNote)
  $('piece-name').textContent = score.name
  $('pieces').title = score.name + ' · ' + score.bpm + ' BPM · ' + score.notes.length + ' notes'
  $('demo').hidden = index < 0
  $('demo').textContent = highlightFinger ? '2 octaves' : 'Demo'
  clock = musicalClock(score)
  updateClock(0)
  $<HTMLButtonElement>('export').disabled = false
  $<HTMLButtonElement>('export-hands-xml').disabled = false
  $('pedal-csv').hidden = !score.pedal?.length
  $('export-scope').textContent = 'Replay · ' + score.name
  $('export-book').hidden = !book || !activeRange
  $<HTMLButtonElement>('alternatives').disabled = false
  const bad = !data.viability.passed || !data.viability.contactPassed
  $('motion-status').textContent = !data.viability.motionPassed ? 'Motion checks failed' :
    data.viability.contactPassed ? 'Motion checks passed' : 'Contact checks failed'
  $('motion-status').classList.toggle('bad', !data.viability.motionPassed || !data.viability.contactPassed)
  $('quality').classList.toggle('bad', bad)
  $('quality').firstElementChild!.replaceWith(icon(bad ? 'CircleAlert' : 'CircleCheck'))
  $('matches').textContent = quality.matched + ' / ' + score.notes.length + ' notes matched' + (quality.extra.length ? ' · ' + quality.extra.length + ' extra' : '')
  for (const side of sides) {
    document.querySelector('.legend .' + side)!.classList.toggle('unused', !data.motions.some(m => m.side === side))
  }
  document.title = score.name + ' · Keyform'
  pieceMenu()
  measures.load(data)
  roll.load(data, clock)
  scene?.load(data)
  if (!edited) sheet.load(data, keep, focus)
  if (inspectNote != null) {
    sheet.inspect(inspectNote)
    inspectNote = undefined
  } else if (inspectAt != null) {
    const time = inspectAt
    inspectAt = undefined
    if (Number.isFinite(time) && time >= 0 && time <= data.duration)
      measures.inspect(-1, Math.round(time * HZ))
  }
}
function metric(value: number) {
  return value < .1 ? '&lt;0.1 ms' : value.toFixed(1) + ' ms'
}
function remember() {
  if (book && result) book.remember(result.score, sheet.draft(), sheet.pins(), choicesOf(result))
}
function showBook() {
  if (!result || worker) return
  if (sheet.busy()) {
    message('Finish or cancel the current fingering search first.')
    return
  }
  try {
    stop()
    if (!book) {
      book = scoreBook(result.score)
      bookIndex = example
    }
    remember()
    const focus = result.score.notes[sheet.selection()]
    const start = book.times[activeRange?.first ?? 0] + focus.start
    const i = clamp(
      book.times.findLastIndex((s) => s <= start + 1e-6),
      0,
      book.labels.length - 1,
    )
    browser.show(book, true, activeRange ?? { first: i, last: i })
    $('piece-name').textContent = book.score.name
    $('export-book').hidden = !activeRange
  } catch (e) {
    message((e as Error).message)
  }
}
function returnToReplay() {
  if (!result) return
  browser.close()
  $('piece-name').textContent = result.score.name
}
function solveSelection(range?: Range) {
  if (!book || worker) return
  try {
    const whole = !range || (range.first === 0 && range.last === book.labels.length - 1)
    const part = whole ? book.score : book.excerpt(range!)
    const keep = book.completed.size ? book.constraints(part) : undefined
    compute(part, bookIndex, settings, keep, { range: whole ? undefined : range })
  } catch (e) {
    message((e as Error).message)
  }
}
$('browse-score').onclick = showBook
$('cancel-solve').onclick = () => cancelSolve?.()
function compute(score: Score, index: number, opts: Settings, keep?: PinMap, selection?:{range?:Range}) {
  stop()
  const resume = keep && result?.score === score ? { time: player.time, focus: sheet.selection() } : undefined
  explorer.reset()
  sheet.cancel()
  sheetLock.checked = opts.lockStaffHands !== false
  sheetLock.disabled = true
  worker?.terminate()
  $('score-browser').inert = $('dock').inert = $('stage').inert = $('footer-controls').inert = true
  const log = $('solve-log')
  log.replaceChildren()
  function appendStep(text: string) {
    const line = document.createElement('li')
    line.textContent = text
    log.append(line)
    log.scrollTop = log.scrollHeight
  }
  appendStep('Starting solver · ' + score.notes.length + ' notes')
  $('loading').hidden = false
  $('loading').setAttribute('aria-busy', 'true')
  $('message').hidden = true
  $<HTMLButtonElement>('export').disabled = true
  $<HTMLButtonElement>('export-hands-xml').disabled = true
  $<HTMLButtonElement>('alternatives').disabled = true
  const job = worker = new Simulator()
  const finish = () => {
    job.terminate()
    worker = undefined
    cancelSolve = undefined
    $('score-browser').inert = $('dock').inert = $('stage').inert = $('footer-controls').inert = false
    $('loading').setAttribute('aria-busy', 'false')
    $('loading').hidden = true
    sheetLock.checked = settings.lockStaffHands !== false
    sheetLock.disabled = settings.mode !== 'both'
    $<HTMLButtonElement>('export').disabled = !result
    $<HTMLButtonElement>('export-hands-xml').disabled = !result
    $<HTMLButtonElement>('alternatives').disabled = !result
  }
  cancelSolve = () => {
    finish()
    if (browser.visible()) $('score-browser').focus()
    else message('Solve cancelled.')
  }
  job.onmessage = ({ data }: MessageEvent<SimulationReply>) => {
    if (worker !== job) return
    if ('kind' in data && data.kind === 'progress') {
      appendStep(data.step)
      return
    }
    finish()
    if ('error' in data) message(data.error)
    else if ('result' in data) {
      if(selection) activeRange=selection.range
      else if(!keep){book=undefined;activeRange=undefined}
      browser.close()
      load(data.result, index, false, keep, resume?.focus)
      if(selection && $('sheet').hidden)sheet.show()
      if (resume) seek(resume.time)
    }
  }
  job.onerror = () => {
    if (worker !== job) return
    finish()
    message('The simulation could not start. Try a shorter MIDI snippet or another browser.')
  }
  job.postMessage({ score, settings: opts })
}
function openBook(next: Book, index: number, presets: Range[] = []) {
  stop()
  cancelSolve?.()
  explorer.reset()
  sheet.cancel()
  result = undefined
  settings = { ...settings, mode: index < 0 ? importMode : 'both' }
  book = next
  bookIndex = example = index
  pieceMenu()
  activeRange = undefined
  if (document.body.classList.contains('expanded')) $('expand').click()
  $('message').hidden = true
  $('piece-name').textContent = next.score.name
  $('pieces').title = next.score.name
  $('demo').hidden = true
  document.title = next.score.name + ' · Keyform'
  $<HTMLButtonElement>('export').disabled = true
  browser.show(book, false, presets[0], presets)
}
async function openFile(file: File) {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const read = /\.(musicxml|mxl|xml)$/i.test(file.name) ? readMusicXML : readMidi
    openBook(scoreBook(read(bytes, file.name)), -1)
  } catch (e) { message(e instanceof Error ? e.message : 'Invalid MIDI file.') }
}
const upload = $<HTMLInputElement>('upload')
document.querySelectorAll<HTMLButtonElement>('[data-import]').forEach(button => button.onclick = () => upload.click())
upload.onchange = () => {
  const file = upload.files?.[0]
  if (file) void openFile(file)
  upload.value = ''
}
window.ondragover = e => { e.preventDefault(); if (e.dataTransfer?.types.includes('Files')) $('drop').hidden = false }
window.ondragleave = e => { if (!e.relatedTarget) $('drop').hidden = true }
window.ondrop = e => {
  e.preventDefault()
  $('drop').hidden = true
  const file = e.dataTransfer?.files[0]
  if (file) void openFile(file)
}

function save(content: BlobPart, type: string, suffix: string, name=result?.score.name) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([content], { type }))
  a.download = (name ?? 'Keyform').replace(/\.(midi?|musicxml|xml|mxl)$/i, '') + suffix
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
$('export-book').onclick = () => {
  if(!book)return
  try{
    remember()
    save(book.exportXML(),'application/vnd.recordare.musicxml+xml',' - full fingering.musicxml',book.score.name)
  }catch(e){message((e as Error).message)}
}
$('export-midi').onclick = () => { if (result) save(writeMidi(result.strikes, result.score), 'audio/midi', ' - simulated.mid') }
$('export-hands-xml').onclick = () => {
  if (!result) return
  try {
    save(handAssignedXML(result.score, choicesOf(result)), 'application/vnd.recordare.musicxml+xml', ' - hands.musicxml')
  } catch (e) {
    message(e instanceof Error ? e.message : 'Could not export the hand-assigned score.')
  }
}
$('csv').onclick = () => { if (result) save(asCsv(result), 'text/csv', ' - fingering.csv') }
$('pedal-csv').onclick = () => { if (result) save(pedalCsv(result), 'text/csv', ' - pedal.csv') }
$('pedal-report').onclick = () => {
  if (!result) return
  stop()
  $<HTMLDialogElement>('report-dialog').close()
  showPedals(result, seek)
}

document.querySelectorAll<HTMLButtonElement>('[data-close]').forEach(el => el.onclick = () => el.closest('dialog')!.close())
document.querySelectorAll('dialog').forEach(d => d.onclick = e => {
  const b = d.getBoundingClientRect()
  if (e.target === d && (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)) d.close()
})
$('help').onclick = () => $<HTMLDialogElement>('help-dialog').showModal()
const scale = $<HTMLInputElement>('scale')
const inertia = $<HTMLInputElement>('arm-inertia')
const mujoco = $<HTMLInputElement>('mujoco')
const staffLock = $<HTMLInputElement>('staff-lock')
const sheetLock = $<HTMLInputElement>('sheet-staff-lock')
sheetLock.onchange = () => {
  $('sheet').focus({ preventScroll: true })
  if (result) compute(result.score, example, { ...settings, lockStaffHands: sheetLock.checked }, sheet.pins())
}
function updateSettings() {
  $('scale-label').textContent = scale.value + '%'
  staffLock.disabled = !document.querySelector<HTMLInputElement>('#model input[value="both"]')!.checked
  fill(scale)
}
function setForm(opts: Settings) {
  scale.valueAsNumber = Math.round(opts.scale * 100)
  inertia.checked = opts.armInertia !== false
  mujoco.checked = opts.mujoco !== false
  staffLock.checked = opts.lockStaffHands !== false
  document.querySelector<HTMLInputElement>('input[value="' + opts.mode + '"]')!.checked = true
  updateSettings()
}
$('browse-settings').onclick = $('settings').onclick = () => {
  stop()
  setForm(settings)
  $('settings-apply').textContent=browser.visible()?'Apply':'Recompute'
  $<HTMLDialogElement>('settings-dialog').showModal()
}
scale.oninput = updateSettings
$('model').onchange = updateSettings
$('reset').onclick = () => setForm(defaults)
$('model').onsubmit = e => {
  e.preventDefault()
  const mode = new FormData($<HTMLFormElement>('model')).get('mode') as Mode
  // The opening exercise is right-handed. Only an explicit settings
  // submission should change the preferred hand for newly imported files.
  importMode = mode
  $<HTMLDialogElement>('settings-dialog').close()
  const next={mode,scale:scale.valueAsNumber/100,lockStaffHands:staffLock.checked,armInertia:inertia.checked,mujoco:mujoco.checked}
  if(browser.visible())settings=next
  else if(result)compute(result.score,example,next,sheet.pins())
}

function delta(value: number | null) {
  if (value == null) return '—'
  return Math.abs(value) < .05 ? '0.0 ms' : (value > 0 ? '+' : '') + value.toFixed(1) + ' ms'
}
function showReport() {
  if (!result) return
  stop()
  const q = result.quality
  $('summary').innerHTML = [
    ['Notes matched', q.matched + ' / ' + result.score.notes.length],
    ['Extra strikes', q.extra.length],
    ['Mean sound error', q.sounding == null ? '—' : metric(q.sounding)],
    ['Mean hold error', q.duration == null ? '—' : metric(q.duration)],
    ['Mean velocity error', q.velocity?.toFixed(1) ?? '—'],
    ['MIDI error', q.matched ? q.fidelityError.toFixed(3) : '—'],
    ['Finger switch cost', result.fingerChangePenalty.toFixed(3)],
  ].map(([label, value]) => '<div>' + label + '<b>' + value + '</b></div>').join('')
  const dialog = $<HTMLDialogElement>('report-dialog')
  const { motionPassed, peaks, bounds, angular, angularViolations, invalidCoordinates, collisionFrames, accelerationFrames } = result.viability
  $('angular').textContent = 'Peak angular acceleration · Fingers ' + angular.finger.toFixed(0) + ' / ' + angular.fingerLimit +
    ' · Wrist and forearm ' + angular.wrist.toFixed(0) + ' / ' + angular.wristLimit + ' rad/s²'
  const arm = result.body.summary
  $('arm-summary').textContent = 'MyoArm + MyoTorso · ' +
    (result.search.smoothed ? 'Smoother path selected' : 'Original path retained') +
    ' · Wrist travel ' + arm.travelMm.toFixed(0) + ' mm · Reversal travel ' + arm.reversalMm.toFixed(0) +
    ' mm · Wrist RMS ' + arm.rmsWrist.toFixed(2) + ' m/s² · Peak wrist gap ' + arm.maxResidualMm.toFixed(2) +
    ' mm at ' + clock.label(arm.peakTime) + ' · Arm deduction ' + arm.penalty.toFixed(2) + ' pts'
  $('arm-summary').classList.toggle('bad', !arm.reachable)
  const contact = result.contacts.summary
  const audit = result.viability.contact
  $('contact-summary').classList.toggle('bad', !result.viability.contactPassed)
  const muscles = result.muscles
  $('muscle-summary').hidden = !muscles
  if (muscles) {
    const { peak, rate, count, version, penalty } = muscles
    $('muscle-summary').textContent = 'MuJoCo ' + version + ' · ' + count + ' muscles per hand at ' + rate +
      ' Hz · Peak passive tension ' + peak.forceN.toFixed(2) + ' N · ' + peak.side + ' ' + peak.muscle +
      ' at ' + clock.label(peak.frame / HZ) + ' · Muscle deduction ' + penalty.toFixed(2) + ' pts'
  }
  const thumbNail = thumbNailPenalty(audit.thumbNail)
  $('contact-summary').textContent = result.search.fingerings + ' distinct fingering' +
    (result.search.fingerings === 1 ? '' : 's') + ' tested · Estimated peak force ' +
    contact.forcePeakN.toFixed(2) + ' N · Peak finger moment ' + contact.momentPeakNm.toFixed(3) +
    ' N·m · ' + contact.vulnerable + ' attacks sensitive to a 4 mm shift · Contact deduction ' +
    contact.penalty.toFixed(2) + ' pts · Legato deduction ' + result.legatoPenalty.toFixed(2) + ' pts' +
    (result.patternPenalty ? ' · Scale pattern deduction ' + result.patternPenalty + ' pts' : '') +
    (audit.crossingNail ? ' · Thumb nail edge at crossings ' + audit.crossingNail : '') +
    (thumbNail ? ' · Thumb nail ' + audit.thumbNail + ' · Thumb nail deduction ' + thumbNail.toFixed(2) + ' pts' : '') +
    (result.viability.contactPassed ? ' · Fingertip support and clearance passed' :
      ' · Key samples outside limits · Unplayed ' + audit.unintended + ' · Nail ' + audit.nail +
      ' · Outside pad ' + audit.unsupported + ' · Shallow hold ' + audit.shallow)
  $('check-title').textContent = 'MyoHand · ' + Math.round(100 * result.settings.scale) + '%'
  $('check-status').classList.toggle('bad', !motionPassed)
  $('check-status').textContent = motionPassed ? 'Joint ranges and acceleration within limits' :
    invalidCoordinates + ' invalid coordinates · ' + collisionFrames + ' collision frames · ' +
      accelerationFrames + ' over limit · ' + angularViolations + ' angular violations' + (arm.reachable ? '' : ' · Arm reach exceeded')
  const cards = $('peaks')
  cards.replaceChildren()
  function card(label: string, value: string, hint: string, bad: boolean, action?: () => void) {
    const el = document.createElement('button')
    const caption = document.createElement('span'), num = document.createElement('b'), time = document.createElement('span')
    caption.textContent = label
    num.textContent = value
    time.textContent = hint
    el.append(caption, num, time)
    el.classList.toggle('bad', bad)
    el.disabled = !action
    if (action) el.onclick = () => { dialog.close(); action() }
    cards.append(el)
  }
  for (const key of ['digit','palm','wrist'] as const) {
    const { frame, value, part } = peaks[key]
    card(partName(part), value.toFixed(1) + ' / ' + bounds[key], clock.label(frame / HZ) + ' ↗',
      value > bounds[key], () => measures.inspect(part, frame))
  }
  const peak = peakTransfer(result)
  card('Transfer', peak.value + ' / 100', clock.label(peak.frame / HZ) + ' ↗',
    false, peak.value ? () => measures.inspect(peak.part, peak.frame) : undefined)
  const worst = result.measures.overlaps.reduce<typeof result.measures.overlaps[number] | undefined>(
    (p, o) => !p || o.mm > p.mm ? o : p, undefined)
  card('Collision', result.viability.maxCollision.toFixed(2) + ' mm',
    worst ? clock.label(worst.peak / HZ) + ' ↗' : '0 frames', !!collisionFrames,
    worst ? () => measures.inspect(worst.a, worst.peak) : undefined)
  $('duplicates').textContent = result.score.duplicates ?
    'Ignored ' + result.score.duplicates + ' duplicate zero-length notes. ' : ''
  if (result.score.unisons) $('duplicates').textContent += 'The × count shows how many voices share one key attack. '
  const filter = $<HTMLInputElement>('differences')
  const entries = rows(result)
  const issues = entries.filter(r => !r.input || !r.hit || Math.abs(r.sounding!) > 100)
  filter.parentElement!.hidden = issues.length === 0
  filter.checked = false
  filter.nextElementSibling!.textContent = 'Only missed or extra notes and sound errors over 100 ms (' + issues.length + ')'
  const display = () => {
    $('report').replaceChildren(...(filter.checked ? issues : entries).map(r => {
      const tr = document.createElement('tr')
      tr.tabIndex = 0
      const c = r.contact
      const values = [clock.label(r.time), r.name + (r.voices > 1 ? ' ×' + r.voices : ''), digit(r.assignment) || (r.input ? '—' : 'Extra'),
        digit(r.hit) || 'Missed', delta(r.onset), delta(r.duration), delta(r.sounding), (r.input?.velocity ?? '—') + ' → ' + (r.hit?.velocity ?? '—'),
        c ? c.forceN.toFixed(2) + ' / ' + c.momentNm.toFixed(3) : '—',
        c ? c.marginMm.toFixed(1) + ' mm / ' + Math.round(c.lostFraction * 100) + '%' : '—',
        c ? c.driftMm.toFixed(1) + ' mm' : '—']
      values.forEach((value, i) => {
        const td = tr.insertCell()
        td.textContent = value
        if (i === 2) td.className = r.assignment?.side ?? 'bad'
        if (i === 3) td.className = r.hit?.side ?? 'bad'
        if (i === 6 && Math.abs(r.sounding ?? 0) > 100) td.className = 'bad'
      })
      const cell = tr.insertCell()
      const landing = r.transfer
      if (landing) {
        const button = document.createElement('button')
        button.textContent = landing.value + ' ↗'
        button.title = 'Inspect transfer at ' + partName(landing.part)
        button.onclick = e => {
          e.stopPropagation()
          dialog.close()
          measures.inspect(landing.part, landing.frame)
        }
        cell.append(button)
      } else cell.textContent = '—'
      tr.onclick = () => { dialog.close(); seek(r.hit?.start ?? r.time) }
      tr.onkeydown = e => { if (e.target === tr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); tr.click() } }
      return tr
    }))
    $('report').parentElement!.parentElement!.scrollTop = 0
  }
  filter.onchange = display
  display()
  dialog.showModal()
}
$('results').onclick = $('quality').onclick = showReport
window.addEventListener('keydown', e => {
  if (document.querySelector('dialog[open]') || e.altKey || e.ctrlKey || e.metaKey) return
  if(worker){if(e.key==='Escape')cancelSolve?.();return}
  if(browser.visible()){
    if(e.key==='Escape'&&document.querySelector('.menu:not([hidden])'))closeMenus()
    else browser.keydown(e)
    return
  }
  if ($('loading').hidden && sheet.keydown(e)) { e.preventDefault(); return }
  if (e.key.toLowerCase() === 'n') { e.preventDefault(); sheet.show(); return }
  if (e.key.toLowerCase() === 's') { e.preventDefault(); measures.toggle(); return }
  if (e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    e.preventDefault()
    stop()
    seek((Math.round(player.time * HZ) + (e.key === 'ArrowRight' ? 1 : -1)) / HZ)
    return
  }
  if (e.target === sheetLock || e.target instanceof HTMLSelectElement || (e.target instanceof HTMLInputElement && e.key !== ' ')) return
  const keys: Record<string, string> = { ' ': 'play', l: 'loop', m: 'mute', r: 'fit', f: 'expand',
    arrowleft: 'prev', arrowright: 'next' }
  const action = keys[e.key.toLowerCase()]
  if (action) { e.preventDefault(); $(action).click() }
  if (e.key === 'Escape') {
    if (!document.querySelector('.menu:not([hidden])') && document.body.classList.contains('expanded')) $('expand').click()
    closeMenus()
  }
  if (e.key === 'Home') seek(0)
  if (e.key === 'End') seek(result?.duration ?? 0)
})
const embedded = document.querySelector<HTMLMetaElement>('meta[name="keyform-midi"]')
const query = new URLSearchParams(location.hash.slice(1))
const requestedTime = query.get('t')
let inspectNote = query.has('note') ? Number(query.get('note')) - 1 : undefined
let inspectAt = requestedTime ? Number(requestedTime) : undefined
measures.show(location.hash === '#stress' || (!!embedded && location.hash !== '#roll'))
if (location.hash === '#sheet') sheet.show()
if (embedded) {
  const bytes = Uint8Array.from(atob(embedded.content), c => c.charCodeAt(0))
  const read = embedded.dataset.format === 'xml' ? readMusicXML : readMidi
  const score = read(bytes, decodeURIComponent(embedded.dataset.title!))
  settings.mode = embedded.dataset.mode as Mode
  settings.lockStaffHands = embedded.dataset.staffLock !== 'false'
  if (embedded.dataset.bars) {
    const source = scoreBook(score)
    openBook(source, -1)
    settings.mode = embedded.dataset.mode as Mode
    solveSelection(printedRange(source.labels, embedded.dataset.bars))
  } else compute(score, -1, settings)
} else if (query.get('piece') === 'clair') {
  playExample(exercises.length)
  const bars = query.get('bars')
  if (bars && book) {
    try { solveSelection(printedRange(book.labels, bars)) }
    catch (e) { message((e as Error).message) }
  }
} else playExample(0)
