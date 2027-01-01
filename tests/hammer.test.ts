import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Keyboard, keyFor, travelAt } from '../src/engine/keyboard.ts'

function rig() {
  const board = new Keyboard(), key = keyFor(60)!, z = -20
  let frame = 0, depth = 0
  function move(to: number, ms: number) {
    const from = depth
    for (let i = 1; i <= ms; i++) {
      depth = from + (to - from) * i / ms
      const point = { x: key.x, y: 8 - depth * travelAt(key, z), z }
      board.step([{ point, radius: 8, side: 'right', finger: 2 }], ++frame / 1000, .001)
    }
  }
  return { board, move }
}

test('silent escapement consumes the action until the key returns', () => {
  const { board, move } = rig()
  move(1, 1000)
  assert.equal(board.depths[39], 1)
  move(.5, 15)
  move(1, 10)
  assert.equal(board.strikes.length, 0)
  move(.35, 25)
  move(1, 20)
  assert.equal(board.strikes.length, 1)
})

test('partial repeats require both hammer recovery and key reset', () => {
  const { board, move } = rig()
  move(.75, 12)
  move(.35, 9)
  move(.8, 4)
  assert.equal(board.strikes.length, 1)
  move(.45, 20)
  move(.9, 10)
  assert.equal(board.strikes.length, 1)
  move(.35, 15)
  move(.9, 12)
  assert.equal(board.strikes.length, 2)
  assert.equal(board.strikes[0].end, board.strikes[1].start)
})

test('equal time to let-off, different impact velocities and flight times', () => {
  const play = (first: number) => {
    const { board, move } = rig()
    move(.4, first)
    move(.68, 40 - first)
    move(1, 20)
    return board.strikes[0]
  }
  const fast = play(32), slow = play(24)
  assert.ok(fast.start > .04 && fast.start < slow.start)
  assert.ok(fast.velocity > slow.velocity)
})

test('a prepared key can accelerate, and a fast approach can brake to silence', () => {
  const prepared = rig(), braked = rig()
  prepared.move(.55, 30)
  prepared.move(.55, 500)
  prepared.move(.75, 10)
  assert.equal(prepared.board.strikes.length, 1)
  braked.move(.67, 25)
  braked.move(.69, 20)
  braked.move(1, 10)
  assert.equal(braked.board.strikes.length, 0)
})

test('hold drift starts at impact and keeps the original launch coordinates', () => {
  const b = new Keyboard(), k = keyFor(60)!
  for (const [i, z] of [-20, -19, -17].entries()) {
    const point = { x: k.x, y: 8 - .69 * travelAt(k, z), z }
    b.step([{ point, radius: 8, side: 'right', finger: 2 }], .01 + i / 360, 1 / 360)
  }
  const contact = b.contacts.get(b.strikes[0])!
  assert.equal(contact.z, -20)
  assert.equal(contact.driftMm, 2)
})

test('pressed-touch flight matches the experimental Steinway fit within 0.01 ms', async () => {
  const { escapeHammer } = await import('../src/engine/hammer.ts')
  for (const [speed, ms] of [[.5, 4.31], [1, 1.63], [2, .616], [4, .233]]) {
    const hit = escapeHammer(0, speed / .05)
    assert.ok(hit.start && Math.abs(1000 * hit.start - ms) < .01)
  }
  assert.equal(escapeHammer(0, .1 / .05).start, undefined)
})
