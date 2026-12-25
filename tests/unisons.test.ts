import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DOMParser } from '@xmldom/xmldom'
import { readMusicXML, markedXML } from '../src/engine/musicxml.ts'
import { readMidi, writeMidi } from '../src/engine/midi.ts'
import { simulate, HZ } from '../src/engine/simulate.ts'
import { assess, choicesOf, simulateFingering } from '../src/engine/ergonomics.ts'
import { compareGrades } from '../src/engine/assessment.ts'
import { defaults } from '../src/engine/types.ts'
import { plan } from '../src/engine/planner.ts'
import { rows } from '../src/engine/report.ts'
import { passage } from '../src/engine/explore.ts'

const xml = readFileSync(new URL('../examples/clair-de-lune-bars-29-30.musicxml', import.meta.url), 'utf8')

test('Dorico bar 30 maps its two G4 voices to one physical attack with the longer hold', () => {
  const s = readMusicXML(xml, 'bars 29–30')
  const ids = s.notation!.noteIds
  assert.equal(ids.length, 59)
  assert.equal(new Set(ids).size, 58)
  assert.equal(s.notes.length, 58)
  const g = s.notes.find((n) => n.pitch === 67 && n.start === 5)!
  assert.equal(g.end, 5 + 5 / 12)
  assert.deepEqual(s.unisons, { [g.id]: 2 })
  assert.equal(ids.filter((i) => i === g.id).length, 2)
  assert.deepEqual(s.pedal, [])
  const r = simulate(s)
  assert.ok(assess(r).possible, assess(r).reason)
  const full = assess(r)
  assert.equal(full.sharedShortfallMs, 0)
  assert.equal(g.staff, 2)
  assert.equal(r.quality.pairs[g.id]?.side, 'left')
  assert.ok(r.quality.pairs.every((hit, i) => hit?.side === (s.notes[i].staff === 2 ? 'left' : 'right')))
  const chord = s.notes.filter((n) => n.start === g.start)
  assert.equal(chord.length, 3)
  for (const n of chord) {
    const hit = r.quality.pairs[n.id]!
    assert.ok(Math.abs(hit.start - n.start) < 1 / HZ)
    assert.ok(Math.abs(hit.end - n.end) < (n === g ? 1 / HZ : 0.11))
  }
  const crossStaff = { [g.id]: { side: 'right' as const, finger: 1 } }
  assert.throws(() => simulateFingering(s, defaults, crossStaff, r), /requires the left hand/)
  const unlocked = { ...defaults, lockStaffHands: false }
  const free = simulate(s, unlocked)
  assert.equal(free.quality.pairs[g.id]?.side, 'right')
  assert.equal(assess(free).sharedShortfallMs, 0)
  assert.ok(assess(free).possible)
  assert.match(assess({ ...free, settings: defaults }).reason, /wrong hand/)
  const pinned = simulateFingering(s, unlocked, crossStaff, free)
  const grade = assess(pinned)
  assert.ok(grade.possible)
  assert.equal(pinned.quality.pairs[g.id]?.finger, 1)
  assert.equal(grade.sharedShortfallMs, 0)
  assert.ok(Math.abs(pinned.quality.pairs[g.id]!.end - g.end) < 1 / HZ)
  assert.ok(compareGrades(full, { ...grade, sharedShortfallMs: 128, comfort: 100 }) < 0)
  assert.ok(compareGrades({ ...full, possible: false }, grade) > 0)
  const sustained = simulate({ ...s, pedal: [{ start: 5.1, end: 5.5 }] }, unlocked, pinned.solution)
  assert.equal(sustained.quality.sharedShortfallMs, 0)
  assert.equal(r.quality.matched, 58)
  assert.equal(r.quality.extra.length, 0)
  assert.equal(r.viability.collisionFrames, 0)
  assert.ok(r.viability.motionPassed)
  assert.equal(r.solution.assignments.filter((n) => n.id === g.id).length, 1)
  const row = rows(r).find((row) => row.input?.id === g.id)!
  assert.equal(row.voices, 2)
  assert.ok(Math.abs(row.hit!.end - g.end) < 1 / HZ)
  const out = readMidi(writeMidi(r.strikes), 'result')
  const keys = out.notes.filter((n) => n.pitch === g.pitch)
  assert.equal(keys.length, 1)
  assert.ok(Math.abs(keys[0].start - g.start) < 0.001 && Math.abs(keys[0].end - g.end) < 0.001)
  const fingers = choicesOf(r)
  const pins = { [g.id]: fingers[g.id] }
  const saved = markedXML(s.notation!, fingers, false, pins)
  const opened = readMusicXML(saved, 'reopened')
  assert.deepEqual(opened.notes, s.notes)
  assert.deepEqual(opened.notation!.noteIds, ids)
  assert.deepEqual(opened.notation!.pins, pins)
  assert.deepEqual(opened.notation!.fingers, fingers)
  const doc = new DOMParser().parseFromString(saved, 'application/xml')
  const written = Array.from(doc.getElementsByTagName('note')).filter(
    (n) => n.getElementsByTagName('pitch').length,
  )
  const voices = written.filter((_, i) => ids[i] === g.id)
  assert.deepEqual(
    voices
      .map((n) => [
        n.getElementsByTagName('voice')[0].textContent,
        n.getElementsByTagName('type')[0].textContent,
      ])
      .sort(),
    [
      ['2', '16th'],
      ['3', 'eighth'],
    ],
  )
  assert.equal(
    voices.reduce((v, n) => v + n.getElementsByTagName('fingering').length, 0),
    1,
  )
  const rerun = simulateFingering(opened, defaults, opened.notation!.fingers)
  assert.ok(assess(rerun).possible)
  assert.deepEqual(rerun.strikes, r.strikes)
  assert.deepEqual(passage(s, 4.9, 5.5).unisons, s.unisons)
  assert.equal(passage(s, 0, 1).unisons, undefined)
})

// Use the same key from the supplied score, varying the voice and tie encoding.
function voice(voice: number, duration: number, tie = '', extra = '', attrs = '') {
  return (
    '<note ' +
    attrs +
    '><pitch><step>G</step><octave>4</octave></pitch><duration>' +
    duration +
    '</duration>' +
    (tie ? '<tie type="' + tie + '"/>' : '') +
    '<voice>' +
    voice +
    '</voice>' +
    extra +
    '</note>'
  )
}
function read(body: string) {
  return readMusicXML(
    '<score-partwise><part id="P1"><measure number="1"><attributes><divisions>4</divisions></attributes>' +
      body +
      '</measure></part></score-partwise>',
    'voices',
  )
}
const backup = '<backup><duration>2</duration></backup>'
test('one key printed on both staves still needs only one contact and can use either hand', () => {
  const s = read(voice(2, 2, '', '<staff>1</staff>') + backup + voice(3, 2, '', '<staff>2</staff>'))
  assert.deepEqual(s.notation!.noteIds, [0, 0])
  assert.equal(s.notes.length, 1)
  assert.equal(s.notes[0].staff, undefined)
  for (const side of ['left', 'right'] as const) {
    const result = simulateFingering(s, defaults, { 0: { side, finger: 2 } })
    assert.equal(result.strikes.length, 1)
    assert.equal(result.strikes[0].side, side)
  }
})

test('resolve independent ties before combining coincident notes and retain the other voice’s constraint', () => {
  const pin = '<notations><technical><fingering>2</fingering></technical></notations>'
  const s = read(
    voice(2, 2) + backup + voice(3, 2, 'start', pin, 'dynamics="100"') + voice(3, 2, 'stop') + voice(3, 1),
  )
  assert.deepEqual(s.notation!.noteIds, [0, 0, 0, 1])
  assert.deepEqual(
    s.notes.map((n) => [n.start, n.end, n.velocity]),
    [
      [0, 0.5, 90],
      [0.5, 0.625, 75],
    ],
  )
  assert.deepEqual(s.notation!.pins, { 0: { side: 'right', finger: 2 } })
  assert.deepEqual(s.unisons, { 0: 2 })
  assert.deepEqual(readMusicXML(markedXML(s.notation!, s.notation!.pins), 'saved').notes, s.notes)
})
test('overlapping same-pitch attacks at distinct performance times remain separate', () => {
  const s = read(voice(2, 2) + backup + voice(3, 2, '', '', 'attack="0.05"'))
  assert.equal(s.notes.length, 2)
  assert.equal(s.unisons, undefined)
  assert.deepEqual(s.notation!.noteIds, [0, 1])
  assert.equal(plan(s.notes, defaults).assignments.length, 2)
  assert.ok(s.notes[1].start > s.notes[0].start && s.notes[1].start < s.notes[0].end)
})
