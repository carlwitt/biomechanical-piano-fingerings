import type { Score } from './types.ts'

export function quarterAt(score: Score, time: number) {
  const event = score.tempos?.findLast((e) => e.time <= time) ?? { time: 0, bpm: score.bpm, quarter: 0 }
  return event.quarter + ((time - event.time) * event.bpm) / 60
}

export function timeAtQuarter(score: Score, q: number) {
  const e = score.tempos?.findLast((ev) => ev.quarter <= q) ?? { quarter: 0, time: 0, bpm: score.bpm }
  return e.time + ((q - e.quarter) * 60) / e.bpm
}

export type Tick = { time: number; bar: string; count: number; accent: boolean }

// Keep the horizontal positions on the simulation clock. Convert each
// written count separately, including tempo changes inside a measure.
export function musicalGrid(score: Score, duration: number): Tick[] {
  const offset = score.timeOffset ?? 0
  const tempo = score.tempos ?? []
  const meters = score.meters ?? []
  const starts = score.barStarts
  const ticks: Tick[] = []
  let ti = 0,
    mi = 0
  function time(q: number) {
    while (ti + 1 < tempo.length && tempo[ti + 1].quarter <= q) ti++
    const e = tempo[ti]
    return (e?.time ?? 0) + ((q - (e?.quarter ?? 0)) * 60) / (e?.bpm ?? score.bpm) - offset
  }
  let q = 0
  for (let i = 0; i < 40000 && time(q) <= duration; i++) {
    if (starts && i >= starts.length - 1) {
      ticks.push({ time: time(q), bar: '', count: 1, accent: true })
      break
    }
    while (mi + 1 < meters.length && meters[mi + 1].quarter <= q + 1e-8) mi++
    const meter = meters[mi]?.quarter <= q + 1e-8 ? meters[mi] : undefined
    const beats = meter?.beats ?? (meters.length ? 4 : (score.meter?.[0] ?? 4))
    const unit = meter?.unit ?? (meters.length ? 4 : (score.meter?.[1] ?? 4))
    const step = 4 / unit
    const end = starts?.[i + 1] ?? Math.min(q + beats * step, meters[meter ? mi + 1 : mi]?.quarter ?? Infinity)
    const bar = score.barNumbers?.[i] ?? String(i + 1)
    if (!(step > 0) || end < q) break
    for (let j = 0; j < 256 && q + j * step < end - 1e-8; j++) {
      const t = time(q + j * step)
      if (t > duration || ticks.length >= 100000) return ticks
      ticks.push({
        time: t,
        bar,
        count: j + 1,
        accent: j === 0 || (unit === 8 && beats >= 6 && beats % 3 === 0 && j % 3 === 0),
      })
    }
    q = end
  }
  return ticks
}

// Use written counts (eighths in 9/8). Interpolate in quarters so a tempo
// change inside a count doesn't move a note to the wrong subdivision.
export function musicalClock(score: Score) {
  const offset = score.timeOffset ?? 0
  const end = score.notes.reduce((t, n) => Math.max(t, n.end), score.pedal?.at(-1)?.end ?? 0)
  const ticks = musicalGrid(score, end + 1e-7)
  const starts = ticks.filter(tick => tick.count === 1)
  // Draw the closing barline without inventing a new measure in the replay tail.
  const closing = starts.length > 1 && Math.abs(starts.at(-1)!.time - end) < 1e-7
  if (closing) ticks[ticks.length - 1].bar = ''
  const bars = starts.filter(tick => tick.bar).map((tick, i) => {
    const q = quarterAt(score, tick.time + offset)
    const meter = score.meters?.findLast(m => m.quarter <= q + 1e-8)
    const unit = meter?.unit ?? (score.meters?.length ? 4 : score.meter?.[1] ?? 4)
    const next = starts[i + 1]
    const limit = next ? quarterAt(score, next.time + offset) : Infinity
    return { ...tick, q, step: 4 / unit, limit }
  })
  function at(time: number): { bar: string; count: number | 'end' } {
    if (!bars.length) return { bar: '1', count: 1 }
    if (closing && time >= end - 1e-7) return { bar: bars.at(-1)!.bar, count: 'end' }
    const t = Math.min(time, end)
    let lo = 0, hi = bars.length
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1
      if (bars[mid].time <= t + 1e-7) lo = mid
      else hi = mid
    }
    const { bar, q, step, limit } = bars[lo]
    const count = 1 + Math.max(0, quarterAt(score, t + offset) - q) / step
    const rounded = Math.round(count * 100) / 100
    if (q + (rounded - 1) * step >= limit - 1e-7)
      return { bar, count: Math.floor(count * 100) / 100 }
    return { bar, count: rounded }
  }
  function label(time: number) {
    const { bar, count } = at(time)
    return 'Bar ' + bar + ' · ' + count
  }
  function seek(bar: string, count: number | 'end' = 1) {
    if (count === 'end') return closing && bars.at(-1)?.bar === bar ? end : undefined
    const start = bars.find(b => b.bar === bar)
    if (!start || !Number.isFinite(count) || count < 1) return
    const q = start.q + (count - 1) * start.step
    if (q >= start.limit - 1e-7) return
    const t = timeAtQuarter(score, q) - offset
    if (t >= -1e-8 && t <= end + 1e-8) return Math.max(0, t)
  }
  return { at, label, seek, ticks }
}
