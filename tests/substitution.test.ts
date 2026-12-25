import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nearPairs, PARTS, type Capsule } from '../src/engine/collisions.ts'
import { lengths, padRadius } from '../src/engine/hand.ts'
import { Keyboard, ON, keyFor, travelAt, type Pad } from '../src/engine/keyboard.ts'
import { HZ } from '../src/engine/motion.ts'
import { defaults, type Side } from '../src/engine/types.ts'

// Isolate the contact mechanism using unrelated test keys and vertical
// distal links. These are not solved hand poses. See research/silent-substitution.md.
function probe(side: Side, transfers: number[][]) {
  function pad(finger: number, pitch: number, offset: number): Pad {
    const key = keyFor(pitch)!
    const radius = padRadius(finger, defaults.scale)
    const z = key.front - offset
    return { side, finger, radius, point: { x: key.x, y: key.top + radius - 0.94 * travelAt(key, z), z } }
  }
  function distal({ point: a, radius: r, finger }: Pad): Capsule {
    return {
      a,
      b: { ...a, y: a.y + lengths(finger, defaults.scale)[2] },
      r,
      id: (side === 'left' ? 0 : PARTS) + 3 * (finger - 1) + 2,
    }
  }
  function overlaps(pads: Pad[]) {
    let n = 0
    nearPairs(pads.map(distal), 0, (_a, _b, _pair, _d, mm) => {
      if (mm > 0.01) n++
    })
    return n
  }
  const first = transfers.map(([from, , pitch]) => pad(from, pitch, 12))
  const second = transfers.map(([, to, pitch]) => pad(to, pitch, 34))
  assert.equal(overlaps([...first, ...second]), 0)
  assert.equal(overlaps([...first, ...transfers.map(([, to, pitch]) => pad(to, pitch, 12))]), transfers.length)
  const board = new Keyboard()
  for (let f = 0; f < 80; f++) {
    const pads = f < 20 ? first : f < 30 ? [...first, ...second] : f < 60 ? second : []
    board.step(pads, f / HZ, 1 / HZ)
    for (const [from, to, pitch] of transfers) {
      if (f < 60) assert.ok(board.depths[pitch - 21] >= ON)
      if (f === 10 || f === 45) assert.equal(board.owners[pitch - 21]?.finger, f === 10 ? from : to)
    }
  }
  assert.equal(board.strikes.length, transfers.length)
  for (const [from, , pitch] of transfers) {
    const hit = board.strikes.find((s) => s.pitch === pitch)!
    assert.equal(hit.finger, from)
    assert.ok(hit.end >= 60 / HZ && hit.end < 70 / HZ)
  }
}
test('Chopin Op. 28 No. 6 m. 15 · LH thumb to middle', () => probe('left', [[1, 3, 60]]))
test('Chopin Op. 28 No. 16 m. 5 · RH thumb to index on black', () => probe('right', [[1, 2, 61]]))
test('Ligeti Horn Trio II m. 194 · RH middle to index', () => probe('right', [[3, 2, 60]]))
test('Ligeti Étude 4 mm. 209–210 · two LH exchanges on each dyad', () => {
  probe('left', [
    [5, 3, 60],
    [2, 1, 65],
  ])
  probe('left', [
    [4, 3, 60],
    [2, 1, 65],
  ])
})
test('Ligeti Étude 5 m. 3 · RH ring to little', () => probe('right', [[4, 5, 60]]))
