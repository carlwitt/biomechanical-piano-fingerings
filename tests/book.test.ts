import { test } from 'node:test'
import assert from 'node:assert/strict'
import { printedRange, scoreBook } from '../src/engine/book.ts'
import { notationFor, readMusicXML, markedXML } from '../src/engine/musicxml.ts'
import { scoreFromNotes } from '../src/engine/midi.ts'
import { musicalGrid } from '../src/engine/grid.ts'
import type { Score } from '../src/engine/types.ts'

function piece(): Score {
  return {
    ...scoreFromNotes('Fixture', 120, [
      { pitch: 60, start: 0, end: 0.25, velocity: 75 },
      { pitch: 65, start: 1.75, end: 3, velocity: 78 },
      { pitch: 70, start: 2 - 1e-14, end: 2.5, velocity: 60 },
      { pitch: 50, start: 5, end: 5.5, velocity: 90 },
    ]),
    tempos: [
      { time: 0, quarter: 0, bpm: 120 },
      { time: 2, quarter: 4, bpm: 60 },
    ],
    meters: [
      { quarter: 0, beats: 4, unit: 4 },
      { quarter: 4, beats: 3, unit: 4 },
    ],
    keys: [{ quarter: 0, fifths: -2, minor: false }],
    pedal: [{ start: 1.9, end: 4.5 }],
  }
}
test('bar ranges honor variable MIDI meter, tempo, pedal, original IDs and exact boundary attacks', () => {
  const score = piece(),
    book = scoreBook(score)
  assert.deepEqual(book.times, [0, 2, 5, 8])
  const first = book.excerpt({ first: 0, last: 0 })
  assert.deepEqual(
    first.notes.map((n) => n.id),
    [0, 1],
  )
  assert.equal(first.notes[1].end, 2)
  assert.deepEqual(first.pedal, [{ start: 1.9, end: 2 }])
  assert.equal(first.pedalCut?.end, true)
  const next = book.excerpt({ first: 1, last: 1 })
  assert.deepEqual(
    next.notes.map((n) => [n.id, n.start, n.end]),
    [
      [1, 0, 1],
      [2, 0, 0.5],
    ],
  )
  assert.deepEqual(next.pedal, [{ start: 0, end: 2.5 }])
  assert.equal(next.pedalCut?.start, true)
  assert.deepEqual(next.meter, [3, 4])
  assert.equal(next.bpm, 60)
  assert.equal(next.keys?.[0].fifths, -2)
  assert.equal(musicalGrid(next, 1)[0].bar, '2')
  assert.deepEqual(notationFor(next, {}).barQuarters, [0, 3])
  assert.equal(book.excerpt({ first: 0, last: 2 }), score)
  assert.throws(() => book.excerpt({ first: 1, last: 0 }))
})
test('selected XML inherits the piano staves, time, key, tempo and incoming pedal while preserving ties inside the selection', () => {
  const xml = notationFor(piece(), {}).xml.replace(
    'number="2"><attributes><time>',
    'number="30"><attributes><time>',
  )
  const score = readMusicXML(xml, 'written')
  const book = scoreBook(score)
  const part = book.excerpt({ first: 1, last: 1 })
  const clipped = readMusicXML(part.notation!.xml, 'clipped')
  assert.deepEqual(clipped.barNumbers, ['30'])
  assert.deepEqual(clipped.meter, [3, 4])
  assert.equal(clipped.bpm, 60)
  assert.deepEqual(clipped.pedal, part.pedal)
  assert.match(part.notation!.xml, /<fifths>-2/)
  assert.match(part.notation!.xml, /<staves>2/)
  assert.ok(!part.notation!.xml.includes('<tie type="stop"'))
  assert.ok(book.page({ first: 0, last: 1 }).xml.includes('<tie type="start"'))
  assert.deepEqual(
    clipped.notes.map((n) => n.pitch),
    part.notes.map((n) => n.pitch),
  )
  assert.equal(score.notation!.xml, book.source.xml)
})
test('full score export retains separate passage edits, hand pins and untouched notes', () => {
  const original = readMusicXML(
    markedXML(notationFor(piece(), {}), { 0: { side: 'right', finger: 3 } }),
    'file',
  )
  const book = scoreBook(original)
  const first = book.excerpt({ first: 0, last: 0 }),
    last = book.excerpt({ first: 2, last: 2 })
  assert.deepEqual(book.constraints(last), {})
  const played = { 0: { side: 'right' as const, finger: 4 } }
  book.remember(first, played, played, played)
  book.remember(
    last,
    { 3: { side: 'left', finger: 2 } },
    { 3: { side: 'left' } },
    { 3: { side: 'left', finger: 2 } },
  )
  const xml = readMusicXML(book.exportXML(), 'combined')
  assert.deepEqual(xml.notation!.pins, { ...played, 3: { side: 'left' } })
  assert.equal(xml.notation!.fingers[3].finger, 2)
  assert.equal(xml.notation!.fingers[2], undefined)
  assert.equal(xml.notes.length, 4)
  assert.equal(original.notation!.fingers[0].finger, 3)
  const reopened = readMusicXML(scoreBook(xml).exportXML(), 'round trip')
  assert.equal(reopened.notation!.fingers[3].finger, 2)
  assert.deepEqual(reopened.notation!.pins[3], { side: 'left' })
})
test('pedal edits in a passage retain the incoming press and update the full score', () => {
  const book = scoreBook(piece())
  const range = { first: 1, last: 1 }
  const part = book.excerpt(range)
  const pedal = [{ start: 0, end: 1 }, { start: 1.04, end: 2.5 }]
  book.remember({ ...part, pedal, pedalEdited: true }, {}, {}, {}, range)
  assert.deepEqual(book.excerpt(range).pedal, pedal)
  assert.deepEqual(readMusicXML(book.exportXML(), 'full').pedal, [
    { start: 1.9, end: 3 }, { start: 3.04, end: 4.5 },
  ])
  book.remember(part, {}, {}, {}, range)
  assert.deepEqual(book.score.pedal, piece().pedal)
})

test('a passage can be extracted from a source longer than a full simulation', () => {
  const s = piece()
  s.notes.at(-1)!.start = 660
  s.notes.at(-1)!.end = 661
  const book = scoreBook(s)
  assert.ok(book.end > 600)
  const i = book.labels.length - 1
  const ending = book.excerpt({ first: i, last: i })
  assert.equal(ending.notes.length, 1)
  assert.ok(ending.notes[0].end <= 3)
})

test('passage settings use inclusive printed bar labels and reject invalid ranges', () => {
  const labels = ['0', '12', '13', '15a', '16']
  assert.deepEqual(printedRange(labels, '0'), { first: 0, last: 0 })
  assert.deepEqual(printedRange(labels, '12-13'), { first: 1, last: 2 })
  assert.deepEqual(printedRange(labels, '15a–16'), { first: 3, last: 4 })
  for (const invalid of ['', '1-2', '16-12', '12-', '12-13-16', '13-14'])
    assert.throws(() => printedRange(labels, invalid), /Invalid bar range/)
})
