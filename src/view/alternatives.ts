import { assess, compareGrades } from '../engine/assessment.ts'
import { compareCandidates, type Candidate } from '../engine/explore.ts'
import type { Result } from '../engine/simulate.ts'
import { clamp, pitchName, type PinMap } from '../engine/types.ts'
import type { AlternativeReply } from '../worker.ts'
import Simulator from '../worker.ts?worker&inline'
import { scoreBook, barLabel, type Book, type Range } from '../engine/book.ts'
import { musicalClock } from '../engine/grid.ts'
import { showComfort } from './score.ts'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
type Entry = Candidate & { label: string; grade: ReturnType<typeof assess> }

export function alternatives(load: (result: Result, index: number, pins: PinMap) => void, message: (text: string) => void) {
  const dialog = $<HTMLDialogElement>('alternatives-dialog')
  const form = $<HTMLFormElement>('passage-form')
  const range = $<HTMLFieldSetElement>('passage-range')
  const start = $<HTMLSelectElement>('passage-start'), end = $<HTMLSelectElement>('passage-end')
  const search = $<HTMLButtonElement>('compare-passages'), more = $<HTMLButtonElement>('search-further')
  const cancel = $<HTMLButtonElement>('cancel-search'), restore = $<HTMLButtonElement>('restore-piece')
  let source: { result: Result; index: number; pins: PinMap; book: Book } | undefined
  let worker: Worker | undefined, width = 28
  let compared: Range | undefined
  const selection = () => ({ first: start.selectedIndex, last: end.selectedIndex })
  const unchanged = () => compared?.first === start.selectedIndex && compared.last === end.selectedIndex
  let entries: Entry[] = [], active: string | undefined
  let previewing = false
  let searchPins: PinMap = {}

  function busy(value: boolean) {
    range.disabled = search.disabled = value
    more.disabled = value || !entries.length || !unchanged()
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
        !entry.grade.possible || !entry.grade.contactPassed ? 'Checks failed' : entry.grade.sharedShortfallMs
          ? 'Shared holds ' + entry.grade.sharedShortfallMs + ' ms short' : 'Checks passed']
      values.forEach((value, i) => {
        const cell = tr.insertCell()
        cell.textContent = value
        if (i === 5) {
          cell.className = !entry.grade.possible || !entry.grade.contactPassed ? 'bad' : entry.grade.sharedShortfallMs ? '' : 'passed'
          cell.title = entry.grade.reason
        }
      })
      showComfort(tr.insertCell(), entry.grade.possible ? entry.grade.comfort : undefined, '—')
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
    for (const label of ['Bar · count', 'Note', ...sorted.map(entry => entry.label)]) {
      const cell = document.createElement('th')
      cell.scope = 'col'
      cell.textContent = label
      headings.append(cell)
    }
    const baseline = entries.find(entry => entry.baseline)?.result.solution.assignments
    const score = entries[0]?.result.score
    const clock = score && musicalClock(score)
    $('alternative-fingers').replaceChildren(...(score?.notes ?? []).map(note => {
      const tr = document.createElement('tr')
      tr.insertCell().textContent = clock!.label(note.start)
      tr.insertCell().textContent = score?.notation?.labels[note.id] ?? pitchName(note.pitch)
      const original = baseline?.find(n => n.id === note.id)
      for (const entry of sorted) {
        const fingering = entry.result.solution.assignments.find(n => n.id === note.id)
        const cell = tr.insertCell()
        cell.textContent = fingering ? (fingering.side === 'left' ? 'L' : 'R') + fingering.finger : 'Unassigned'
        if (fingering?.finger !== original?.finger || fingering?.side !== original?.side) cell.className = 'changed'
      }
      return tr
    }))
    $('alternative-tables').hidden = !entries.length || !unchanged()
  }
  function run(deeper: boolean) {
    if (!source || !form.reportValidity()) return
    const selected = selection()
    if (deeper && !unchanged()) {
      message('Compare the selected bars before searching further.')
      return
    }
    const label = barLabel(source.book.labels, selected)
    let score
    try {
      score = source.book.excerpt(selected)
      if (score === source.result.score && !score.name.endsWith(' · ' + label))
        score = { ...score, name: score.name + ' · ' + label }
    } catch (e) {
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
      compared = selected
      render()
    }
    const before = entries.length
    busy(true)
    $('alternative-status').textContent = label + ' · Searching ' + width + ' paths per onset…'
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
        $('alternative-status').textContent = label + ' · ' + entries.length + ' fingerings compared…'
      } else {
        finish()
        $('alternative-status').textContent = label + ' · ' + entries.length + ' fingerings compared · ' + width + ' paths per onset. ' +
          (entries.length === before ? 'No new fingerings found at this width. ' : '') +
          'Search further doubles the search width.'
      }
    }
    job.onerror = () => {
      if (worker !== job) return
      finish()
      const text = 'Alternative search failed. Completed comparisons are retained; try a shorter passage.'
      $('alternative-status').textContent = text
      message(text)
    }
    job.postMessage({ kind: 'search', score, settings: source.result.settings, pins: searchPins,
      beamWidth: width, excluded: entries.map(entry => entry.signature) })
  }
  form.onsubmit = e => { e.preventDefault(); run(false) }
  more.onclick = () => run(true)
  cancel.onclick = stop
  for (const input of [start, end]) input.onchange = () => {
    if (start.selectedIndex > end.selectedIndex) {
      const other = input === start ? end : start
      other.selectedIndex = input.selectedIndex
    }
    more.disabled = !entries.length || !unchanged()
    $('alternative-tables').hidden = more.disabled
    $('alternative-status').textContent = unchanged() && entries.length
      ? entries.length + ' fingerings compared'
      : 'Compare fingerings for the selected bars.'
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
    compared = undefined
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
        let book: Book
        try {
          book = scoreBook(result.score)
        } catch (e) {
          message((e as Error).message)
          return
        }
        source = { result, index, pins, book }
        searchPins = pins
        const current = clamp(book.times.findLastIndex(t => t <= time + 1e-6), 0, book.labels.length - 1)
        for (const input of [start, end]) {
          input.replaceChildren(...book.labels.map((label, i) => new Option(label, String(i))))
          input.selectedIndex = current
        }
        const count = Object.keys(pins).length
        $('alternative-source').textContent = result.score.name + (count ? ' · ' + count + ' pinned in full score' : '')
        $('alternative-status').textContent = 'Choose one or more bars to compare fingerings.'
        busy(false)
        render()
      }
      dialog.showModal()
    },
  }
}
