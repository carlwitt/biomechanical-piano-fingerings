import type { PedalSpan, Score } from './types.ts'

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
  const duration = score.notes.reduce((end, n) => Math.max(end, n.end), Math.max(1, spans.at(-1)?.end ?? 0))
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
