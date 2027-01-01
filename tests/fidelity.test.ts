import test from 'node:test'
import assert from 'node:assert/strict'
import { assess, compareGrades } from '../src/engine/assessment.ts'
import { action, contactStability, edgeMargin, strikeForce } from '../src/engine/contact.ts'
import { keyFor, SHARP_FRONT } from '../src/engine/keyboard.ts'
import { compare, simulate, solve, planningSettings, HZ, type ProgressUpdate } from '../src/engine/simulate.ts'
import { plan } from '../src/engine/planner.ts'
import { scoreFromNotes } from '../src/engine/midi.ts'
import { rows, asCsv } from '../src/engine/report.ts'
import { transferCost } from '../src/engine/transfer.ts'
import { defaults, type Strike } from '../src/engine/types.ts'
import { extendedCases, scaleScore } from '../research/scale-protocol.ts'

const settings = { ...defaults, mode: 'left' as const }
const score = scaleScore({ key: 'Db', tonic: 1, side: 'left', direction: 'ascending', octaves: 1, bpm: 120 })

test('short excerpts compare opening-finger alternatives and retain explicit pins', () => {
  const excerpt = scoreFromNotes('opening', 110, [48, 55, 60, 64].map((pitch, i) => ({
    pitch, start: i * .181818, end: (i + 1) * .181818, velocity: 75,
  })))
  excerpt.notes = excerpt.notes.map(n => ({ ...n, staff: 2 }))
  const updates: ProgressUpdate[] = []
  const result = solve(excerpt, defaults, undefined, update => updates.push(update))
  const opening = updates.findIndex(u => 'detail' in u && u.detail === 'Planning a different opening finger')
  assert.ok(opening >= 0)
  assert.ok(updates.some(u => 'stage' in u && u.stage === 'alternatives' && u.iteration))
  // The opening alternative can already be in the replayed set when
  // the opening-specific search runs. Check its ranking and a forced L4.
  assert.deepEqual(result.solution.assignments.map(n => n.finger), [5, 3, 2, 1])
  const crossing = solve(excerpt, defaults, Object.fromEntries(
    [4, 3, 1, 2].map((finger, i) => [i, { side: 'left' as const, finger }]),
  ))
  assert.ok(result.legatoPenalty <= crossing.legatoPenalty)
  assert.ok(compareGrades(assess(result), assess(crossing)) < 0)
  assert.equal(result.quality.matched, 4)
  assert.equal(result.quality.extra.length, 0)
  const pinned = solve(excerpt, defaults, { 0: { side: 'left', finger: 4 } })
  assert.equal(pinned.solution.assignments.find(n => n.id === 0)?.finger, 4)
  assert.ok(compareGrades(assess(result), assess(pinned)) <= 0)
})

test('rank shared holds and per-note RMS fidelity before comfort, even with pedal', () => {
  const note = score.notes[0]
  const hit: Strike = { ...note, side: 'left', finger: 2 }
  const error = (changes: Partial<Strike>) =>
    compare([note], [{ ...hit, ...changes }], [{ start: 0.29, end: 1 }]).fidelityError
  assert.equal(error({}), 0)
  assert.equal(error({ end: note.end - 0.99 / HZ, velocity: 72 }), 0)
  assert.ok(error({ velocity: 90 }) > error({ velocity: 76 }))
  assert.ok(error({ start: note.start + 0.01, end: note.end + 0.01 }) > 0)
  assert.ok(error({ end: note.end - 0.08 }) > 0)
  const base = {
    possible: true,
    comfort: 50,
    failed: [],
    reason: '',
    handComfort: 50,
    pedalPenalty: 0,
    contactPenalty: 0,
    sharedShortfallMs: 0,
    fidelityError: 0,
    fingerChangePenalty: 0,
  }
  const comfortable = { ...base, comfort: 95 }
  assert.ok(compareGrades(base, comfortable) > 0)
  assert.ok(compareGrades(base, { ...comfortable, fidelityError: 1 }) < 0)
  assert.ok(compareGrades({ ...base, fidelityError: 1 }, { ...comfortable, sharedShortfallMs: 1 }) < 0)
  assert.ok(compareGrades({ ...base, fidelityError: 1 }, { ...comfortable, possible: false }) < 0)
})

test('budgeting a longer hold changes transfer demand before IK', () => {
  const a = { start: 0, end: 0.08, target: { x: 0, y: 0, z: 0 } }
  const b = { start: 0.25, velocity: 70, target: { x: 18, y: 0, z: 0 } }
  assert.ok(transferCost({ ...a, end: 0.2 }, b) > transferCost(a, b))
  assert.equal(transferCost({ ...a, end: 0.2 }, { ...b, target: a.target }), 0)
})

test('D-flat left hand replays distinct paths, honoring both articulation and hand-only pins', () => {
  const result = solve(score, settings, { 0: { side: 'left' } })
  const seed = simulate(score, settings, plan(score.notes, planningSettings(settings)))
  assert.ok(result.search.fingerings > 1)
  assert.ok(assess(result).possible)
  assert.equal(result.quality.fidelityError, 0)
  assert.ok(compareGrades(assess(result), assess(seed)) < 0)
  assert.equal(result.quality.pairs[0]?.side, 'left')
  assert.ok(
    result.quality.pairs.every(
      (h) => h && Math.abs(h.end - h.start - 0.2) < 1 / HZ && Math.abs(h.velocity - 70) <= 2,
    ),
  )
  const repeated = [5, 4, 4, 4, 3, 2, 1, 2]
  const pins = Object.fromEntries(repeated.map((finger, i) => [i, { side: 'left' as const, finger }]))
  const fixed = solve(score, settings, pins)
  assert.equal(fixed.search.fingerings, 1)
  assert.deepEqual(
    fixed.strikes.map((n) => n.finger),
    repeated,
  )
  assert.equal(fixed.quality.extra.length, 0)
  assert.ok(assess(fixed).possible)
  // Both paths now meet MIDI tolerance. The preferred path still wins.
  assert.equal(fixed.quality.fidelityError, 0)
  assert.ok(compareGrades(assess(result), assess(fixed)) < 0)
  const contacts = rows(result).map((row) => row.contact)
  assert.ok(contacts.every((c) => c && c.forceN > 0 && c.momentNm > 0 && c.driftMm >= 0))
  assert.equal(result.contacts.summary.minMarginMm, Math.min(...contacts.map((c) => c!.marginMm)))
  assert.ok(assess(result).contactPenalty > 0 && assess(result).contactPenalty <= 4)
  assert.match(
    asCsv(result),
    /estimated_force_N,estimated_moment_Nm,edge_margin_mm,offset_loss_fraction,contact_drift_mm/,
  )
})

test('key torque, margins, raised key edges and both halves of a notched natural', () => {
  const key = keyFor(61)!,
    white = keyFor(60)!
  assert.ok(strikeForce(key, -85, 0.022) > strikeForce(key, -85, 0.045))
  assert.ok(strikeForce(key, -120, 0.035) > strikeForce(key, -60, 0.035))
  assert.equal(edgeMargin(key, key.x, -80), key.width / 2)
  assert.equal(contactStability(key, key.x, -80).lostFraction, 0)
  const offCenter = contactStability(key, key.tailRight - 0.1, -80)
  assert.ok(offCenter.lostFraction > 0 && offCenter.lostFraction < 1)
  assert.equal(edgeMargin(white, white.tailRight - 1, -80), 1)
  assert.equal(edgeMargin(white, white.tailRight + 1, SHARP_FRONT + 1), 1)
  assert.ok(edgeMargin(white, white.x, -20) > action.offsetMm)
  assert.equal(edgeMargin(white, white.x, 1), 0)
})

test('extended benchmark varies tempo and traverses two octaves with no doubled turnaround', () => {
  const cases = extendedCases([{ key: 'Db', tonic: 1 }])
  assert.equal(cases.length, 18)
  for (const item of cases) {
    const { notes } = scaleScore(item)
    const turning = item.direction === 'turnaround'
    assert.equal(notes.length, turning ? 29 : 15)
    assert.equal(Math.abs(notes[14].pitch - notes[0].pitch), 24)
    if (turning)
      assert.deepEqual(
        notes.map((n) => n.pitch),
        notes.toReversed().map((n) => n.pitch),
      )
    for (const [i, n] of notes.entries()) {
      if (i) assert.notEqual(n.pitch, notes[i - 1].pitch)
      assert.ok(Math.abs((n.end - n.start) * item.bpm - 24) < 1e-9)
    }
  }
})
