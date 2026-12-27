import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { assess, compareGrades } from '../src/engine/assessment.ts'
import { printedRange, scoreBook } from '../src/engine/book.ts'
import { readMusicXML } from '../src/engine/musicxml.ts'
import { simulate, solve } from '../src/engine/simulate.ts'
import { fingerChanges, transferCost } from '../src/engine/transfer.ts'
import { defaults, type Strike } from '../src/engine/types.ts'

const file = new URL('../examples/clair-de-lune-claude-debussy.mxl', import.meta.url)
const book = scoreBook(readMusicXML(readFileSync(file), 'Clair de lune'))
const bar = book.excerpt(printedRange(book.labels, '15'))

test('bar 15 keeps R2 on the repeated B-flat through the E-flat chords', () => {
  const r = simulate(bar)
  const grade = assess(r)
  assert.ok(grade.possible, grade.reason)
  assert.equal(r.quality.matched, 38)
  assert.equal(r.quality.extra.length, 0)
  const right = r.quality.pairs.filter((n): n is Strike => n?.side === 'right')
  assert.equal(right.slice(0, 12).map(n => n.finger).join(''), '125125125125')
  const [first, second] = right.filter(n => n.pitch === 82)
  // Two real attacks. The key must reset before the repeated stroke.
  assert.ok(second.start > first.end && second.start - first.end < .08)
})

function openingChords() {
  const notes = bar.notes.filter(n => n.staff === 1).slice(0, 6)
  const start = notes[0].start
  return { name: 'Common tone', bpm: bar.bpm,
    notes: notes.map(n => ({ ...n, start: n.start - start, end: n.end - start })) }
}

test('the wider G-flat octave keeps R2 when the hand can reach all three keys', () => {
  const score = openingChords()
  for (const i of [0, 2]) score.notes[i].pitch++
  const r = simulate(score, { ...defaults, scale: 1.06 })
  assert.ok(assess(r).possible, assess(r).reason)
  assert.equal(r.quality.pairs.map(h => h?.finger).join(''), '125125')
})

test('the isolated chord change also beats a feasible, explicitly pinned switch', () => {
  const score = openingChords()
  const { notes } = score
  const auto = simulate(score)
  const pins = Object.fromEntries(notes.map((n, i) => [n.id, { side: 'right' as const, finger: [1,2,5,1,3,5][i] }]))
  const changed = solve(score, defaults, pins)
  assert.ok(assess(auto).possible && assess(changed).possible)
  assert.equal(auto.quality.pairs.map(h => h?.finger).join(''), '125125')
  assert.equal(changed.quality.pairs.map(h => h?.finger).join(''), '125135')
  assert.ok(auto.body.summary.travelMm < changed.body.summary.travelMm)
  assert.ok(compareGrades(assess(auto), assess(changed)) < 0)
})

test('a different contact estimate on one key is not a reach, and necessary changes stay free', () => {
  const key = { pitch: 82, start: 0, end: .5, velocity: 50, side: 'right' as const, finger: 2 }
  const next = { ...key, start: .5, end: 1, finger: 3 }
  assert.equal(transferCost({ ...key, target: { x: 0, y: 0, z: -80 } },
    { ...key, start: next.start, target: { x: 1, y: 0, z: -90 } }), 0)
  assert.equal(fingerChanges([key], [next], 1), 1)
  assert.equal(fingerChanges([key], [next, { ...next, pitch: 75, finger: 2 }], 1), 0)
  assert.equal(fingerChanges([key], [next, { ...next, pitch: 73, finger: 1 }], 1), 0)
  assert.equal(fingerChanges([key], [{ ...next, start: .8 }], 1), 0)
  assert.equal(fingerChanges([{ ...key, end: .08 }], [{ ...next, start: .08 }], 1), 0)
})
