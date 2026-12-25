// Run with node --experimental-strip-types research/scale-turnaround.ts
import assert from 'node:assert/strict'
import { assess, motionLoad } from '../src/engine/assessment.ts'
import { PARTS } from '../src/engine/collisions.ts'
import { editPlan } from '../src/engine/ergonomics.ts'
import { examples } from '../src/engine/examples.ts'
import { alternativePlans, pinnedPlan, type Plan } from '../src/engine/planner.ts'
import { HZ, planningSettings, simulate, solve, type Result } from '../src/engine/simulate.ts'
import { STRIDE } from '../src/engine/stress.ts'
import { defaults, pitchName, type PinMap } from '../src/engine/types.ts'

const score = examples[1]
const settings = { ...defaults, mode: 'right' as const }
const forecast = planningSettings(settings)
const reference = '123 1234 123 123454321 321 4321 321'.replaceAll(' ', '')
const digits = (p: Plan) => p.assignments.map(n => n.finger).join('')
const pins = (seq: string): PinMap => Object.fromEntries([...seq].map((f, i) =>
  [score.notes[i].id, { side: settings.mode, finger: Number(f) }]))
const rank = (plans: Plan[], seq: string) => plans.findIndex(p => digits(p) === seq) + 1 || 'absent'

assert.equal(score.notes.length, reference.length)
const boundary = score.notes.findIndex(n => n.pitch === 72)
assert.equal(boundary, 7)
const before = score.notes.slice(0, boundary)
const through = score.notes.slice(0, boundary + 1)
const prefix = reference.slice(0, boundary)
const width = 32
const parents = alternativePlans(before, forecast, [], width)
// For this solo line each retained history has five continuations. Reconstruct
// each with fixed digits to inspect the costs before the beam is truncated.
const branches = parents.flatMap(parent => [1, 2, 3, 4, 5].map(f =>
  pinnedPlan(through, forecast, [], pins(digits(parent) + f)))).sort((a, b) => a.effort - b.effort)
const kept = alternativePlans(through, forecast, [], width)
assert.deepEqual(branches.slice(0, width).map(digits), kept.map(digits))
console.log('Reference rank at B4', rank(parents, prefix), 'and at C5', rank(branches, prefix + '1'))
console.log('C5 cutoff', kept.at(-1)!.effort, 'at width', width)
console.table([prefix + '1', prefix + '5', '12312312'].map(seq => {
  const p = branches.find(p => digits(p) === seq)!
  const a = p.anchors.right
  return { seq, rank: rank(branches, seq), cost: p.effort, anchorShiftMm: a[boundary].x - a[boundary - 1].x }
}))
for (const size of [width, 128]) {
  const pool = alternativePlans(score.notes, forecast, [], size)
  console.log('Width', size, 'best cost', pool[0].effort, 'reference rank', rank(pool, reference))
}

function measure(label: string, r: Result) {
  const grade = assess(r)
  const transfer = r.measures.transfer
  // Rescore the same recorded motion, removing only the transfer term.
  const control = { ...r, measures: { ...r.measures, transfer: new Uint8Array(transfer.length) } }
  const crossings = [boundary, score.notes.length - boundary].map(i => score.notes[i].start)
  const halfBeat = (score.notes[1].start - score.notes[0].start) / 2
  let total = 0, near = 0
  for (let frame = 0; frame < transfer.length / STRIDE; frame++) {
    const offset = frame * STRIDE + PARTS
    const term = (Math.max(...transfer.subarray(offset, offset + PARTS)) / 100) ** 4
    total += term
    if (crossings.some(t => frame >= Math.round((t - halfBeat) * HZ) && frame < Math.round((t + halfBeat) * HZ)))
      near += term
  }
  return {
    label, fingers: digits(r.solution), hits: r.quality.matched, extras: r.quality.extra.length,
    possible: grade.possible, error: grade.fidelityError, effort: r.solution.effort.toFixed(3),
    wristMm: r.body.summary.travelMm.toFixed(1), comfort: grade.comfort,
    transferPoints: (100 * (motionLoad(r) - motionLoad(control))).toFixed(3),
    crossingShare: (100 * near / total).toFixed(1) + '%', withoutTransfer: assess(control).comfort,
  }
}

const automatic = solve(score, settings)
const fixed = solve(score, settings, pins(reference))
console.log('Automatic replays', automatic.search.fingerings)
console.table([automatic, fixed].flatMap((r, i) => {
  const name = i ? 'Reference' : 'Automatic'
  return [measure(name + ' before smoothing', simulate(score, { ...settings, armInertia: false }, r.solution)),
    measure(name + ' final', r)]
}))
const b4 = score.notes.filter(n => n.pitch === 71)
const twoPins = Object.fromEntries(b4.map(n => [n.id, { side: settings.mode, finger: 4 }]))
const edited = editPlan(score, settings, twoPins, automatic.solution)
console.log('Pinned', b4.map(n => pitchName(n.pitch) + ' at note ' + (score.notes.indexOf(n) + 1)),
  'played reference', edited.quality.pairs.map(h => h?.finger).join('') === reference, 'possible', assess(edited).possible)
