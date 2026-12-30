import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nearPairs, PARTS, type Capsule } from '../src/engine/collisions.ts'
import { lengths, padRadius } from '../src/engine/hand.ts'
import { Keyboard, ON, keyFor, travelAt, type Pad } from '../src/engine/keyboard.ts'
import { HZ } from '../src/engine/motion.ts'
import { assess, choicesOf } from '../src/engine/assessment.ts'
import { markedXML, notationFor, readMusicXML } from '../src/engine/musicxml.ts'
import { replayReference, solve } from '../src/engine/simulate.ts'
import { readMidi, writeMidi } from '../src/engine/midi.ts'
import { defaults, type Side } from '../src/engine/types.ts'

const held = { name: 'Held key', bpm: 120, notes: [{ id: 0, start: 0, end: .625, pitch: 60, velocity: 75 }] }
const pins = { 0: { side: 'right' as const, finger: 2, substitution: 3 } }

test('a pinned and reimported 2–3 transfers pressure without releasing or restriking the key', () => {
  const settings = { ...defaults, armInertia: false }
  const result = solve(held, settings, pins)
  const xml = markedXML(notationFor(held, pins), choicesOf(result), false, pins)
  assert.match(xml, /<fingering[^>]*>2<\/fingering><fingering[^>]*substitution="yes"[^>]*>3<\/fingering>/)
  const saved = readMusicXML(xml, 'saved')
  assert.deepEqual(saved.notation?.pins, pins)
  for (const r of [result, replayReference(saved, settings)]) {
    assert.deepEqual(choicesOf(r), pins)
    assert.ok(assess(r).possible && r.viability.contactPassed)
    assert.equal(r.strikes.length, 1)
    const [hit] = r.strikes
    assert.equal(hit.finger, 2)
    assert.equal(hit.substitution, 3)
    assert.ok(hit.takeover && hit.takeover > .2 && hit.takeover < .4)
    assert.ok(Math.abs(hit.end - .625) < 1 / HZ)
    for (let f = 18; f < .575 * HZ; f++) assert.ok(r.depths[f * 88 + 39] >= ON * 127)
    assert.equal(readMidi(writeMidi(r.strikes), 'replay').notes.length, 1)
  }
})

test('sustain cannot stand in for an impossible physical substitution', () => {
  const short = { ...held, notes: [{ ...held.notes[0], end: .08 }], pedal: [{ start: 0, end: .625 }] }
  const result = solve(short, { ...defaults, armInertia: false }, pins)
  assert.equal(result.viability.changesPassed, false)
  assert.match(assess(result).reason, /failed finger substitution/)
})

test('the first finger is free to play another key while the second finger still holds the first key', () => {
  const notes = [
    { id: 0, pitch: 60, start: 0, end: 1, velocity: 72 },
    { id: 1, pitch: 59, start: .8, end: 1.15, velocity: 72 },
  ]
  const result = solve({ ...held, notes }, { ...defaults, mode: 'right', armInertia: false },
    { ...pins, 1: { side: 'right', finger: 2 } })
  assert.ok(assess(result).possible && result.viability.contactPassed)
  const [first, next] = result.strikes
  assert.ok(first.takeover && first.takeover < next.start && next.start < first.end)
  assert.equal(first.substitution, 3)
  assert.equal(next.finger, 2)
})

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
