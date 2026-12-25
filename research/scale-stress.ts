// Run after npm run compare:scales with node --experimental-strip-types research/scale-stress.ts.
import { readFileSync, writeFileSync } from 'node:fs'
import { scoreFromNotes } from '../src/engine/midi.ts'
import { compare, planningSettings, simulate, HZ, type Result } from '../src/engine/simulate.ts'
import { assess, motionLoad } from '../src/engine/assessment.ts'
import { plan, type Plan } from '../src/engine/planner.ts'
import { keyFor, Keyboard } from '../src/engine/keyboard.ts'
import { defaults, type Side } from '../src/engine/types.ts'
import { PARTS } from '../src/engine/hand.ts'
import { STRIDE, StressRecorder } from '../src/engine/stress.ts'
import { accelerationLimit, refine } from '../src/engine/refine.ts'
import { motionFor, poseAt, padsOf } from '../src/engine/motion.ts'
import { optimize } from '../src/engine/trajectory.ts'
import { keyBodiesOf } from '../src/engine/collisions.ts'
import { validate } from '../src/engine/validation.ts'

type Case = {
  key: string
  side: Side
  direction: string
  pitches: number[]
  reference: number[]
  planned: number[]
  alternatives: string[]
  exact: boolean
}
const base = new URL('../examples/major-scales.comparison.json', import.meta.url)
const cases: Case[] = JSON.parse(readFileSync(base, 'utf8')).results
const seq = (p: Plan) => p.assignments.map((n) => n.finger).join('')
const round = (x: number) => Number(x.toFixed(3))
function loadComponents(r: Result) {
  const m = r.measures
  const frames = m.angle.length / STRIDE
  const sum = [0, 0, 0, 0]
  const count = r.settings.mode === 'left' ? 0 : PARTS
  let peak = 0,
    peakFrame = 0,
    peakPart = 0
  for (let f = 0; f < frames; f++) {
    const start = f * STRIDE + count
    const high = [0, 0, 0, 0]
    for (let j = 0; j < PARTS; j++) {
      const i = start + j
      high[0] = Math.max(high[0], m.stretch[i])
      high[1] = Math.max(high[1], m.rotation[i])
      high[2] = Math.max(high[2], (100 * m.acceleration[i]) / accelerationLimit(j))
      high[3] = Math.max(high[3], m.transfer[i])
      if (m.transfer[i] > peak) {
        peak = m.transfer[i]
        peakFrame = f
        peakPart = j
      }
    }
    high.forEach((v, k) => (sum[k] += v ** (k === 3 ? 4 : 2)))
  }
  const [stretch, rotation, acceleration, transfer] = sum.map((x, k) => (x / frames) ** (k === 3 ? 0.25 : 0.5))
  const load = 100 * motionLoad(r)
  if (Math.abs(load - (stretch + rotation + acceleration + 2 * transfer) / 5) > 1e-7)
    throw Error('Check scoring formula')
  return {
    comfort: round(100 - load),
    stretch: round(stretch),
    rotation: round(rotation),
    acceleration: round(acceleration),
    transfer: round(transfer),
    peak,
    peakAt: round(peakFrame / HZ),
    peakFinger: peakPart < 15 ? 1 + Math.floor(peakPart / 3) : peakPart === 15 ? 'palm' : 'wrist',
  }
}

function measure(r: Result) {
  const hits = r.quality.pairs
  const repeats = hits.flatMap((h, i) => (h && hits[i + 1]?.finger === h.finger ? [i] : []))
  const holds = hits.map((h) => (h ? 1000 * (h.end - h.start) : 0))
  const black = (finger: number) => hits.filter((h) => h?.finger === finger && keyFor(h.pitch)?.black).length
  const a = assess(r)
  return {
    digits: seq(r.solution),
    possible: a.possible,
    reason: a.reason,
    effort: round(r.solution.effort),
    rankedComfort: a.comfort,
    contactPenalty: round(a.contactPenalty),
    fidelityError: a.fidelityError,
    ...loadComponents(r),
    repeatNotes: repeats.map((i) => i + 1).join(' '),
    repeatHoldsMs: repeats.map((i) => round(holds[i])).join(' '),
    holdsMs: holds.map(round).join(' '),
    meanHoldErrorMs: round(r.quality.duration ?? NaN),
    velocityError: round(r.quality.velocity ?? NaN),
    travelMm: round(r.measures.travel),
    blackThumb: black(1),
    blackLittle: black(5),
  }
}
// Counterfactual: restore the ordinary release target at the repeated
// fingers or across the whole scale. Rerun IK and keyboard with the same anchors.
function probe(r: Result, side: Side, holdMs: number, all = false) {
  const m = motionFor(r.solution, side, r.settings.scale)!
  const ids: number[] = []
  for (const track of m.tracks)
    for (const [j, g] of track.entries()) {
      if (track[j + 1]?.note.id === g.note.id + 1) ids.push(g.note.id)
      else if (!all) continue
      g.lift = g.note.start + holdMs / 1000 + 0.012
    }
  const frames = r.depths.length / 88
  optimize([m], r.duration)
  refine([m], frames)
  const rec = new StressRecorder(frames, HZ, r.settings.scale)
  const board = new Keyboard()
  for (let f = -Math.ceil(0.11 * HZ); f <= frames; f++) {
    const pose = poseAt(m, f / HZ)
    if (f < frames) board.step(padsOf(pose), f / HZ, 1 / HZ, keyBodiesOf(pose))
    if (f >= -1) rec.sample(f, [pose], board.depths)
  }
  const q = compare(r.score.notes, board.strikes)
  const ok =
    q.matched === r.score.notes.length &&
    q.pairs.every((n, i) => n?.side === side && n.finger === r.solution.assignments[i].finger) &&
    !q.extra.length
  const checks = validate(rec.data, [m], ok)
  const holds = ids.map((i) => q.pairs[i]).map((h) => (h ? round(1000 * (h.end - h.start)) : 'miss'))
  const load = loadComponents({ ...r, measures: rec.data, motions: [m] })
  const peaks = ids.map((i) => {
    const note = r.solution.assignments[i]
    const part = (side === 'right' ? PARTS : 0) + note.finger * 3 - 1
    let peak = 0
    for (let f = Math.round(note.start * HZ); f < Math.round((note.start + 0.37) * HZ); f++)
      peak = Math.max(peak, rec.data.transfer[f * STRIDE + part])
    return peak
  })
  return {
    targetMs: holdMs,
    holds: holds.join(' '),
    missed: 8 - q.matched,
    extra: q.extra.length,
    passed: checks.passed,
    ...load,
    reusedTipPeaks: peaks.join(' '),
    digitPeak: round(checks.peaks.digit.value),
    holdErrorMs: round(q.duration ?? NaN),
    velocityError: round(q.velocity ?? NaN),
  }
}

const probes = []
const rows = []
for (const item of cases.filter((c) => !c.exact)) {
  const { key, side, direction } = item
  const settings = { ...defaults, mode: side }
  const score = scoreFromNotes(
    key,
    120,
    item.pitches.map((pitch, i) => ({ pitch, start: 0.25 + i * 0.25, end: 0.45 + i * 0.25, velocity: 70 })),
  )
  const forecast = planningSettings(settings)
  const withTransfer = seq(plan(score.notes, forecast))
  // Declining changed blocks selects the prior search without the transfer forecast.
  const withoutTransfer = seq(plan(score.notes, forecast, [], () => false))
  for (const [which, digits] of [
    ['solver', item.planned.join('')],
    ['reference', item.reference.join('')],
    ...item.alternatives.map((d) => ['variant', d]),
  ]) {
    const pins = Object.fromEntries([...digits].map((x, i) => [i, { side, finger: Number(x) }]))
    const fixed = which === 'solver' ? undefined : plan(score.notes, forecast, [], undefined, pins)
    const result = simulate(score, settings, fixed)
    if (seq(result.solution) !== digits) throw Error('Scale comparison changed. Regenerate it first.')
    const measured = measure(result)
    const full = probe(result, side, 200, true)
    rows.push({
      key,
      side,
      direction,
      which,
      ...measured,
      withTransfer,
      withoutTransfer,
      fullTargetPassed: full.passed,
      fullTargetHoldErrorMs: full.holdErrorMs,
      fullTargetVelocityError: full.velocityError,
      fullTargetComfort: full.comfort,
      fullTargetStretch: full.stretch,
      fullTargetRotation: full.rotation,
      fullTargetAcceleration: full.acceleration,
      fullTargetTransfer: full.transfer,
      fullTargetPeak: full.peak,
    })
    if (which === 'solver' && measured.repeatNotes)
      for (const target of [120.84, 160, 200]) {
        probes.push({ key, side, direction, ...probe(result, side, target) })
      }
  }
}
for (const [name, table] of [
  ['stress', rows],
  ['release', probes],
] as const) {
  if (!table.length) continue
  const csv = [Object.keys(table[0]), ...table.map((r) => Object.values(r))]
    .map((row) => row.map((x) => JSON.stringify(x)).join(','))
    .join('\n')
  writeFileSync(new URL('major-scales.current.' + name + '.csv', base), csv + '\n')
}
console.log(rows.length + ' replays, ' + rows.filter((r) => r.possible).length + ' passed.')
