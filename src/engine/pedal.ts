import type { Pedals, PedalSpan, Score } from './types.ts'

// Left to right as seen by the pianist. Keep `pedal` for existing damper scores.
export const pedals = [
  { name: 'soft', cc: 67, attribute: 'soft-pedal' },
  { name: 'sostenuto', cc: 66, attribute: 'sostenuto-pedal' },
  { name: 'pedal', cc: 64, attribute: 'damper-pedal' },
] as const

export function pedalsEnd(score: Pedals) {
  return Math.max(...pedals.map(({ name }) => score[name]?.at(-1)?.end ?? 0))
}

export function scoreEnd(score: Score) {
  return score.notes.reduce((t, n) => Math.max(t, n.end), pedalsEnd(score))
}

export function clipPedals(score: Score, start: number, end: number): Pedals {
  const overlaps = (p: PedalSpan) => p.start < end - 1e-8 && p.end > start + 1e-8
  const clip = (p: PedalSpan) => ({ start: Math.max(p.start, start) - start, end: Math.min(p.end, end) - start })
  const sostenuto = score.sostenuto?.filter(overlaps).map(p => {
    if (p.start >= start) return { ...p, ...clip(p) }
    // Clipping makes later notes look like opening attacks. Don't latch them.
    const captured = p.captured ?? score.notes.filter(n => n.start <= p.start && n.end > start).map(n => n.pitch)
    return { ...clip(p), captured }
  })
  return { pedal: score.pedal?.filter(overlaps).map(clip), soft: score.soft?.filter(overlaps).map(clip), sostenuto }
}

// Binary damper commands do not measure foot travel. These soft references
// in seconds flag terse controller gestures without changing the performance.
export const pedalReference = { down: 0.08, up: 0.04, cycle: 0.18 }

const shortfall = (seconds: number, reference: number) =>
  seconds + 1e-8 >= reference ? 0 : (1 - seconds / reference) ** 2

export function pedalTiming(score: Score) {
  const spans = score.pedal ?? []
  let total = 0,
    flagged = 0
  const events = spans.map(({ start, end }, i) => {
    const previous = spans[i - 1]
    const gap = previous ? start - previous.end : null
    const hold = end - start
    // A clipped edge of an isolated passage is not an observed stroke.
    const clipped = !!((i === 0 && score.pedalCut?.start) || (i === spans.length - 1 && score.pedalCut?.end))
    const cycle = !previous || (i === 1 && score.pedalCut?.start) ? null : start - previous.start
    const short = clipped ? 0 : shortfall(hold, pedalReference.down)
    // A MusicXML change has one timestamp and no measured up interval.
    // Close CC64 edges can encode a notated retake, so weight gaps less.
    const quick = gap == null || gap <= 0 ? 0 : shortfall(gap, pedalReference.up)
    const rapid = cycle == null ? 0 : shortfall(cycle, pedalReference.cycle)
    // One gesture can be both short and part of a rapid cycle.
    const severity = Math.max(short, 0.5 * quick, rapid)
    if (severity) flagged++
    total += severity
    return { start, end, hold, gap, cycle, clipped, short, quick, rapid, severity }
  })
  const duration = Math.max(1, scoreEnd(score))
  // Normalize by the musical duration, excluding the replay tail. Keep
  // the timing deduction bounded even for a very noisy controller.
  const penalty = Math.round((100 * total) / (total + 0.5 * duration)) / 10
  return { events, flagged, penalty }
}

export type PedalTiming = ReturnType<typeof pedalTiming>
export type PedalEvent = PedalTiming['events'][number]

export function pedalAt(spans: PedalSpan[], time: number) {
  let lo = 0,
    hi = spans.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (spans[mid].start <= time) lo = mid + 1
    else hi = mid
  }
  return lo && time < spans[lo - 1].end ? lo - 1 : -1
}

export function pedalFlags(p: PedalEvent) {
  return [p.short && 'Short press', p.quick && 'Short lift', p.rapid && 'Rapid cycle']
    .filter(Boolean)
    .join(' · ')
}
