import assert from 'node:assert/strict'
import { test } from 'node:test'
import { explore, fingeringSignature, passage } from '../src/engine/explore.ts'
import { scoreFromNotes } from '../src/engine/midi.ts'
import { alternativePlans } from '../src/engine/planner.ts'
import { simulate } from '../src/engine/simulate.ts'
import { defaults } from '../src/engine/types.ts'

const score = scoreFromNotes('passage test', 120, [
  { pitch: 60, start: 1, end: 2, velocity: 70 },
  { pitch: 64, start: 2, end: 2.5, velocity: 80 },
  { pitch: 67, start: 3, end: 4, velocity: 90 },
])
score.pedal = [{ start: .5, end: 2.5 }, { start: 3, end: 4.5 }]

test('solver progress follows real replay phases without changing the result', () => {
  const excerpt = passage(score, 1, 2.4)
  const steps: string[] = []
  const reported = simulate(excerpt, defaults, undefined, step => steps.push(step))
  const ordinary = simulate(excerpt, defaults)
  const phases = [
    'Planning finger assignments',
    'Evaluating initial fingering',
    'Preparing wrist paths',
    'Optimizing joint trajectories',
    'Refining collision clearance',
    'Replaying physical key contacts',
    'Validating note accuracy',
    'Searching additional fingering paths',
  ]
  let previous = -1
  for (const phase of phases) {
    const index = steps.findIndex((step, i) => i > previous && step.startsWith(phase))
    assert.ok(index > previous, 'Missing or out-of-order phase: ' + phase)
    previous = index
  }
  assert.match(steps.at(-1)!, /^Selected best result/)
  assert.deepEqual(reported.solution, ordinary.solution)
  assert.deepEqual(reported.strikes, ordinary.strikes)
  assert.deepEqual(reported.viability, ordinary.viability)
})

test('passages clip boundary notes and pedal without changing pitches, IDs or velocities', () => {
  const excerpt = passage(score, 1.5, 3.5)
  assert.deepEqual(excerpt.notes, [
    { ...score.notes[0], start: 0, end: .5 },
    { ...score.notes[1], start: .5, end: 1 },
    { ...score.notes[2], start: 1.5, end: 2 },
  ])
  assert.deepEqual(excerpt.pedal, [{ start: 0, end: 1 }, { start: 1.5, end: 2 }])
  assert.equal(score.notes[0].start, 1)
  assert.deepEqual(passage(score, 2, 3).notes.map(n => n.id), [score.notes[1].id])
  for (const [start, end] of [[-1, 1], [1, 1], [2, 1], [0, 5], [NaN, 1], [0, Infinity]])
    assert.throws(() => passage(score, start, end), /Choose a passage/)
  assert.throws(() => passage(score, 0, .4), /contains no notes/)
})

test('alternative search preserves distinct complete paths and respects the selected hand', () => {
  const excerpt = passage(score, 1, 4)
  const plans = alternativePlans(excerpt.notes, { ...defaults, mode: 'right' })
  const signatures = plans.map(fingeringSignature)
  assert.ok(plans.length > 1)
  assert.equal(new Set(signatures).size, signatures.length)
  for (const proposal of plans) {
    assert.deepEqual(proposal.assignments.map(n => n.id), excerpt.notes.map(n => n.id))
    assert.ok(proposal.assignments.every(n => n.side === 'right' && n.finger >= 1 && n.finger <= 5))
  }
  assert.throws(() => alternativePlans(excerpt.notes, defaults, [], 0), /positive whole number/)
})

test('each candidate uses its proposed fingering and searching further retains independent results', () => {
  const excerpt = passage(score, 1, 2.4)
  for (const mode of ['both', 'right'] as const) {
    const settings = { ...defaults, mode }
    const candidates = [...explore(excerpt, settings, 14, [])]
    assert.equal(candidates[0].baseline, true)
    const ordinary = simulate(excerpt, settings)
    assert.deepEqual(candidates[0].result.solution, ordinary.solution)
    assert.deepEqual(candidates[0].result.strikes, ordinary.strikes)
    assert.ok(candidates.length > 1)
    for (const candidate of candidates) {
      assert.equal(fingeringSignature(candidate.result.solution), candidate.signature)
      assert.equal(candidate.result.quality.pairs.length, excerpt.notes.length)
    }
    const previous = candidates.map(candidate => candidate.signature)
    const further = [...explore(excerpt, settings, 28, previous)]
    assert.ok(further.length > 0)
    assert.ok(further.every(candidate => !previous.includes(candidate.signature)))
    assert.equal(new Set([...previous, ...further.map(candidate => candidate.signature)]).size,
      candidates.length + further.length)
  }
})
