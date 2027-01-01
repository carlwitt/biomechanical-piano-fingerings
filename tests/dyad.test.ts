import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assess } from '../src/engine/assessment.ts'
import { keyBodiesOf } from '../src/engine/collisions.ts'
import { simulateImported } from '../src/engine/ergonomics.ts'
import { contactLoads } from '../src/engine/contact.ts'
import { Keyboard, keyFor, travelAt } from '../src/engine/keyboard.ts'
import { HZ, padsOf, poseAt } from '../src/engine/motion.ts'
import { notationFor } from '../src/engine/musicxml.ts'
import { defaults, type FingeringMap, type Score } from '../src/engine/types.ts'

test('Schumann bar 1 keeps the reference fingers through the wide dyad and thumb reach', () => {
  // Use thirty-second-note units at the local tempo.
  const events = [
    [55, 0, 4, 2, 3], [59, 0, 8 / 3, 2, 2], [71, 0, 8, 1, 5],
    [62, 8 / 3, 16 / 3, 2, 1], [67, 16 / 3, 8, 1, 1],
    [49, 8, 12, 2, 5], [58, 8, 32 / 3, 2, 2], [79, 8, 16, 1, 5],
    [64, 32 / 3, 40 / 3, 2, 1], [67, 40 / 3, 16, 1, 1],
  ]
  const unit = .9375 / 8
  const score: Score = {
    name: 'Schumann · Kinderszenen no. 1 · Bar 1', bpm: 64,
    notes: events.map(([pitch, start, end, staff], id) => ({
      id, pitch, start: start * unit, end: end * unit, velocity: 75,
      staff: staff === 1 ? 1 : 2,
    })),
  }
  const fingers: FingeringMap = Object.fromEntries(events.map(([, , , staff, finger], id) =>
    [id, { side: staff === 1 ? 'right' : 'left', finger }]))
  score.notation = { ...notationFor(score, fingers), fingers }

  const { result } = simulateImported(score, defaults, {})
  assert.ok(result.search.reference)
  assert.ok(assess(result).possible, assess(result).reason)
  assert.equal(result.quality.matched, score.notes.length)
  assert.equal(result.quality.extra.length, 0)
  assert.equal(result.viability.contact.unintended, 0)
  for (const [i, strike] of result.quality.pairs.entries()) {
    assert.ok(strike)
    assert.equal(strike.finger, fingers[i].finger)
    assert.equal(strike.side, fingers[i].side)
  }

  const index = result.quality.pairs[6]!, thumb = result.quality.pairs[8]!
  assert.ok(thumb.start - index.end <= 1 / HZ)
  // Check measured pads, not just the intended placement before refinement.
  const left = result.motions.find(m => m.side === 'left')!
  for (let f = Math.ceil(index.start * HZ); f <= Math.floor(result.quality.pairs[5]!.end * HZ); f++) {
    const { chains } = poseAt(left, f / HZ)
    assert.ok(-chains[4].points[3].z < 82, 'little finger too deep')
    assert.ok(-chains[1].points[3].z < 112, 'index too deep')
  }
  const keyboard = new Keyboard()
  let sharedSupport = false
  for (let frame = Math.floor((thumb.start - .03) * HZ); frame <= Math.ceil(thumb.start * HZ); frame++) {
    const time = frame / HZ
    const poses = result.motions.map(m => poseAt(m, time))
    keyboard.step(poses.flatMap(padsOf), time, 1 / HZ, poses.flatMap(keyBodiesOf))
    const a = index.pitch - 21, b = thumb.pitch - 21
    sharedSupport ||= keyboard.requests[a] > 0 && keyboard.requests[b] > 0 &&
      keyboard.owners[a]?.region === 'pad' && keyboard.owners[b]?.region === 'thumb edge'
  }
  assert.ok(sharedSupport)
})

test('rear contact costs comfort on attack and when sliding during a hold', () => {
  function penalty(...depths: number[]) {
    const board = new Keyboard(), key = keyFor(58)!
    for (const [i, depth] of depths.entries()) {
      const point = { x: key.x, y: key.top + 8 - .95 * travelAt(key, -depth), z: -depth }
      board.step([{ side: 'left', finger: 2, point, radius: 8 }], i / HZ, 1 / HZ)
    }
    assert.equal(board.strikes.length, 1)
    return contactLoads(board, []).summary.rearPenalty
  }
  assert.equal(penalty(95), 0)
  assert.ok(penalty(135) > 0)
  assert.ok(penalty(95, 145) > penalty(135))
  assert.equal(penalty(145), penalty(95, 145, 145))
})
