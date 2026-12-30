import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import midiFile from 'midi-file'
import { assess } from '../src/engine/assessment.ts'
import { scoreBook } from '../src/engine/book.ts'
import { passage } from '../src/engine/explore.ts'
import { readMidi, writeMidi } from '../src/engine/midi.ts'
import { markedXML, notationFor, readMusicXML } from '../src/engine/musicxml.ts'
import { pedalAt, pedalTiming, pedalToggle } from '../src/engine/pedal.ts'
import { asCsv, pedalCsv } from '../src/engine/report.ts'
import { ringingEnd, simulate } from '../src/engine/simulate.ts'
import type { PedalSpan } from '../src/engine/types.ts'

const xml = readFileSync(new URL('../examples/study.musicxml', import.meta.url), 'utf8')
const score = readMusicXML(xml, 'study')
const timing = (pedal: PedalSpan[]) => pedalTiming({ ...score, pedal })

test('the press cancels the entire region; interior notes set, move and clear its release', () => {
  const [first, middle, last] = score.notes.slice(2, 5)
  const on = pedalToggle(score, first)
  assert.equal(on.label, 'Pedal on')
  assert.equal(on.selected, false)
  const held = { ...score, pedal: on.pedal }
  const cancel = pedalToggle(held, first)
  assert.equal(cancel.label, 'Pedal on')
  assert.equal(cancel.selected, true)
  assert.deepEqual(cancel.pedal, [])
  const stop = pedalToggle(held, last)
  assert.equal(stop.label, 'Pedal off')
  assert.equal(stop.selected, false)
  const shorter = pedalToggle({ ...score, pedal: stop.pedal }, middle)
  assert.equal(shorter.pedal?.[0].end, middle.end)
  assert.deepEqual(pedalToggle({ ...score, pedal: shorter.pedal }, middle).pedal, on.pedal)
  assert.deepEqual(pedalToggle({ ...score, pedal: shorter.pedal }, first).pedal, [])
})

test('sustain catches a short measured strike and stops after the selected note without losing later presses', () => {
  const later = { start: 3, end: 4 }
  const original = { ...score, pedal: [later] }
  const note = score.notes[2]
  const hit = { ...note, start: .012, end: .032 }
  const on = pedalToggle(original, note, hit)
  assert.ok(on.pedal && on.pedal[0].start > hit.start && on.pedal[0].start < hit.end)
  assert.equal(on.pedal[0].end, later.start)
  const stop = score.notes[4]
  const off = pedalToggle({ ...original, pedal: on.pedal }, stop)
  assert.deepEqual(off.pedal, [{ ...on.pedal[0], end: stop.end }, later])
  assert.deepEqual(pedalToggle({ ...original, pedal: off.pedal }, note, { ...hit, start: .055, end: .2 }).pedal, [later])
  assert.equal(ringingEnd(hit, off.pedal), stop.end)
  assert.equal(pedalAt(off.pedal!, stop.start), 0)
  assert.equal(pedalAt(off.pedal!, stop.end), -1)
  assert.deepEqual(pedalToggle({ ...original, pedal: off.pedal }, stop).pedal, on.pedal)
  assert.deepEqual(original.pedal, [later])
})

test('edited sustain replaces imported directions while keeping other pedals, notation and tempo', () => {
  const source = xml.replace('<note>', `<direction><direction-type><pedal type="sostenuto"/></direction-type></direction>
    <sound damper-pedal="yes" soft-pedal="yes"/><sound damper-pedal="no"><offset>2</offset></sound>
    <direction><direction-type><pedal type="stop"/></direction-type><offset>4</offset></direction><note>`)
  const original = readMusicXML(source, 'original')
  const pedal = [{ start: .04, end: 1.875 }, { start: 2.54, end: 3.75 }]
  const saved = notationFor({ ...original, pedal, pedalEdited: true }, {}).xml
  const updated = readMusicXML(saved, 'updated')
  assert.deepEqual(updated.pedal, pedal)
  assert.deepEqual(updated.sostenuto, original.sostenuto)
  assert.deepEqual(updated.soft, original.soft)
  assert.deepEqual(updated.notes, original.notes)
  assert.deepEqual(updated.notation?.fingers, original.notation?.fingers)
  assert.match(saved, /Five fingers in C/)
})

test('overlapping pedal controllers stay independent on both MIDI channels and through MusicXML', () => {
  const commands = {
    soft: [{ start: .25, end: 1.5 }],
    sostenuto: [{ start: .5, end: 2.25 }],
    pedal: [{ start: 1, end: 3.5 }],
  }
  const bytes = writeMidi(score.notes, commands)
  const events = midiFile.parseMidi(bytes).tracks.flat()
  for (const channel of [0, 1]) {
    const cc = events.flatMap(e => e.type === 'controller' && e.channel === channel ? [[e.controllerType, e.value]] : [])
    assert.deepEqual(cc, [[67, 127], [66, 127], [64, 127], [67, 0], [66, 0], [64, 0]])
  }
  const midi = readMidi(bytes, 'controllers')
  const printed = markedXML(notationFor(midi, {}), {})
  assert.match(printed, /soft-pedal="yes"/)
  assert.match(printed, /sostenuto-pedal="yes"/)
  for (const other of [midi, readMusicXML(printed, 'playback')]) {
    assert.deepEqual(other.soft, commands.soft)
    assert.deepEqual(other.sostenuto, commands.sostenuto)
    assert.deepEqual(other.pedal, commands.pedal)
  }
})

test('numbered sostenuto and sustain directions keep separate stops when exporting a later bar', () => {
  const mark = (type: string, number: number) => `<direction-type><pedal type="${type}" number="${number}"/></direction-type>`
  const start = `<direction>${mark('start', 1)}${mark('sostenuto', 2)}</direction>`
  const stop = (number: number, offset: number) =>
    `<direction>${mark('stop', number)}<offset>${offset}</offset></direction>`
  const source = xml.replace('<note>', start + '<note>')
    .replace('<measure number="2">', '<measure number="2">' + stop(2, 2) + stop(1, 4))
  const s = readMusicXML(source, 'numbered')
  assert.deepEqual(s.sostenuto, [{ start: 0, end: 3.125 }])
  assert.deepEqual(s.pedal, [{ start: 0, end: 3.75 }])
  const part = scoreBook(s).excerpt({ first: 1, last: 1 })
  const reopened = readMusicXML(part.notation!.xml, 'bar 2')
  assert.deepEqual(reopened.sostenuto, [{ start: 0, end: .625 }])
  assert.deepEqual(reopened.pedal, [{ start: 0, end: 1.25 }])
})

test('clipping retains the original sostenuto capture, not every note held at the cut', () => {
  const part = passage({
    ...score,
    soft: [{ start: .5, end: 1.5 }],
    sostenuto: [{ start: .25, end: 3 }],
    pedal: [{ start: 2.75, end: 4 }],
  }, .75, 3.5)
  assert.deepEqual(part.soft, [{ start: 0, end: .75 }])
  const bass = part.notes.find(n => n.pitch === 48)!
  const later = part.notes.find(n => n.pitch === 62)!
  assert.equal(ringingEnd(bass, part), 2.75)
  assert.equal(ringingEnd(later, part), later.end)
  assert.equal(ringingEnd(later, { pedal: [{ start: 0, end: 1 }], sostenuto: [{ start: .75, end: 2 }] }), 1)
})

test('timing checks separate short presses, brief lifts and rapid cycles with a bounded deduction', () => {
  assert.deepEqual(pedalTiming(score), { penalty: 0, flagged: 0, events: [] })
  assert.equal(
    timing([
      { start: 0, end: 0.14 },
      { start: 0.18, end: 0.26 },
    ]).penalty,
    0,
  )
  const isolated = timing([{ start: 0, end: 0.01 }])
  assert.ok(isolated.penalty > timing([{ start: 0, end: 0.04 }]).penalty)
  assert.ok(isolated.penalty < 10)
  const brief = timing([
    { start: 0, end: 1 },
    { start: 1.005, end: 2 },
  ]).events[1]
  assert.ok(brief.quick > 0 && !brief.rapid && !brief.short)
  const fast = timing([
    { start: 0, end: 0.08 },
    { start: 0.13, end: 0.3 },
  ]).events[1]
  assert.ok(fast.rapid > 0 && !fast.short && !fast.quick)
  const clipped = passage(
    {
      ...score,
      pedal: [
        { start: 0.2, end: 0.5 },
        { start: 0.56, end: 1.5 },
      ],
    },
    0.49,
    0.57,
  )
  assert.equal(pedalTiming(clipped).penalty, 0)
  assert.equal(pedalTiming(clipped).events[1].cycle, null)
  const normal = simulate(score)
  const quick = simulate({ ...score, pedal: [{ start: 0, end: 0.01 }] })
  assert.ok(assess(quick).possible)
  assert.equal(assess(normal).comfort, assess(quick).handComfort)
  assert.equal(assess(quick).comfort, Math.round((assess(normal).comfort - isolated.penalty) * 10) / 10)
})

test('a notated change retains two spans and supplies no measured lift time', () => {
  const direction = (type: string, offset: number) =>
    '<direction><direction-type><pedal type="' +
    type +
    '"/></direction-type><offset>' +
    offset +
    '</offset></direction>'
  const s = readMusicXML(
    xml.replace('<note>', direction('start', 0) + direction('change', 2) + direction('stop', 4) + '<note>'),
    'study',
  )
  assert.deepEqual(s.pedal, [
    { start: 0, end: 0.625 },
    { start: 0.625, end: 1.25 },
  ])
  assert.equal(pedalTiming(s).flagged, 0)
  assert.equal(pedalAt(s.pedal!, 0), 0)
  assert.equal(pedalAt(s.pedal!, 0.625), 1)
  assert.equal(pedalAt(s.pedal!, 1.25), -1)
  const saved = markedXML(s.notation!, {})
  assert.equal(saved.match(/<pedal /g)?.length, 3)
  assert.deepEqual(readMusicXML(saved, 'saved').pedal, s.pedal)
})

test('damper playback directives also produce printable pedal markings', () => {
  const s = readMusicXML(
    xml.replace(
      '<note>',
      '<sound damper-pedal="yes"><offset>1</offset></sound><sound damper-pedal="75"><offset>2</offset></sound><sound damper-pedal="0"><offset>3</offset></sound><note>',
    ),
    'sound',
  )
  assert.deepEqual(s.pedal, [{ start: 0.3125, end: 0.9375 }])
  const saved = markedXML(s.notation!, {})
  assert.match(saved, /<pedal type="start" line="yes"/)
  assert.match(saved, /<pedal type="stop" line="yes"/)
  assert.equal(saved.match(/<pedal /g)?.length, 2)
  assert.deepEqual(readMusicXML(saved, 'saved').pedal, s.pedal)
  const mixed = xml.replace(
    '<note>',
    '<direction><direction-type><pedal type="start"/></direction-type></direction><sound damper-pedal="no"><offset>3</offset></sound><note>',
  )
  const marked = markedXML(readMusicXML(mixed, 'mixed').notation!, {})
  assert.equal(marked.match(/<pedal /g)?.length, 2)
  assert.deepEqual(readMusicXML(marked, 'marked').pedal, [{ start: 0, end: 0.9375 }])
})

test('Study MIDI preserves short retakes in both channels, reports, and printable MusicXML', () => {
  const pedal = [
    { start: 0, end: 0.01 },
    { start: 0.02, end: 0.5 },
    { start: 0.51, end: 2 },
  ]
  const s = readMidi(writeMidi(score.notes, pedal), 'pedal study')
  const r = simulate(s)
  assert.deepEqual([r.pedaling.events.length, r.pedaling.flagged], [3, 3])
  assert.ok(assess(r).possible)
  assert.ok(assess(r).comfort < assess(r).handComfort)
  assert.match(asCsv(r), /voices,pedal_at_strike,pedal_number/)
  assert.match(pedalCsv(r), /Short press/)
  assert.match(pedalCsv(r), /Short lift · Rapid cycle/)
  const printed = markedXML(notationFor(s, {}), {})
  const saved = markedXML(readMusicXML(printed, 'printed').notation!, {})
  assert.equal(saved.match(/<pedal /g)?.length, 4)
  assert.equal(printed.match(/<pedal type="change"/g)?.length, 2)
  assert.equal(printed.match(/<sound damper-pedal="no"/g)?.length, 3)
  const midi = writeMidi(r.strikes, s.pedal)
  const events = midiFile.parseMidi(midi).tracks.flat()
  for (const channel of [0, 1]) {
    const values = events.flatMap((e) =>
      e.type === 'controller' && e.controllerType === 64 && e.channel === channel ? [e.value] : [],
    )
    assert.deepEqual(values, [127, 0, 127, 0, 127, 0])
  }
  for (const other of [readMusicXML(printed, 'printed'), readMidi(midi, 'midi')]) {
    assert.equal(other.pedal!.length, 3)
    for (const [i, p] of other.pedal!.entries()) {
      assert.ok(Math.abs(p.start - s.pedal![i].start) < 0.00027 && Math.abs(p.end - s.pedal![i].end) < 0.00027)
    }
    assert.equal(pedalTiming(other).flagged, 3)
  }
})
