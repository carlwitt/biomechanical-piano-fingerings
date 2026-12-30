import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { readMano } from '../src/engine/mano.ts'
import { mirrorStudy } from '../src/engine/examples.ts'
import { lengths, neutral, Rig } from '../src/engine/hand.ts'
import { Keyboard } from '../src/engine/keyboard.ts'
import { keyBodiesOf } from '../src/engine/collisions.ts'
import { padsOf, poseAt, HZ } from '../src/engine/motion.ts'
import { simulate } from '../src/engine/simulate.ts'
import { defaults, distance, sides } from '../src/engine/types.ts'
import { manoSkin } from '../src/view/mano.ts'

test('rejects raw or incomplete MANO data', () => {
  assert.throws(() => readMano(new ArrayBuffer(16)), /hands.mano/)
})

test('custom links keep their scaled lengths on both hands without changing the source rig', () => {
  const profile = Array.from({ length: 5 }, (_, i) => lengths(i + 1, 1).map((n, k) => n * (.8 + .1 * k)))
  for (const side of sides) {
    const scale = 1.15
    const q = neutral({ x: 100, z: 0 }, side, scale)
    for (const links of [profile, undefined]) {
      const rig = new Rig(side, scale, links).evaluate(q, true)
      rig.points.forEach((p, i) => {
        const expected = links?.[i] ?? lengths(i + 1, 1)
        expected.forEach((len, j) => assert.ok(Math.abs(distance(p[j], p[j + 1]) - scale * len) < 1e-7))
      })
    }
  }
})

const path = 'output/hands.mano'
test('local MANO hands animate and transfer weight through the pedaled exercise', {
  skip: !existsSync(path) && 'Run scripts/prepare_mano.py with the local MANO v1.2 distribution',
}, () => {
  const model = readMano(Uint8Array.from(readFileSync(path)).buffer)
  const r = simulate(mirrorStudy, { ...defaults, manoLengths: model.lengths })
  assert.ok(r.viability.passed && r.viability.contactPassed)
  assert.equal(r.quality.matched, mirrorStudy.notes.length)
  for (const m of r.motions) {
    const hits = r.strikes.filter(n => n.side === m.side)
    assert.equal(hits.length, 6)
    // Free key return can outlast the pad contact. Check actual pressure
    // through each transfer, independent of the sensor and ringing tail.
    const board = new Keyboard()
    for (let frame = 0; frame / HZ < hits.at(-1)!.start; frame++) {
      const t = frame / HZ, pose = poseAt(m, t)
      board.step(padsOf(pose), t, 1 / HZ, keyBodiesOf(pose))
      if (t < hits[0].start) continue
      assert.ok(hits.some(n => {
        const k = n.pitch - 21
        return board.requests[k] > 0 && board.requests[k] >= board.depths[k] && board.owners[k]?.finger === n.finger
      }), m.side + ' lost support at ' + t)
    }
    const hand = manoSkin(model[m.side], m.side)
    const positions = hand.mesh.geometry.getAttribute('position')
    let previous: Float32Array | undefined
    for (const [i, hit] of hits.entries()) {
      // The audio rings through this entire phrase. Check key releases.
      if (i) assert.ok(Math.abs(hit.start - hits[i - 1].end) <= 1 / HZ)
      const pose = poseAt(m, hit.start + .06, hand.rotations)
      hand.update(pose)
      assert.ok(positions.array.every(Number.isFinite))
      if (previous) assert.ok(positions.array.some((v, k) => Math.abs(v - previous![k]) > 5))
      previous = Float32Array.from(positions.array)
      const chain = pose.chains[hit.finger - 1].points
      assert.ok(Math.abs(distance(chain[0], chain[1]) - model.lengths[hit.finger - 1][0]) < 1e-6)
      const tip = chain[3]
      let nearest = Infinity
      for (let v = 0; v < positions.count; v++)
        nearest = Math.min(nearest, Math.hypot(positions.getX(v) - tip.x, positions.getY(v) - tip.y, positions.getZ(v) - tip.z))
      assert.ok(nearest < 10)
    }
  }
})
