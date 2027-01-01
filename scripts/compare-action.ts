// Usage: node --experimental-strip-types scripts/compare-action.ts BASE/src/engine [cache]
// Use a fresh cache when changing either the baseline or the examples.
import { resolve } from 'node:path'
import { serialize, deserialize } from 'node:v8'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { examples } from '../src/engine/examples.ts'
import { scoreFromNotes } from '../src/engine/midi.ts'
import { Keyboard, keyFor, travelAt, type KeyRequests } from '../src/engine/keyboard.ts'
import { compare, type simulate } from '../src/engine/simulate.ts'
import { ContactAudit } from '../src/engine/contact-audit.ts'
import { HZ, poseAt, padsOf } from '../src/engine/motion.ts'
import { keyBodiesOf } from '../src/engine/collisions.ts'

const base = resolve(process.argv[2])
const baseline: typeof simulate = (await import(base + '/simulate.ts')).simulate
const Old: typeof Keyboard = (await import(base + '/keyboard.ts')).Keyboard
const pattern = (name: string, pitches: number[], spacing: number, hold: number) =>
  scoreFromNotes(name, 120, pitches.map((pitch, i) => ({
    pitch, start: .2 + i * spacing, end: .2 + i * spacing + hold, velocity: 45 + i % 5 * 15,
  })))
const scores = [...examples, pattern('Repeats', Array(16).fill(60), .105, .075),
  pattern('Jumps', [60, 73, 62, 75, 64, 78, 65, 80, 67, 82], .12, .105),
  pattern('Chromatic', [60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72], .09, .085)]

const lead = Math.ceil(.11 * HZ)
function capture(score: typeof scores[number]) {
  const start = performance.now()
  const r = baseline(score)
  const solveMs = performance.now() - start
  const frames: KeyRequests[] = []
  const board = new Old()
  for (let f = -lead; f <= Math.ceil(r.duration * HZ); f++) {
    const poses = r.motions.map(m => poseAt(m, f / HZ))
    board.step(poses.flatMap(padsOf), f / HZ, 1 / HZ, poses.flatMap(keyBodiesOf))
    frames.push(board.requestsAtPose())
  }
  return { frames, assignments: r.solution.assignments, solveMs, strikes: r.strikes }
}
const cache = process.argv[3]
const data: ReturnType<typeof capture>[] = cache && existsSync(cache)
  ? deserialize(readFileSync(cache)) : scores.map(capture)
if (cache && !existsSync(cache)) writeFileSync(cache, serialize(data))

function replay(Board: typeof Keyboard, i: number, audit?: ContactAudit) {
  const board = new Board()
  data[i].frames.forEach((frame, f) => {
    const t = (f - lead) / HZ
    board.step([], t, 1 / HZ, [], frame)
    audit?.sample(board, t)
  })
  return board.strikes.sort((a, b) => a.start - b.start || a.pitch - b.pitch)
}

const deltas: number[][] = [], depths: number[] = []
console.log('Passage, notes, old/new matched/extra/unintended/no nearby strike')
scores.forEach((score, i) => {
  function measure(Board: typeof Keyboard) {
    const audit = new ContactAudit(score.notes, data[i].assignments)
    const hits = replay(Board, i, audit)
    const q = compare(score.notes, hits)
    const issues = audit.issues.filter(e => e.kind === 'unintended')
    // Allow one sample of interpolation and up to 18 ms of hammer flight.
    const silent = issues.filter(e => !hits.some(h => h.pitch === e.pitch &&
      h.start * HZ >= e.first - 1 && h.start * HZ <= e.last + 7)).length
    return { hits, q, issues, silent }
  }
  const a = measure(Old), b = measure(Keyboard)
  const midi = (hits: typeof a.hits) => hits.map(h => [h.pitch, h.start, h.end, h.velocity])
  if (JSON.stringify(midi(a.hits)) !== JSON.stringify(midi(data[i].strikes)))
    throw Error('Baseline replay differs from original output for ' + score.name)
  depths.push(...b.issues.map(e => e.depth))
  a.q.pairs.forEach((x, j) => {
    const y = b.q.pairs[j]
    if (x && y) deltas.push([(y.start - x.start) * 1000, y.velocity - x.velocity, (y.end - x.end) * 1000,
      Math.round(y.start * 1920) - Math.round(x.start * 1920)])
  })
  console.log(score.name, score.notes.length, ...[a, b].map(x =>
    [x.q.matched, x.q.extra.length, x.issues.length, x.silent].join('/')))
})
function quantiles(samples: number[], fractions: number[]) {
  const sorted = samples.slice().sort((a, b) => a - b)
  return fractions.map(f => +sorted[Math.floor(f * (sorted.length - 1))]?.toFixed(4))
}
console.log('Unintended peak depths min/median/max', quantiles(depths, [0, .5, 1]))
for (const [i, name] of ['onset ms', 'velocity', 'off ms', 'export onset ticks'].entries()) {
  const d = deltas.map(p => p[i]), abs = d.map(Math.abs)
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length
  console.log(name, 'pairs, changed, bias, MAE, p95, max', d.length, abs.filter(x => x > 1e-8).length,
    mean(d).toFixed(3), mean(abs).toFixed(3), ...quantiles(abs, [.95, 1]))
}
console.log('Frames, baseline solve ms', data.reduce((s, d) => s + d.frames.length, 0),
  Math.round(data.reduce((s, d) => s + d.solveMs, 0)))
const times: number[][] = [[], []]
for (let round = 0; round < 66; round++) {
  for (const j of [round % 2, 1 - round % 2]) {
    const start = performance.now()
    scores.forEach((_, i) => replay(j ? Keyboard : Old, i))
    if (round >= 6) times[j].push(performance.now() - start)
  }
}
console.log('Replay ms p25/50/75', times.map(t => quantiles(t, [.25, .5, .75])))

// Challenge cases outside the usual planner velocity range. Each row is
// [target depression, linear ramp duration in ms] at 1 kHz.
function probe(Board: typeof Keyboard, moves: number[][]) {
  const b = new Board(), k = keyFor(60)!, z = -20
  let frame = 0, depth = 0
  for (const [to, ms] of moves) {
    const from = depth
    for (let i = 1; i <= ms; i++) {
      depth = from + (to - from) * i / ms
      const point = { x: k.x, y: 8 - depth * travelAt(k, z), z }
      b.step([{ point, radius: 8, side: 'right', finger: 2 }], ++frame / 1000, .001)
    }
  }
  return b.strikes.map(h => h.velocity)
}
for (const [label, moves] of Object.entries({
  silent: [[1, 1000]],
  repeat: [[.9, 36], [.35, 18], [.9, 22]],
  premature: [[.75, 12], [.35, 9], [.8, 4]],
  braking: [[.67, 25], [.69, 20], [1, 10]],
})) console.log(label, 'old/new velocities', probe(Old, moves), probe(Keyboard, moves))
