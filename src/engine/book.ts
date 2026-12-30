import { timeAtQuarter } from './grid.ts'
import { indexMeasures, markedXML, notationFor } from './musicxml.ts'
import { passage, pinsFor } from './explore.ts'
import { pedals, scoreEnd } from './pedal.ts'
import type { PinMap, Score, Notation, FingeringMap } from './types.ts'

export type Range = { first: number; last: number }
// Settings refer to printed bar labels, never zero-based page indices.
export function printedRange(labels: string[], bars: string): Range {
  const match = /^(\d+[a-z]?)(?:[-–](\d+[a-z]?))?$/i.exec(bars)
  if (match) {
    const first = labels.indexOf(match[1])
    const last = labels.indexOf(match[2] ?? match[1], first)
    if (first >= 0 && last >= first) return { first, last }
  }
  throw Error('Invalid bar range “' + bars + '”. Use printed bar numbers, e.g. 29-30.')
}

export function barLabel(labels: string[], { first, last }: Range) {
  return first === last ? 'Bar ' + labels[first] : 'Bars ' + labels[first] + '–' + labels[last]
}

export function barTimes(score: Score, notation: Notation) {
  return notation.barQuarters.map((q) => timeAtQuarter(score, q))
}

// Keep one set of original attack IDs across every page, passage and edit.
// Never concatenate independently simulated performances into a MIDI replay.
export function scoreBook(score: Score) {
  let source = notationFor(score, {})
  if (source.barQuarters.length < 2) throw Error('No measures found in the score.')
  let crop = indexMeasures(source)
  const times = barTimes(score, source)
  const labels = times.slice(1).map((_, i) => score.barNumbers?.[i] ?? String(i + 1))
  let end = scoreEnd(score)
  const fingers: PinMap = { ...source.pins, ...source.fingers }
  const pins: PinMap = { ...source.pins }
  const completed = new Set<number>()
  const bpmAt = (q: number) => score.tempos?.findLast((ev) => ev.quarter <= q)?.bpm ?? score.bpm
  const page = ({ first, last }: Range) =>
    crop(
      first,
      last,
      bpmAt(source.barQuarters[first]),
      pedals.filter(({ name }) =>
        score[name]?.some((p) => p.start < times[first] - 1e-8 && p.end > times[first] + 1e-8)),
    )
  function excerpt(range: Range): Score {
    const { first, last } = range
    if (first < 0 || last >= labels.length || first > last) throw Error('Choose a valid range of measures.')
    if (first === 0 && last === labels.length - 1) return score
    const start = times[first],
      stop = last === labels.length - 1 ? end : Math.min(end, times[last + 1])
    if (!(stop > start)) throw Error('No notes in these bars.')
    const part = passage(score, start, stop)
    const q = source.barQuarters[first],
      until = source.barQuarters[last + 1]
    const bpm = bpmAt(q)
    // Keep pedal and stress clocks local, with the original printed bar numbers.
    const rebase = <T extends { quarter: number }>(events: T[] = []): T[] => {
      const active = events.findLast((e) => e.quarter <= q)
      return [
        ...(active ? [{ ...active, quarter: 0 }] : []),
        ...events
          .filter((e) => e.quarter > q && e.quarter < until)
          .map((e) => ({ ...e, quarter: e.quarter - q })),
      ]
    }
    const tempos = [
      { time: 0, quarter: 0, bpm },
      ...(score.tempos ?? [])
        .filter((e) => e.quarter > q && e.quarter < until)
        .map((e) => ({ ...e, time: e.time - start, quarter: e.quarter - q })),
    ]
    const meters = rebase(score.meters)
    const notation = score.notation ? page(range) : undefined
    if (notation) {
      // A grace note may sound just before its written bar. Keep its ID
      // when the excerpt starts on that bar.
      const ids = new Set(notation.noteIds)
      const held = new Set(part.notes.map((n) => n.id))
      for (const n of score.notes)
        if (ids.has(n.id) && !held.has(n.id) && n.start < start) {
          part.notes.push({ ...n, start: 0, end: Math.min(stop - start, Math.max(0.001, n.end - n.start)) })
        }
      part.notes = part.notes
        .filter((n) => ids.has(n.id))
        .sort((a, b) => a.start - b.start || a.pitch - b.pitch)
      if (!part.notes.length) throw Error('No notes in these bars.')
    }
    return {
      ...part,
      name: score.name + ' · ' + barLabel(labels, range),
      notation,
      timeOffset: undefined,
      bpm,
      tempos,
      keys: rebase(score.keys),
      meters,
      meter: meters[0]?.quarter === 0 ? [meters[0].beats, meters[0].unit] : score.meter,
      barStarts: source.barQuarters.slice(first, last + 2).map((t) => t - q),
      barNumbers: labels.slice(first, last + 1),
    }
  }
  function rememberPedal(active: Score, range?: Range) {
    if (!active.pedalEdited && !score.pedalEdited) return
    const start = range ? times[range.first] : 0
    const stop = range && range.last < labels.length - 1 ? times[range.last + 1] : end
    const previous = score.pedal ?? []
    const pedal = (active.pedal ?? []).map(p => ({ ...p, start: p.start + start, end: p.end + start }))
    // Join clipped edges back to the original hold, not to a new retake.
    const before = previous.filter(p => p.start < start - 1e-8)
    const after = previous.filter(p => p.end > stop + 1e-8)
    const incoming = before.at(-1)
    if (incoming && incoming.end >= start) {
      if (active.pedalCut?.start && pedal.length) pedal[0] = { ...before.pop()!, end: pedal[0].end }
      else before[before.length - 1] = { ...incoming, end: start }
    }
    if (after.length && after[0].start <= stop) {
      if (active.pedalCut?.end && pedal.length) pedal.at(-1)!.end = after.shift()!.end
      else after[0] = { start: stop, end: after[0].end }
    }
    const combined = [...before, ...pedal, ...after]
    if (combined.length === previous.length && combined.every((p, i) =>
      Math.abs(p.start - previous[i].start) < 1e-8 && Math.abs(p.end - previous[i].end) < 1e-8)) return
    const next = { ...score, pedal: combined, pedalEdited: true }
    const notation = notationFor(next, {})
    crop = indexMeasures(notation)
    source = notation
    score = next
    end = scoreEnd(score)
  }
  function remember(active: Score, draft: PinMap, fixed: PinMap, played: FingeringMap, range?: Range | null) {
    if (range !== null) rememberPedal(active, range)
    for (const { id } of active.notes) {
      if (fixed[id]) pins[id] = fixed[id]
      else delete pins[id]
      if (draft[id]) fingers[id] = draft[id]
      else delete fingers[id]
      if (played[id]) completed.add(id)
    }
  }
  function exportXML() {
    const choices = Object.fromEntries(Object.entries(fingers).filter(([, p]) => p.finger)) as FingeringMap
    return markedXML(notationFor(score, choices), fingers, false, pins)
  }
  return {
    get score() { return score },
    labels,
    times,
    get end() { return end },
    get source() { return source },
    page,
    excerpt,
    remember,
    exportXML,
    completed,
    fingers,
    pins,
    constraints: (part: Score) => pinsFor(part, pins),
  }
}
export type Book = ReturnType<typeof scoreBook>
