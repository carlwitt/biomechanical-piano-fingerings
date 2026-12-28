import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { assess } from '../src/engine/assessment.ts'
import { bodiesFor, fingertipBodies, segmentDistance } from '../src/engine/collisions.ts'
import { examples } from '../src/engine/examples.ts'
import { DOF } from '../src/engine/hand.ts'
import { scoreFromNotes } from '../src/engine/midi.ts'
import { HZ, poseAt, RATE } from '../src/engine/motion.ts'
import { notationFor } from '../src/engine/musicxml.ts'
import { upper } from '../src/engine/myo-upper.ts'
import { replayReference, simulate } from '../src/engine/simulate.ts'
import { defaults, sides, type FingeringMap } from '../src/engine/types.ts'
import {
  armPose,
  bodyAt,
  fitArm,
  reachTolerance,
  seat,
  torsoPose,
  upperBody,
} from '../src/engine/upper-body.ts'

test('coupled spine, girdles and both arm chains reproduce independent MuJoCo FK', () => {
  const fixtures = JSON.parse(
    readFileSync(new URL('../research/upper-reference.json', import.meta.url), 'utf8'),
  )
  assert.equal(fixtures.length, 2)
  for (const sample of fixtures) {
    const base = torsoPose(sample.spine)
    for (const side of sides) {
      const { shoulder, elbow, wrist } = armPose(base, side, sample.arm)
      for (const [i, p] of [shoulder, elbow, wrist].entries()) {
        assert.ok(p.distanceTo(new Vector3().fromArray(sample[side][i]).add(seat)) < 1e-6)
      }
    }
  }
})

test('inverse arm kinematics respects the combined limits and reports unreachable targets', () => {
  for (const side of sides) {
    const base = torsoPose([-0.06, 0, 0])
    for (const x of [0, 150, 1500]) {
      const target = new Vector3(side === 'left' ? -x : x, 52, 80)
      const { q, residual } = fitArm(base, side, target, 0.3)
      q.forEach((v, k) => {
        const [lo, hi] = upper[side].limits[k]
        assert.ok(v >= lo && v <= hi)
      })
      assert.equal(residual <= reachTolerance, x !== 1500)
    }
  }
})

test('the torso anticipates a deep cross-body reach and keeps both elbows mobile', () => {
  const motions = sides.map((side) => {
    const frames = new Float64Array((HZ * 2 + 1) * DOF)
    for (let i = 0; i <= HZ * 2; i++) {
      const t = i / HZ
      const u = Math.max(0, 1 - Math.abs(t - 1) / 0.55)
      const reach = u * u * (3 - 2 * u)
      const right = [210 - 390 * reach, 53, 86 - 65 * reach, 0]
      frames.set(side === 'right' ? right : [-310, 52, 81, 0], i * DOF)
    }
    return { side, frames, firstFrame: 0, controls: [], tracks: [], anchors: [], scale: 1 }
  })
  const body = upperBody(motions, 2)
  assert.ok(body.summary.reachable)
  assert.ok(body.spine[3 * RATE] < body.spine[0])
  for (const side of sides) {
    const q = body.arms[side]!
    for (let i = 3; i < q.length; i += 5) assert.ok(q[i] > 0.05)
  }
})

test('a repeated left index clears the crossing right forearm without losing the chord or handoff', () => {
  const beat = 60 / 184
  const note = (pitch: number, start: number, length: number) => ({
    pitch, start: beat * start, end: beat * (start + length), velocity: 75,
  })
  const score = scoreFromNotes('Crossing', 184, [
    note(62, 0, 3), note(59, 3, 1), note(68, 3, 1), note(63, 4, 2),
    ...[0, .5, 1, 1.5, 2, 2.5, 3.5, 4.5, 5, 5.5].map(t => note(65, t, .5)),
  ])
  const fingers: FingeringMap = {}
  for (const n of score.notes) fingers[n.id] = {
    side: n.pitch === 65 ? 'left' : 'right',
    finger: n.pitch === 59 ? 1 : n.pitch === 68 ? 4 : 2,
  }
  score.notation = { ...notationFor(score, fingers), fingers }
  const r = replayReference(score, defaults)
  assert.equal(r.quality.matched, score.notes.length)
  assert.equal(r.quality.extra.length, 0)
  assert.ok(r.viability.motionPassed)
  const next = r.strikes.find(n => n.pitch === 63)!
  for (const pitch of [59, 68]) {
    const held = r.strikes.find(n => n.pitch === pitch)!
    assert.ok(held.start < 3.11 * beat && held.end >= next.start - 1 / HZ)
  }
  const pair = { s: 0, t: 0, x: 0, y: 0, z: 0 }
  for (let frame = 0; frame < r.duration * HZ; frame++) {
    const t = frame / HZ, { arms } = bodyAt(r.body, t)
    for (const m of r.motions) {
      const pose = poseAt(m, t)
      const other = arms[m.side === 'left' ? 'right' : 'left']!
      for (const b of fingertipBodies(bodiesFor(pose), pose.native!)) {
        const d = segmentDistance(b.a, b.b, other.wrist, other.elbow, pair)
        assert.ok(d > b.r + Math.max(20, 18 + 14 * pair.t), `Part ${b.id} against forearm at ${t}s`)
      }
    }
  }
})

test('arm smoothing reduces backtracking without sacrificing attacks or MIDI fidelity', () => {
  const score = examples[1]
  const original = simulate(score, { ...defaults, armInertia: false })
  const improved = simulate(score, defaults, original.solution)
  assert.ok(assess(original).possible && assess(improved).possible)
  assert.ok(improved.search.smoothed)
  assert.ok(improved.quality.fidelityError <= original.quality.fidelityError)
  const { summary } = improved.body
  assert.ok(summary.reversalMm < original.body.summary.reversalMm * 0.7)
  assert.ok(summary.travelMm < original.body.summary.travelMm)
  assert.ok(summary.rmsWrist < original.body.summary.rmsWrist)
  assert.ok(summary.penalty < original.body.summary.penalty)
  assert.ok(summary.reachable)
  for (let i = 0; i < improved.body.spine.length / 3; i++) {
    const t = i / RATE,
      { arms } = bodyAt(improved.body, t)
    for (const m of improved.motions) {
      const { wrist } = poseAt(m, t)
      assert.ok(arms[m.side]!.wrist.distanceTo(new Vector3(wrist.x, wrist.y, wrist.z)) < reachTolerance)
    }
  }
})
