import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { compareTransfers, sample, twoTouches } from '../research/transfers.ts'
import { scoreBook } from '../src/engine/book.ts'
import { assess } from '../src/engine/ergonomics.ts'
import { readMusicXML } from '../src/engine/musicxml.ts'
import { digit, rows, asCsv } from '../src/engine/report.ts'
import { HZ, simulate } from '../src/engine/simulate.ts'
import { directionalSquared, legatoCost, legatoPenalty, transferCost, TransferLoad, TRANSFER_WINDOW } from '../src/engine/transfer.ts'
import { STRIDE } from '../src/engine/stress.ts'

test('legato favors a supported handoff over a long-finger crossing, including across other-hand attacks', () => {
  const a = { pitch: 66, start: 0, end: .2, velocity: 60, side: 'left' as const, finger: 2 }
  const b = { ...a, pitch: 69, start: .2, end: .4, finger: 4 }
  const chord = [80, 84].map(pitch => ({ ...a, pitch, start: .1, side: 'right' as const }))
  const notes = [a, ...chord, b]
  const crossing = legatoCost(a, b)
  assert.ok(crossing > legatoCost({ ...a, finger: 1 }, b))
  assert.equal(legatoCost({ ...a, side: 'right', finger: 4 }, { ...b, side: 'right', finger: 2 }), crossing)
  assert.equal(legatoCost({ ...a, end: .1 }, b), 0)
  assert.equal(legatoCost(a, { ...b, pitch: a.pitch }), 0)
  assert.ok(legatoPenalty(notes, notes) > 0)
  const supported = [{ ...a, finger: 4 }, ...chord, { ...b, finger: 3 }]
  assert.equal(legatoPenalty(notes, supported), 0)
  assert.ok(legatoPenalty(notes, [{ ...supported[0], end: .12 }, ...supported.slice(1)]) > 0)
})

test('Clair de lune bar 41 connects F-sharp to A without crossing long fingers, alone and into bar 42', () => {
  const file = new URL('../examples/clair-de-lune-claude-debussy.mxl', import.meta.url)
  const book = scoreBook(readMusicXML(readFileSync(file), 'Clair de lune'))
  const first = book.labels.indexOf('41')
  for (const last of [first, first + 1]) {
    const r = simulate(book.excerpt({ first, last }))
    assert.ok(assess(r).possible, assess(r).reason)
    const left = r.quality.pairs.flatMap((hit, i) =>
      hit?.side === 'left' && r.score.notes[i].start < book.times[first + 1] - book.times[first] ? [hit] : [])
    assert.equal(left.length, 18)
    const [sharp, a] = left.slice(3, 5)
    assert.deepEqual([sharp.pitch, a.pitch], [66, 69])
    assert.ok(sharp.finger > a.finger)
    assert.ok(a.start - sharp.end <= 1 / HZ)
    if (first === last) {
      for (const [i, n] of left.slice(1).entries()) assert.ok(n.start - left[i].end <= 1 / HZ)
    }
  }
})

test('direction follows the moving flexion axis and the load window includes both acceleration signs', () => {
  const axis = { x: 0, y: 0, z: -1 }
  assert.equal(directionalSquared(0, 0, 20, axis), 400)
  assert.equal(directionalSquared(0, 0, -20, axis), 400)
  assert.equal(directionalSquared(20, 0, 0, axis), 100)
  const load = new TransferLoad(HZ, 2)
  const size = Math.round(TRANSFER_WINDOW * HZ)
  for (let i = 0; i < size; i++) {
    assert.equal(load.sample(i, 0, directionalSquared(0, 0, 20 * (-1) ** i, axis)), 50)
    assert.equal(load.sample(i, 1, 0), 0)
  }
  for (let i = size; i < 2 * size; i++) load.sample(i, 0, 0)
  assert.equal(load.sample(2 * size, 0, 0), 0)
})

test('the reach predictor depends on displacement, direction and available time', () => {
  const from = { start: 0, target: { x: 0, y: 0, z: 0 } }
  const reach = (x: number, y: number, start = 0.182) =>
    transferCost(from, { start, target: { x, y, z: 0 }, velocity: 51 })
  assert.equal(reach(0, 0), 0)
  assert.ok(reach(60, 0) > reach(0, 60))
  assert.equal(reach(60, 0), reach(-60, 0))
  assert.ok(reach(60, 0) > reach(35, 0))
  assert.ok(reach(60, 0) > 100 * reach(60, 0, 0.5))
  assert.ok(Number.isFinite(reach(60, 0, 0.02)))
})

test('A-flat to F to D-flat compares two measured fingerings with every other digit held fixed', () => {
  const { before, after, ids } = compareTransfers()
  for (const result of [before, after]) {
    assert.equal(result.quality.matched, 58)
    assert.ok(assess(result).possible)
  }
  assert.deepEqual(
    ids.map((i) => before.quality.pairs[i]?.finger),
    [3, 2, 3],
  )
  assert.deepEqual(
    ids.map((i) => after.quality.pairs[i]?.finger),
    [1, 2, 3],
  )
  assert.deepEqual(
    before.quality.pairs.flatMap((n, i) => (n?.finger !== after.quality.pairs[i]?.finger ? [i] : [])),
    [ids[0]],
  )
  assert.ok(assess(after).comfort > assess(before).comfort)
  const frame = Math.round(2.669 * HZ)
  assert.ok(sample(before, frame, 3).hand >= 65 && sample(after, frame, 3).hand < 35)
  for (const result of [before, after]) {
    const finger = 3
    const length = Math.round(HZ * TRANSFER_WINDOW)
    let meanSquare = 0
    const peak = Math.max(
      ...Array.from({ length }, (_, i) => {
        const f = frame - i,
          point = sample(result, f, finger)
        assert.ok(Math.abs(point.total - result.measures.acceleration[f * STRIDE + 3 * finger - 1]) < 0.001)
        const inPlaneSquared = point.total ** 2 - point.across ** 2
        meanSquare += (point.across ** 2 + inPlaneSquared / 4) / length
        return point.horizontal
      }),
    )
    assert.equal(sample(result, frame, finger).transfer, Math.round((100 * meanSquare) / (400 + meanSquare)))
    assert.ok(peak > 0)
  }
})

test('the same index can repeat on a key or move across a rest at low cost', () => {
  const fast = twoTouches(0.182),
    slow = twoTouches(0.5),
    stationary = twoTouches(0.182, true)
  const load = (r: typeof fast.fixed) => rows(r)[1].transfer!.value
  assert.ok(assess(stationary.free).possible)
  assert.equal(stationary.free.strikes[0].finger, stationary.free.strikes[1].finger)
  for (const r of [fast.fixed, slow.fixed, stationary.fixed]) {
    assert.ok(assess(r).possible)
    assert.deepEqual(
      rows(r).map((row) => digit(row.hit)),
      ['L2', 'L2'],
    )
  }
  assert.ok(load(fast.fixed) > 3 * load(slow.fixed))
  assert.ok(load(fast.fixed) > 3 * load(stationary.free))
  assert.ok(load(fast.fixed) > 3 * load(fast.free))
  const [header, , second] = asCsv(slow.fixed).trim().split(/\r?\n/).map(line => line.split(','))
  assert.equal(second[header.indexOf('transfer_0_100')], String(load(slow.fixed)))
  assert.equal(second[header.indexOf('min_front_margin_mm')], rows(slow.fixed)[1].contact!.frontMarginMm.toFixed(3))
})
