import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Matrix3, Matrix4, Quaternion, Vector3 } from 'three'
import { assess, choicesOf, simulateFingering } from '../src/engine/ergonomics.ts'
import { DOF, limits, Rig } from '../src/engine/hand.ts'
import { anatomy } from '../src/engine/myohand.ts'
import { examples } from '../src/engine/examples.ts'
import { HZ, simulate } from '../src/engine/simulate.ts'
import { poseAt } from '../src/engine/motion.ts'
import { STRIDE, valueAt } from '../src/engine/stress.ts'
import { readMidi } from '../src/engine/midi.ts'
import { validate } from '../src/engine/validation.ts'
import { nativePairs } from '../src/engine/collisions.ts'

test('MyoHand axes, offsets and radians reproduce independent MuJoCo FK fixtures', () => {
  const fixtures = JSON.parse(readFileSync(new URL('../research/fk-reference.json', import.meta.url), 'utf8'))
  assert.equal(fixtures.length, 12)
  assert.equal(limits.length, 23)
  for (const { q, points } of fixtures) {
    for (const side of ['left', 'right'] as const) {
      const rig = new Rig(side, 1).evaluate(Float64Array.from([0, 0, 0, ...q, 0]))
      rig.points.forEach((finger, i) =>
        finger.forEach(({ x, y, z }, j) => {
          const [u, v, w] = points[i][j]
          assert.ok(Math.hypot((side === 'left' ? -x : x) - u, y - v, z - w) < 1e-8)
        }),
      )
    }
  }
})

test('knuckles have no independent twist and PIP/DIP and thumb MCP/IP are pure hinges', () => {
  const fixtures = JSON.parse(readFileSync(new URL('../research/fk-reference.json', import.meta.url), 'utf8'))
  for (const side of ['left', 'right'] as const) {
    const rig = new Rig(side, 1)
    rig.rotations = new Float64Array(15 * 9)
    for (const { q } of fixtures) {
      rig.evaluate(Float64Array.of(0, 0, 0, ...q, 0))
      const turn = (k: number) => new Quaternion().setFromAxisAngle(new Vector3().fromArray(anatomy.axes[k]), q[k])
      for (let finger = 0; finger < 5; finger++) {
        const k = 3 + finger * 4
        const expected = [turn(k).multiply(turn(k + 1)), turn(k + 2), turn(k + 3)]
        // Remove the parent frame (including the left-hand reflection) before measuring rotation.
        let parent = new Matrix3().fromArray(rig.palm).transpose()
        for (const [j, allowed] of expected.entries()) {
          const child = new Matrix3().fromArray(rig.rotations, (3 * finger + j) * 9).transpose()
          const local = parent.transpose().multiply(child)
          const actual = new Quaternion().setFromRotationMatrix(new Matrix4().setFromMatrix3(local))
          assert.ok(actual.angleTo(allowed) < 1e-6, `${side} finger ${finger + 1}, joint ${j + 1} rotated off axis`)
          parent = child
        }
      }
    }
  }
})

test('every replay coordinate stays in the anatomical interval', () => {
  const s = simulate(examples[0])
  for (const motion of s.motions) {
    const frames = motion.frames!
    for (let i = 0; i < frames.length; i += DOF) {
      limits.forEach(([lo, hi], k) =>
        assert.ok(frames[i + k + 3] >= lo - 1e-10 && frames[i + k + 3] <= hi + 1e-10),
      )
    }
    const p = poseAt(motion, 0.65),
      prev = poseAt(motion, 0.65 - 1 / HZ),
      next = poseAt(motion, 0.65 + 1 / HZ)
    const coords = [prev, p, next].map((p) => p.chains[1].points[3])
    const a =
      (Math.hypot(...(['x', 'y', 'z'] as const).map((k) => coords[0][k] + coords[2][k] - 2 * coords[1][k])) *
        HZ ** 2) /
      1000
    const part = motion.side === 'left' ? 5 : 22
    assert.ok(Math.abs(valueAt(s.measures, 'acceleration', 0.65 * HZ, part) - a) < 1e-5)
  }
})

test('Clair de lune clears both reported passages and passes the full replay checks', () => {
  const score = readMidi(
    readFileSync(new URL('../examples/clair-de-lune-claude-debussy.mid', import.meta.url)),
    'Clair de lune',
  )
  const s = simulate(score)
  assert.equal(score.notes.length, 1492)
  assert.ok(assess(s).possible, assess(s).reason + ' · ' + JSON.stringify(s.body.summary))
  assert.ok(s.body.summary.reachable)
  assert.equal(simulateFingering(score, s.settings, choicesOf(s), s), s, 'unchanged pins retain the same releases')
  assert.equal(s.quality.matched, score.notes.length)
  assert.deepEqual(s.quality.extra, [])
  assert.equal(s.viability.invalidCoordinates, 0)
  assert.equal(s.viability.collisionFrames, 0)
  assert.equal(s.viability.accelerationFrames, 0)
  assert.equal(s.viability.angularViolations, 0)
  assert.ok(s.viability.passed)
  assert.ok(s.viability.peaks.wrist.value <= 25)
  assert.ok(s.viability.peaks.palm.value <= 30)
  assert.ok(s.viability.peaks.digit.value <= 80)
  for (const time of [16.55, 56.75]) {
    const center = Math.round(time * HZ)
    for (let frame = center - HZ / 4; frame <= center + HZ / 4; frame++) {
      for (let part = 0; part < STRIDE; part++) {
        assert.equal(valueAt(s.measures, 'collision', frame, part), 0)
        assert.equal(s.measures.partner[frame * STRIDE + part], -1)
      }
    }
  }
  // An early release still counts as a hold discrepancy when the pedal
  // sustains the note. Do not mask timing differences with input events.
  assert.ok(s.quality.duration! > s.quality.sounding!)
})

test('the native collision path detects an intersecting MuJoCo pose', () => {
  const fixtures = JSON.parse(readFileSync(new URL('../research/fk-reference.json', import.meta.url), 'utf8'))
  const rig = new Rig('right', 1)
  // Maximum depth in mm from mj_fwdPosition with the inter-digit masks
  // used in research/verify.py. The first fixture penetrates by less than 10 mm.
  const reference = [7.976509489, 14.396744920, 12.792639986]
  for (const [i, expected] of reference.entries()) {
    const pose = rig.pose(Float64Array.from([0, 0, 0, ...fixtures[i].q, 0]))
    let peak = 0
    nativePairs(pose.native, (_a, _b, _pair, _d, mm) => {
      peak = Math.max(peak, mm)
    })
    assert.ok(Math.abs(peak - expected) < 1e-6)
  }
})

test('replay checks reject penetration and acceleration independently of a perfect note match', () => {
  const s = simulate(examples[1])
  assert.ok(s.viability.passed)
  s.measures.acceleration[16] = 26
  const fast = validate(s.measures, s.motions, true)
  assert.equal(fast.passed, false)
  assert.equal(fast.accelerationFrames, 1)
  assert.equal(fast.peaks.wrist.value, 26)
  s.measures.acceleration[16] = 0
  s.measures.collision[3] = 75
  const blocked = validate(s.measures, s.motions, true)
  assert.equal(blocked.passed, false)
  assert.equal(blocked.maxCollision, 0.75)
  assert.equal(blocked.collisionFrames, 1)
  s.measures.collision[3] = 0
  const missed = validate(s.measures, s.motions, false)
  assert.equal(missed.motionPassed, true)
  assert.equal(missed.passed, false)
  const m = s.motions[0]
  m.frames![(30 - m.firstFrame!) * DOF + 5] += 0.05
  assert.ok(validate(s.measures, s.motions, true).angularViolations > 0)
})
