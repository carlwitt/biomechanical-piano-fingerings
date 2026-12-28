import assert from 'node:assert/strict'
import test from 'node:test'
import { assess } from '../src/engine/assessment.ts'
import { pedalStudy } from '../src/engine/examples.ts'
import { capsuleContacts, keyFor, keys, Keyboard, surfaceHeightAt, travelAt } from '../src/engine/keyboard.ts'
import { HZ, simulate } from '../src/engine/simulate.ts'

test('every natural and sharp strikes once from pad travel, then releases', () => {
  const board = new Keyboard()
  for (let frame = 0; frame <= HZ; frame++) {
    const t = frame / HZ
    const depth = Math.max(0, Math.min(.98, (t - .1) / .04, (.5 - t) / .024))
    board.step(keys.map(k => {
      const z = k.front - 15
      return { side: 'right', finger: 2, radius: 8, point: { x: k.x, y: k.top + 8 - depth * travelAt(k, z), z } }
    }), t, 1 / HZ)
  }
  assert.deepEqual(board.strikes.map(h => h.pitch), keys.map(k => k.pitch))
  assert.ok(board.strikes.every(h => h.start < h.end && h.finger === 2))
  assert.ok(board.depths.every(v => v === 0))
})

test('a sharp bevel clears a hovering finger and still responds on the inclined face', () => {
  const key = keyFor(54)!
  const board = new Keyboard()
  const hovering = { x: key.x, y: 13, z: key.front + 5 }
  const body = { a: hovering, b: hovering, r: 6, side: 'left', finger: 2 } as const
  const pad = { point: { x: key.x, y: 10, z: key.front - 1 }, radius: 3, side: 'left', finger: 2 } as const
  board.step([pad], 0, 1 / HZ, [body])
  assert.equal(board.depths[key.pitch - 21], 0)

  const z = key.front - 3
  const sphere = { x: key.x, y: surfaceHeightAt(key, z) + 2.5, z }
  const contacts: number[] = []
  capsuleContacts(sphere, sphere, 2, (hit, _, bottom, contactZ) => {
    if (hit !== key) return
    assert.ok(contactZ < z)
    contacts.push(surfaceHeightAt(key, contactZ) - bottom)
  })
  assert.equal(contacts.length, 1)
  assert.ok(contacts[0] > 0)
})

test('the three-pedal study preserves key releases, soft attacks and independent sounding tails', () => {
  const r = simulate(pedalStudy)
  assert.ok(assess(r).possible)
  assert.equal(r.quality.matched, 8)
  assert.equal(r.quality.extra.length, 0)
  const [normal, soft, bass, e, g, ...sustained] = r.sounding
  assert.equal(normal.soft, 0)
  assert.equal(soft.soft, 1)
  assert.ok(r.strikes[2].end < 2.65)
  assert.equal(bass.end, 3.8)
  assert.ok(e.end < 3 && g.end < 3.5)
  assert.ok(sustained.every(n => n.end === 5.8))
})
