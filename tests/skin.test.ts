import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { Raycaster, Vector3 } from 'three'
import { neutral, Rig } from '../src/engine/hand.ts'
import { sides } from '../src/engine/types.ts'
import { handSkin } from '../src/view/skin.ts'

describe('Godot hand', () => {
  test('covers the web between thumb and index knuckles in perspective', () => {
    for (const side of sides) {
      const skin = handSkin(side)
      const rig = new Rig(side, 1)
      rig.rotations = skin.rotations
      const pose = rig.pose(neutral({ x: 0, z: 0 }, side, 1))
      skin.update(pose)
      // A closed mesh can still pinch inward and expose the keys through
      // the palm. Sample the line joining the two MCPs from the camera side.
      const thumb = new Vector3().copy(pose.chains[0].points[1])
      const index = new Vector3().copy(pose.chains[1].points[0])
      const direction = new Vector3(0, -.84, -.54).normalize()
      for (let i = 1; i < 10; i++) {
        const origin = thumb.clone().lerp(index, i / 10).addScaledVector(direction, -100)
        const ray = new Raycaster(origin, direction)
        assert.ok(ray.intersectObject(skin.mesh).length, side + ' thumb web receded at ' + i / 10)
      }
    }
  })

  test('follows both rigs and keeps its fingertips near the pads', () => {
    for (const side of sides) {
      const skin = handSkin(side)
      const geometry = skin.mesh.geometry
      const position = geometry.getAttribute('position')
      const rig = new Rig(side, 1)
      rig.rotations = skin.rotations
      const q = neutral({ x: 100, z: 0 }, side, 1)
      const pose = rig.pose(q)
      const points = structuredClone(pose.chains)
      skin.update(pose)
      assert.deepEqual(pose.chains, points)
      assert.ok(position.array.every(Number.isFinite))
      assert.ok(geometry.getAttribute('normal').array.every(Number.isFinite))
      for (const chain of pose.chains) {
        const tip = chain.points[3]
        let nearest = Infinity
        for (let i = 0; i < position.count; i++)
          nearest = Math.min(nearest, Math.hypot(position.getX(i) - tip.x, position.getY(i) - tip.y, position.getZ(i) - tip.z))
        assert.ok(nearest < 10)
      }
      const before = Float32Array.from(position.array)
      q[12] += .35
      skin.update(rig.pose(q))
      assert.ok(position.array.some((value, i) => Math.abs(value - before[i]) > 5))
    }
  })
})
