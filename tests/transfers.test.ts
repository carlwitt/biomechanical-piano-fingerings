import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compareTransfers, sample, twoTouches } from '../research/transfers.ts'
import { assess } from '../src/engine/ergonomics.ts'
import { digit, rows, asCsv } from '../src/engine/report.ts'
import { HZ } from '../src/engine/simulate.ts'
import { directionalSquared, transferCost, TransferLoad, TRANSFER_WINDOW } from '../src/engine/transfer.ts'
import { STRIDE } from '../src/engine/stress.ts'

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
  assert.equal(asCsv(slow.fixed).trim().split('\n')[2].split(',').at(-1), String(load(slow.fixed)))
})
