import assert from 'node:assert/strict'
import test from 'node:test'
import { mirrorStudy } from '../src/engine/examples.ts'
import { fingeringSignature } from '../src/engine/explore.ts'
import { assess, neighboringEdits, solveEdit } from '../src/engine/ergonomics.ts'
import { solve } from '../src/engine/simulate.ts'
import { ProjectionCache } from '../src/engine/trajectory.ts'
import { defaults, type PinMap } from '../src/engine/types.ts'

const fingers: PinMap = Object.fromEntries(mirrorStudy.notes.map(n => [n.id, {
  side: n.staff === 1 ? 'right' : 'left', finger: [1, 3, 5, 4, 2, 1][n.id >> 1],
}]))

test('an interactive edit preserves free fingers and physical handoffs under pedal', () => {
  const change = { 7: { ...fingers[7], finger: 3 } }
  const edited = solveEdit(mirrorStudy, defaults, change, fingers)
  assert.equal(edited.search.fingerings, 1)
  assert.ok(assess(edited).contactPassed)
  const expected = { ...fingers, ...change } as PinMap
  for (const n of edited.solution.assignments) assert.equal(n.finger, expected[n.id].finger)
  for (const side of ['left', 'right']) {
    const hits = edited.strikes.filter(n => n.side === side)
    assert.equal(hits.length, 6)
    for (let i = 1; i < hits.length; i++) assert.ok(Math.abs(hits[i].start - hits[i - 1].end) < 1 / 360)
  }
})

test('incompatible temporary fingers yield to real pins', () => {
  const score = { ...mirrorStudy, notes: mirrorStudy.notes.slice(0, 2), pedal: [] }
  const right = { side: 'right' as const, finger: 1 }
  const result = solveEdit(score, { ...defaults, lockStaffHands: false }, { 1: right }, { 0: right, 1: right })
  assert.ok(assess(result).possible)
  assert.equal(result.solution.assignments.find(n => n.id === 1)?.finger, 1)
})

test('incremental two-hand projection matches cold replay across the edited passage', () => {
  const notes = Array.from({ length: 5 }, (_, i) => mirrorStudy.notes.map(n => ({
    ...n, id: n.id + 12 * i, start: n.start + i * 2.6, end: n.end + i * 2.6,
  }))).flat()
  const score = { ...mirrorStudy, notes, pedal: [{ start: 0, end: 13 }] }
  const pins: PinMap = Object.fromEntries(notes.map(n => [n.id, fingers[n.id % 12]]))
  const projections = new ProjectionCache()
  solve(score, defaults, pins, { projections })
  const changed = { ...pins, 31: { ...pins[31], finger: 3 } }
  projections.reused = 0
  const incremental = solve(score, defaults, changed, { projections })
  assert.ok(projections.reused > 0)
  assert.ok([...projections.physical.values()].some(entry => entry.reusedChecks && entry.reusedContacts))
  const cold = solve(score, defaults, changed)
  assert.deepEqual(incremental.depths, cold.depths)
  assert.deepEqual(incremental.contacts, cold.contacts)
  assert.deepEqual(incremental.viability, cold.viability)
  assert.deepEqual(incremental.strikes, cold.strikes)
  assert.equal(incremental.legatoPenalty, cold.legatoPenalty)
  assert.deepEqual(assess(incremental), assess(cold))
  for (const [j, m] of incremental.motions.entries())
    assert.ok(m.frames!.every((v, i) => v === cold.motions[j].frames![i]))
})

test('repeated solves reuse the complete projection and invalidate it on a scale change', () => {
  const projections = new ProjectionCache()
  const settings = { ...defaults, armInertia: false }
  const original = solve(mirrorStudy, settings, fingers, { projections })
  projections.reused = 0
  const repeat = solve(mirrorStudy, settings, fingers, { projections })
  assert.ok(projections.reused >= repeat.motions[0].controls.length)
  assert.deepEqual(repeat.strikes, original.strikes)
  assert.deepEqual(repeat.motions[0].frames, original.motions[0].frames)
  const resized = { ...settings, scale: 1.06 }
  const warm = solve(mirrorStudy, resized, fingers, { projections })
  const cold = solve(mirrorStudy, resized, fingers)
  assert.deepEqual(warm.strikes, cold.strikes)
  assert.deepEqual(warm.motions[1].frames, cold.motions[1].frames)
})

test('contact warnings return immediately and only neighbors change in suggestions', () => {
  const pins: PinMap = { 7: { side: 'right', finger: 2 } }
  const stages: string[] = []
  const direct = solveEdit(mirrorStudy, defaults, pins, fingers, {
    progress: update => { if ('stage' in update) stages.push(update.stage) },
  })
  assert.ok(assess(direct).possible)
  assert.equal(assess(direct).contactPassed, false)
  assert.ok(direct.supportGap > .04)
  assert.ok(!stages.includes('alternatives'))
  for (const n of direct.solution.assignments) assert.equal(n.finger, (pins[n.id] ?? fingers[n.id]).finger)
  const suggestions = [...neighboringEdits(mirrorStudy, defaults, pins, fingers, [fingeringSignature(direct.solution)])]
  assert.ok(suggestions.length > 0 && suggestions.length <= 2)
  assert.ok(suggestions.some(r => r.supportGap < 1 / 360 && r.legatoPenalty < direct.legatoPenalty))
  for (const r of suggestions) for (const n of r.solution.assignments) {
    if (n.id === 7) assert.equal(n.finger, 2)
    if (n.side === 'left' || n.id === 1) assert.equal(n.finger, fingers[n.id].finger)
  }
})
