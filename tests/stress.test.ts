import assert from 'node:assert/strict'
import { test } from 'node:test'
import { collisions, PALM, PARTS, segmentDistance, WRIST } from '../src/engine/collisions.ts'
import { examples } from '../src/engine/examples.ts'
import { hover, neutralYaw, solveDigit, yawLimit } from '../src/engine/hand.ts'
import { scoreFromNotes } from '../src/engine/midi.ts'
import { poseAt, type HandPose } from '../src/engine/motion.ts'
import { HZ, simulate } from '../src/engine/simulate.ts'
import { largestPart, metrics, rotationScore, STRIDE, StressRecorder, valueAt } from '../src/engine/stress.ts'
import { defaults, type Side } from '../src/engine/types.ts'

function hand(side: Side, x: number, scale = 1): HandPose {
  const wrist = { x, z: 15 }
  const chains = Array.from({ length: 5 }, (_, i) =>
    solveDigit(wrist, side, i + 1, hover(wrist, side, i + 1, scale), scale))
  return { wrist, chains, scale, side }
}

const depths = new Float32Array(88)
const point = (x: number, y: number, z = 0) => ({ x, y, z })

test('capsules use finite segments, including parallel and zero-length links', () => {
  const a = point(0, 0), b = point(2, 0)
  assert.equal(segmentDistance(a, b, point(1, -2), point(1, 2)), 0)
  assert.equal(segmentDistance(a, b, point(1, 3), point(5, 3)), 3)
  assert.equal(segmentDistance(a, b, point(5, 4), point(6, 4)), 5)
  assert.equal(segmentDistance(a, b, point(1, 0, 4), point(1, 0, 4)), 4)
  assert.equal(segmentDistance(a, a, point(-1, 2), point(4, 2)), 2)
})

test('rest is clear on both hands and each bend uses its own signed joint coordinate', () => {
  for (const scale of [.85, 1, 1.15]) {
    const poses = [hand('left', -125, scale), hand('right', 125, scale)]
    const recorder = new StressRecorder(1, HZ, scale)
    for (let f = -1; f <= 1; f++) recorder.sample(f, poses, depths)
    const data = recorder.data
    for (const key of ['stretch', 'collision', 'acceleration'] as const) {
      assert.ok(data[key].every(x => x === 0), key + ' at scale ' + scale)
    }
    assert.ok(data.partner.every(id => id === -1))
    assert.equal(data.overlaps.length, 0)
    poses.forEach(({ chains }, side) => {
      chains.forEach((c, i) => {
        const id = side * PARTS + i * 3
        for (const [j, value] of [c.flex, c.bend, c.distal].entries()) {
          assert.ok(Math.abs(valueAt(data, 'angle', 0, id + j) - value) < .051)
          if (j) assert.equal(data.rotation[id + j], 0)
        }
      })
      assert.ok(data.angle[side * PARTS + 3] < 0)
      assert.equal(data.angle[side * PARTS + WRIST], 0)
    })
  }
})

test('stretch responds to straightening and rotation scores use each directional joint limit', () => {
  const pose = hand('right', 40)
  pose.chains[2] = solveDigit(pose.wrist, 'right', 3, point(32, 51, -200), 1)
  const recorder = new StressRecorder(1, HZ, 1)
  recorder.sample(0, [pose], depths)
  const id = PARTS + 6
  assert.deepEqual([...recorder.data.stretch.slice(id, id + 3)], [100, 100, 100])
  for (let f = 1; f <= 5; f++) {
    const neutral = neutralYaw(f)
    assert.equal(rotationScore(f, neutral), 0)
    for (const direction of [-1, 1]) {
      const limit = yawLimit(f, direction)
      assert.equal(rotationScore(f, limit), 100)
      assert.equal(rotationScore(f, (limit + neutral) / 2), 25)
    }
  }
})

test('a known quadratic translation measures 2 m/s² on every part, including boundary samples', () => {
  for (const rate of [100, HZ]) {
    const recorder = new StressRecorder(7, rate, 1)
    for (let f = -1; f <= 7; f++) {
      const dx = 1000 * (f / rate) ** 2
      recorder.sample(f, [hand('left', -125 + dx), hand('right', 125 - dx)], depths)
    }
    assert.ok(recorder.data.acceleration.every(a => Math.abs(a - 2) < 1e-5))
    assert.ok(Math.abs(recorder.data.travel - 2000 * (6 / rate) ** 2) < 1e-9)
  }
})

test('normal white and black key presses stay clear, penetration of a blocked key is reported', () => {
  for (const pitch of [60, 61]) {
    const score = scoreFromNotes('test', 100, [{ pitch, start: 0, end: .5, velocity: 65 }])
    const s = simulate(score, { ...defaults, mode: 'right' })
    assert.equal(s.strikes.length, 1)
    assert.ok(s.measures.collision.every(v => v === 0))
    const pose = poseAt(s.motions[0], .25)
    const distal = PARTS + 3 * s.strikes[0].finger - 1
    const blocked = new StressRecorder(1, HZ, 1)
    blocked.sample(0, [pose], depths)
    assert.equal(blocked.data.partner[distal], -pitch)
    assert.ok(valueAt(blocked.data, 'collision', 0, distal) > 5)
    for (const key of metrics) assert.ok(s.measures[key].slice(0, PARTS).every(v => v === 0))
  }
})

test('inter-hand overlap is symmetric, consecutive frames group into intervals with the true peak', () => {
  const recorder = new StressRecorder(6, HZ, 1)
  const gaps = [250, 120, 0, 120, 250, 0]
  gaps.forEach((gap, i) => recorder.sample(i, [hand('left', 0), hand('right', gap)], depths))
  const { data } = recorder
  assert.deepEqual(data.overlaps.map(o => [o.first, o.peak, o.last]), [[1, 2, 3], [5, 5, 5]])
  gaps.forEach((gap, i) => {
    const index = largestPart(data.collision, i * STRIDE, (i + 1) * STRIDE)
    const a = index % STRIDE, b = data.partner[index]
    if (gap === 250) return assert.equal(b, -1)
    assert.ok(a >= 0 && a < PARTS && b >= PARTS)
    assert.equal(valueAt(data, 'collision', i, a), valueAt(data, 'collision', i, b))
    assert.ok(valueAt(data, 'collision', i, a) > 0)
    if (gap === 0) assert.equal(valueAt(data, 'collision', i, PALM), 28)
  })
})

test('default two-hand scale has no penetration during hand changes', () => {
  const s = simulate(examples[1])
  assert.equal(s.measures.overlaps.length, 0)
  assert.ok(s.measures.collision.every(v => v === 0))
})

test('replay samples line up with the scene, and the chord example stays clear', () => {
  const s = simulate(examples[2])
  const frames = s.depths.length / 88
  for (const key of metrics) {
    assert.equal(s.measures[key].length, frames * STRIDE)
    assert.ok(s.measures[key].every(Number.isFinite))
  }
  assert.equal(s.measures.overlaps.length, 0)
  for (let frame = 0; frame < frames; frame += 13) {
    const poses = s.motions.map(m => poseAt(m, frame / HZ))
    for (const { side, chains } of poses) {
      chains.forEach((c, i) => {
        const id = (side === 'left' ? 0 : PARTS) + i * 3
        assert.ok(Math.abs(c.flex - valueAt(s.measures, 'angle', frame, id)) < .051)
      })
    }
    // Test the same pose again with coincident hands to verify that the
    // zero count does not result from skipping contacts in this fixture.
    const duplicate = { ...poses[0], side: 'right' as const }
    let hit = false
    collisions([poses[0], duplicate], depths, () => { hit = true })
    assert.ok(hit)
  }
})
