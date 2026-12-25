import { assess, compareGrades } from '../engine/assessment.ts'
import { compareCandidates, passage, type Candidate } from '../engine/explore.ts'
import type { Result } from '../engine/simulate.ts'
import { clamp, pitchName, type PinMap } from '../engine/types.ts'
import type { AlternativeReply } from '../worker.ts'
import Simulator from '../worker.ts?worker&inline'
import { formatTime } from './roll.ts'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
type Entry = Candidate & { label: string; grade: ReturnType<typeof assess> }

export function alternatives(load: (result: Result, index: number, pins: PinMap) => void, message: (text: string) => void) {
  const dialog = $<HTMLDialogElement>('alternatives-dialog')
  const form = $<HTMLFormElement>('passage-form')
  const range = $<HTMLFieldSetElement>('passage-range')
  const start = $<HTMLInputElement>('passage-start'), end = $<HTMLInputElement>('passage-end')
  const search = $<HTMLButtonElement>('compare-passages'), more = $<HTMLButtonElement>('search-further')
  const cancel = $<HTMLButtonElement>('cancel-search'), restore = $<HTMLButtonElement>('restore-piece')
  let source: { result: Result; index: number; pins: PinMap } | undefined
  let worker: Worker | undefined, width = 28, offset = 0, until = 0
  let entries: Entry[] = [], active: string | undefined
  let previewing = false
  let searchPins: PinMap = {}

  function busy(value: boolean) {
    range.disabled = search.disabled = value
    more.disabled = value || !entries.length || start.valueAsNumber !== offset || end.valueAsNumber !== until
    cancel.hidden = !value
    $('alternative-status').setAttribute('aria-busy', String(value))
  }
  function stop() {
    if (!worker) return
    worker.terminate()
    worker = undefined
    busy(false)
    $('alternative-status').textContent = 'Search stopped. Completed comparisons are retained.'
  }
  function render() {
    restore.hidden = !previewing
    const sorted = [...entries].sort((a, b) => Number(b.baseline) - Number(a.baseline) ||
      compareGrades(a.grade, b.grade) || compareCandidates(a, b))
    $('alternative-results').replaceChildren(...sorted.map(entry => {
      const { result: r } = entry
      const tr = document.createElement('tr')
      const acceleration = (['digit', 'palm', 'wrist'] as const).map(part =>
        r.viability.peaks[part].value.toFixed(1) + ' / ' + r.viability.bounds[part]).join(' · ')
      const values = [entry.label, r.quality.matched + ' / ' + r.score.notes.length,
        String(r.quality.extra.length), r.viability.maxCollision.toFixed(2), acceleration,
        [r.quality.timing, r.quality.duration, r.quality.velocity].map(v => v?.toFixed(1) ?? '—').join(' / '),
        !entry.grade.possible ? 'Checks failed' : entry.grade.sharedShortfallMs
          ? 'Shared holds ' + entry.grade.sharedShortfallMs + ' ms short' : 'Checks passed',
        entry.grade.possible ? entry.grade.comfort.toFixed(1) : '—']
      values.forEach((value, i) => {
        const cell = tr.insertCell()
        cell.textContent = value
        if (i === 6) {
          cell.className = !entry.grade.possible ? 'bad' : entry.grade.sharedShortfallMs ? '' : 'passed'
          cell.title = entry.grade.reason
        }
      })
      const preview = document.createElement('button')
      preview.className = 'button'
      preview.textContent = active === entry.signature ? 'Previewing' : 'Preview'
      preview.setAttribute('aria-label', 'Preview ' + entry.label)
      preview.setAttribute('aria-pressed', String(active === entry.signature))
      preview.onclick = () => {
        active = entry.signature
        previewing = true
        load(entry.result, -1, searchPins)
        render()
        dialog.close()
      }
      tr.insertCell().append(preview)
      return tr
    }))
    const headings = $('alternative-finger-head')
    headings.replaceChildren()
    for (const label of ['Source time', 'Note', ...sorted.map(entry => entry.label)]) {
      const cell = document.createElement('th')
      cell.scope = 'col'
      cell.textContent = label
      headings.append(cell)
    }
    const baseline = entries.find(entry => entry.baseline)?.result.solution.assignments
    $('alternative-fingers').replaceChildren(...(entries[0]?.result.score.notes ?? []).map(note => {
      const tr = document.createElement('tr')
      tr.insertCell().textContent = formatTime(offset + note.start, 3)
      tr.insertCell().textContent = pitchName(note.pitch)
      const original = baseline?.find(n => n.id === note.id)
      for (const entry of sorted) {
        const fingering = entry.result.solution.assignments.find(n => n.id === note.id)
        const cell = tr.insertCell()
        cell.textContent = fingering ? (fingering.side === 'left' ? 'L' : 'R') + fingering.finger : 'Unassigned'
        if (fingering?.finger !== original?.finger || fingering?.side !== original?.side) cell.className = 'changed'
      }
      return tr
    }))
    $('alternative-tables').hidden = !entries.length
  }
  function run(deeper: boolean) {
    if (!source || !form.reportValidity()) return
    const from = start.valueAsNumber, to = end.valueAsNumber
    if (deeper && (from !== offset || to !== until)) {
      message('Compare the changed time range before searching further.')
      return
    }
    try { passage(source.result.score, from, to) }
    catch (e) {
      const text = e instanceof Error ? e.message : 'Could not select this passage.'
      $('alternative-status').textContent = text
      message(text)
      return
    }
    stop()
    if (deeper) width *= 2
    else {
      entries = []
      active = undefined
      width = 28
      offset = from
      until = to
      render()
    }
    const before = entries.length
    busy(true)
    $('alternative-status').textContent = 'Searching ' + width + ' paths per onset; replaying each new fingering…'
    const job = worker = new Simulator()
    const finish = () => {
      job.terminate()
      worker = undefined
      busy(false)
    }
    job.onmessage = ({ data }: MessageEvent<AlternativeReply>) => {
      if (worker !== job) return
      if ('error' in data) {
        finish()
        $('alternative-status').textContent = data.error
        message(data.error)
      } else if (data.kind === 'candidate') {
        const candidate = data.candidate
        entries.push({ ...candidate, grade: assess(candidate.result), label: candidate.baseline ? 'Default' :
          'Alternative ' + (entries.filter(entry => !entry.baseline).length + 1) })
        render()
        $('alternative-status').textContent = entries.length + ' fingerings compared; search continues…'
      } else {
        finish()
        $('alternative-status').textContent = entries.length + ' fingerings compared · ' + width + ' paths per onset. ' +
          (entries.length === before ? 'No new fingerings found at this width. ' : '') +
          'Search further doubles the width; it does not prove feasibility or impossibility.'
      }
    }
    job.onerror = () => {
      if (worker !== job) return
      finish()
      const text = 'Alternative search failed. Completed comparisons are retained; try a shorter passage.'
      $('alternative-status').textContent = text
      message(text)
    }
    job.postMessage({ kind: 'alternatives', score: source.result.score, settings: source.result.settings, pins: searchPins,
      start: from, end: to, beamWidth: width, excluded: entries.map(entry => entry.signature) })
  }
  form.onsubmit = e => { e.preventDefault(); run(false) }
  more.onclick = () => run(true)
  cancel.onclick = stop
  for (const input of [start, end]) input.oninput = () => {
    more.disabled = true
    $('alternative-status').textContent = 'Time range changed. Compare fingerings to start a new comparison.'
  }
  dialog.addEventListener('close', stop)
  restore.onclick = () => {
    if (!source) return
    const original = source
    reset()
    load(original.result, original.index, original.pins)
  }
  function reset() {
    stop()
    source = undefined
    searchPins = {}
    entries = []
    active = undefined
    previewing = false
    dialog.close()
  }
  return {
    reset,
    open(result: Result, index: number, time: number, pins: PinMap) {
      if (source && !previewing && (result !== source.result || JSON.stringify(pins) !== JSON.stringify(source.pins)))
        reset()
      if (previewing) {
        // Changes inside an isolated preview apply to its own searches.
        // Returning to the full score restores the full score's constraints.
        const next = { ...searchPins }
        for (const note of result.score.notes) delete next[note.id]
        Object.assign(next, pins)
        if (JSON.stringify(next) !== JSON.stringify(searchPins)) {
          searchPins = next
          entries = []
          active = undefined
          busy(false)
          render()
          $('alternative-status').textContent = 'Pins changed. Compare again to find matching fingerings.'
        }
      }
      if (!source) {
        source = { result, index, pins }
        searchPins = pins
        const duration = Math.max(...result.score.notes.map(n => n.end), result.score.pedal?.at(-1)?.end ?? 0)
        const from = clamp(time, 0, Math.max(0, duration - .1))
        start.max = end.max = String(duration)
        start.valueAsNumber = Math.floor(from * 1000) / 1000
        end.valueAsNumber = Math.min(duration, start.valueAsNumber + 4)
        const count = Object.keys(pins).length
        $('alternative-source').textContent = result.score.name + (count ? ' · ' + count + ' pinned in full score' : '')
        $('alternative-status').textContent = 'Choose a time range in seconds, then compare its default fingering with alternatives.'
        busy(false)
        render()
      }
      dialog.showModal()
    },
  }
}
