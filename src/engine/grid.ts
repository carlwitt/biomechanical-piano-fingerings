import type { Score } from './types.ts'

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
