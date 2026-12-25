import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readMusicXML, markedXML } from '../src/engine/musicxml.ts'
import { musicalClock, musicalGrid } from '../src/engine/grid.ts'
import { defaults } from '../src/engine/types.ts'
import { passage } from '../src/engine/explore.ts'
import { importedFingers } from '../src/engine/ergonomics.ts'
import { plan, alternativePlans } from '../src/engine/planner.ts'

const score = readMusicXML(
  readFileSync(new URL('../examples/clair-de-lune-bars-29-30.musicxml', import.meta.url)),
  'score',
)
test('measure and count follow the 9/8 score and survive trimming', () => {
  const grid = musicalGrid(score, 7.7)
  assert.deepEqual(
    grid.filter((k) => k.accent).map((k) => k.time),
    [0, 1.25, 2.5, 3.75, 5, 6.25, 7.5],
  )
  assert.deepEqual(grid[6], { time: 2.5, bar: '1', count: 7, accent: true })
  const part = passage(score, 4.75, 5.75)
  assert.deepEqual(
    musicalGrid(part, 1).find((k) => k.time === 0.25),
    { time: 0.25, bar: '2', count: 4, accent: true },
  )
})
test('pickup, meter change and in-bar tempo change retain written bar numbers', () => {
  const s = {
    ...score,
    barNumbers: ['0', '12', '13'],
    barStarts: [0, 1, 5, 6.5],
    meters: [
      { quarter: 0, beats: 4, unit: 4 },
      { quarter: 5, beats: 3, unit: 8 },
    ],
    tempos: [
      { time: 0, quarter: 0, bpm: 60 },
      { time: 2, quarter: 2, bpm: 120 },
    ],
  }
  assert.deepEqual(
    musicalGrid(s, 4.5).map((k) => k.time),
    [0, 1, 2, 2.5, 3, 3.5, 3.75, 4, 4.25],
  )
  assert.equal(musicalGrid(s, 4.5)[1].bar, '12')
  const clock = musicalClock(s)
  assert.equal(clock.label(0), 'Bar 0 · 1')
  assert.equal(clock.label(2.25), 'Bar 12 · 2.5')
  assert.equal(clock.seek('12', 2.5), 2.25)
  assert.equal(clock.label(3.75), 'Bar 13 · 2')
  assert.equal(clock.seek('13', 2), 3.75)
  assert.equal(clock.seek('0', 2), undefined)
  assert.equal(clock.seek('11'), undefined)
})
test('fractional counts follow a tempo change inside a count and use printed labels', () => {
  const clock = musicalClock({
    ...score,
    barNumbers: ['15a', '16'],
    tempos: [
      { quarter: 0, time: 0, bpm: 60 },
      { quarter: 0.25, time: 0.25, bpm: 120 },
    ],
  })
  assert.equal(clock.label(0.25), 'Bar 15a · 1.5')
  assert.equal(clock.seek('15a', 1.75), 0.3125)
  assert.equal(clock.label(0.375), 'Bar 15a · 2')
  assert.equal(clock.label(2.375 - 1e-14), 'Bar 16 · 1')
})
test('the closing barline and playback tail never display a tenth count in 9/8', () => {
  const part = { ...score, notes: [{ ...score.notes[0], end: 3.75 }], barStarts: [0, 4.5], barNumbers: ['15'] }
  const clock = musicalClock(part)
  assert.equal(clock.label(3.749), 'Bar 15 · 9.99')
  assert.equal(clock.label(3.75), 'Bar 15 · end')
  assert.equal(clock.label(4), 'Bar 15 · end')
  assert.equal(clock.seek('15', 10), undefined)
  assert.equal(clock.seek('15', 'end'), 3.75)
})
test('a hand pin overrides just one staff assignment while the finger stays free', () => {
  const id = score.notes.find((n) => n.pitch === 67)!.id
  const pins = { [id]: { side: 'right' as const } }
  const part = passage(score, 5, 5.4)
  const trials = alternativePlans(part.notes, defaults, [], 28, pins, part.unisons)
  assert.ok(new Set(trials.map((t) => t.assignments.find((n) => n.id === id)?.finger)).size > 1)
  for (const trial of trials) {
    for (const n of trial.assignments) assert.equal(n.side, n.id === id || n.staff === 1 ? 'right' : 'left')
  }
  assert.throws(() => plan(part.notes, { ...defaults, mode: 'left' }, [], undefined, pins), /excluded/)
  assert.equal(score.notes[id].staff, 2)
  const saved = readMusicXML(
    markedXML(score.notation!, { [id]: { side: 'right', finger: 2 } }, false, pins),
    'roundtrip',
  )
  assert.deepEqual(saved.notation!.pins, pins)
  assert.deepEqual(importedFingers(saved, defaults), pins)
  assert.equal(saved.notation!.fingers[id].finger, 2)
  const lower = score.notes.filter((n) => n.staff === 1).slice(0, 2)
  const pair = plan(
    lower,
    defaults,
    [],
    undefined,
    Object.fromEntries(lower.map((n) => [n.id, { side: 'left' }])),
  )
  assert.deepEqual(
    pair.assignments.map((n) => n.side),
    ['left', 'left'],
  )
  assert.equal(new Set(pair.assignments.map((n) => n.finger)).size, 2)
})
