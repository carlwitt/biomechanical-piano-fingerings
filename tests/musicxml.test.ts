import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { strToU8, zipSync } from 'fflate'
import { readMidi } from '../src/engine/midi.ts'
import { markedXML, midiStaff, notationFor, readMusicXML } from '../src/engine/musicxml.ts'
import { simulate } from '../src/engine/simulate.ts'
import { defaults, requiredHand, type FingeringMap } from '../src/engine/types.ts'
import { choicesOf, importedFingers, simulateFingering, assess } from '../src/engine/ergonomics.ts'
import { plan } from '../src/engine/planner.ts'
import { explore, passage } from '../src/engine/explore.ts'

const xml = readFileSync(new URL('../examples/study.musicxml', import.meta.url), 'utf8')
test('MusicXML preserves chord members, voices, tempo and per-staff fingerings in MXL', () => {
  const zip = zipSync({
    'META-INF/container.xml': strToU8(
      '<container><rootfiles><rootfile full-path="scores/test.musicxml"/></rootfiles></container>',
    ),
    'scores/test.musicxml': strToU8(xml),
  })
  const s = readMusicXML(zip, 'study.mxl')
  assert.deepEqual(s.notes, readMusicXML(xml, 'test').notes)
  assert.deepEqual(s.meter, [4, 4])
  assert.equal(s.bpm, 96)
  assert.deepEqual(
    s.notes.map((n) => n.pitch),
    [48, 55, 60, 62, 64, 65, 43, 67, 64, 48, 62, 60],
  )
  assert.deepEqual(
    s.notes.slice(0, 4).map((n) => n.start),
    [0, 0, 0, 0.625],
  )
  assert.equal(s.notes[0].end, 2.5)
  assert.equal(s.notes.at(-1)!.end, 5)
  assert.deepEqual(s.notation!.fingers, {
    0: { side: 'left', finger: 5 },
    2: { side: 'right', finger: 1 },
  } satisfies FingeringMap)
  const edit: FingeringMap = { ...s.notation!.fingers, 0: { side: 'right', finger: 2 } }
  const marked = markedXML(s.notation!, edit)
  assert.match(marked, /Five fingers in C/)
  assert.match(marked, /<fingering placement="above">2<\/fingering>/)
  assert.doesNotMatch(marked, /#4100/)
  const again = readMusicXML(marked, 'again')
  assert.deepEqual(again.notation!.fingers, edit)
  assert.deepEqual(readMusicXML(markedXML(again.notation!, edit), 'twice').notation!.fingers, edit)
})

test('a tied note stays one attack across tempo changes, parts and pedal events', () => {
  const s = readMusicXML(
    `<score-partwise>
  <part id="a">
    <measure number="1"><attributes><divisions>2</divisions></attributes>
    <direction><direction-type><pedal type="start"/></direction-type><sound tempo="60"/></direction>
    <note><pitch><step>D</step><alter>-1</alter><octave>4</octave></pitch><duration>2</duration><tie type="start"/></note></measure>
    <measure number="2"><sound tempo="120"/>
    <note><pitch><step>D</step><alter>-1</alter><octave>4</octave></pitch><duration>2</duration><tie type="stop"/></note>
    <direction><direction-type><pedal type="stop"/></direction-type></direction></measure>
  </part>
  <part id="b"><measure number="1"><note><rest/><duration>1</duration></note></measure>
  <measure number="2"><note><pitch><step>C</step><octave>3</octave></pitch><duration>1</duration></note></measure></part>
  </score-partwise>`,
    'ties',
  )
  assert.deepEqual(
    s.notes.map((n) => [n.pitch, n.start, n.end]),
    [
      [61, 0, 1.5],
      [48, 1, 1.5],
    ],
  )
  assert.deepEqual(s.pedal, [{ start: 0, end: 1.5 }])
  assert.deepEqual(
    s.notes.map((n) => n.staff),
    [1, 2],
  )
  assert.deepEqual(s.notation!.noteIds, [0, 0, 1])
  assert.equal(markedXML(s.notation!, { 0: { side: 'right', finger: 2 } }).match(/<fingering /g)?.length, 1)
})

test('engraved MIDI restores performance timing across tied voices and changing tempo', () => {
  const s = readMidi(
    readFileSync(new URL('../examples/clair-de-lune-claude-debussy.mid', import.meta.url)),
    'Clair de lune',
  )
  const fingers: FingeringMap = Object.fromEntries(
    s.notes.map((n) => [n.id, { side: n.pitch < 65 ? 'left' : 'right', finger: (n.id % 5) + 1 }]),
  )
  const printed = notationFor(s, fingers)
  assert.deepEqual(
    [...printed.xml.matchAll(/<fifths>(.*?)<\/fifths>/g)].map((m) => Number(m[1])),
    [-5, 4, -5],
  )
  const again = readMusicXML(markedXML(printed, fingers), 'printed')
  assert.equal(again.notes.length, s.notes.length)
  assert.deepEqual(again.notation!.fingers, fingers)
  for (const [i, n] of s.notes.entries()) {
    const output = again.notes[i]
    assert.equal(output.staff, fingers[n.id].side === 'left' ? 2 : 1)
    assert.equal(output.pitch, n.pitch)
    assert.equal(output.velocity, n.velocity)
    assert.ok(Math.abs(output.start - n.start) < 1e-6 && Math.abs(output.end - n.end) < 1e-6)
  }
  assert.equal(again.pedal?.length, s.pedal?.length)
  for (const [i, p] of s.pedal!.entries()) {
    assert.ok(Math.abs(again.pedal![i].start - p.start) < 1e-6 && Math.abs(again.pedal![i].end - p.end) < 1e-6)
  }
})

test('MIDI keeps its first staff layout after an unlocked hand edit', () => {
  const score = readMidi(readFileSync(new URL('../examples/etude.mid', import.meta.url)), 'étude')
  const fingers = choicesOf(simulate(score))
  const printed = notationFor(score, fingers)
  for (const n of score.notes) n.staff = midiStaff(n, fingers)
  const note = score.notes[0]
  const opposite = note.staff === 1 ? 'left' : 'right'
  fingers[note.id] = { side: opposite, finger: 3 }
  const edited = notationFor(score, fingers)
  assert.deepEqual(edited.staffHands, printed.staffHands)
  const saved = readMusicXML(markedXML(edited, fingers), 'edited')
  assert.equal(saved.notes[0].staff, note.staff)
  assert.equal(saved.notation!.pins[note.id].side, opposite)
})

test('pinned edits survive IK and key contacts, and comfort compares only feasible playbacks', () => {
  const s = readMusicXML(xml, 'study')
  const automatic = simulate(s)
  const result = simulateFingering(s, defaults, s.notation!.fingers)
  const fingers = choicesOf(result)
  assert.ok(assess(automatic).possible)
  assert.ok(assess(result).possible)
  assert.equal(fingers[0].finger, 5)
  assert.equal(fingers[2].finger, 1)
  const alternative = simulateFingering(s, defaults, { ...fingers, 3: { side: 'right', finger: 4 } })
  assert.equal(alternative.quality.pairs[3]?.finger, 4)
  assert.ok(assess(alternative).possible)
  assert.ok(assess(alternative).comfort < assess(result).comfort)
  assert.throws(() => simulateFingering(s, defaults, { ...fingers, 1: fingers[0] }), /same finger/)
  assert.throws(() => simulateFingering(s, { ...defaults, mode: 'left' }, fingers), /excluded/)
  result.quality.pairs[0]!.finger = 2
  assert.equal(assess(result).possible, false)
  assert.match(assess(result).reason, /wrong finger/)
})

test('unsupported scores and malformed timing fail clearly', () => {
  assert.throws(() => readMusicXML('<score-timewise/>', 'test'), /partwise/)
  assert.throws(() => readMusicXML(xml.replace('<divisions>2', '<divisions>0'), 'test'), /divisions/)
  assert.throws(() => readMusicXML('<!DOCTYPE a [<!ENTITY x "x">]><a/>', 'test'), /Unsupported/)
})

test('grand staff hands are locked by default across clef changes, a single clef is only a hint', () => {
  assert.equal(defaults.lockStaffHands, true)
  const grand = readMusicXML(xml.replace('<sign>G</sign>', '<sign>F</sign>'), 'both bass')
  assert.equal(requiredHand(grand.notes[2], defaults), 'right')
  assert.equal(requiredHand(grand.notes[0], defaults), 'left')
  assert.equal(requiredHand(grand.notes[0], { ...defaults, mode: 'right' }), 'right')
  assert.equal(requiredHand(grand.notes[0], { ...defaults, lockStaffHands: false }), undefined)
  assert.equal(grand.notation!.staffHands[2], 'right')
  assert.equal(grand.notation!.staffHands[0], 'left')
  assert.equal(grand.notation!.pins[2].side, 'right')
  const single = readMusicXML(
    `<score-partwise><part id="a"><measure number="1">
    <attributes><clef><sign>F</sign></clef></attributes>
    <note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration></note>
    <attributes><clef><sign>G</sign></clef></attributes>
    <note><pitch><step>B</step><octave>3</octave></pitch><duration>1</duration></note>
  </measure></part></score-partwise>`,
    'single',
  )
  assert.deepEqual(single.notation!.staffHands, { 0: 'left', 1: 'right' })
  assert.ok(single.notes.every((n) => !requiredHand(n, defaults)))
})

test('a crossed pair follows the written staves even when the lower note is on the upper staff', () => {
  const { notes } = readMusicXML(xml, 'study')
  const pair = [notes[1], notes[2]]
  pair[0].staff = 1
  pair[1].staff = 2
  const { assignments } = plan(pair, defaults)
  assert.equal(assignments.length, 2)
  assert.equal(assignments.find((n) => n.id === pair[0].id)?.side, 'right')
  assert.equal(assignments.find((n) => n.id === pair[1].id)?.side, 'left')
})

test('MusicXML keeps all printed digits but only explicit choices are pinned on reopening', () => {
  const score = readMusicXML(xml, 'study')
  const source = score.notation!
  assert.deepEqual(source.pins, source.fingers)
  const marked: FingeringMap = { ...source.fingers, 3: { side: 'left', finger: 2 } }
  const pins: FingeringMap = { 3: marked[3] }
  const saved = markedXML(source, marked, false, pins)
  const savedScore = readMusicXML(saved, 'saved')
  const reopened = savedScore.notation!
  assert.deepEqual(importedFingers(savedScore, defaults), pins)
  assert.deepEqual(reopened.fingers, marked)
  assert.deepEqual(reopened.pins, pins)
  assert.equal(reopened.staffHands[3], 'right')
  const free = readMusicXML(markedXML(reopened, marked, false, {}), 'released')
  assert.deepEqual(importedFingers(free, defaults), {})
  assert.deepEqual(importedFingers(free, { ...defaults, lockStaffHands: false }), marked)
  const released = free.notation!
  assert.deepEqual(released.pins, {})
  assert.deepEqual(released.fingers, marked)
})

test('partial constraints leave the other notes free in the main solve and every passage candidate', () => {
  const score = readMusicXML(xml, 'study')
  const pins: FingeringMap = { ...score.notation!.pins, 3: { side: 'right', finger: 4 } }
  const result = simulateFingering(score, defaults, pins)
  assert.ok(assess(result).possible)
  assert.equal(result.quality.pairs[3]?.finger, 4)
  const excerpt = passage(score, 0.5, 2.4)
  const candidates = [...explore(excerpt, defaults, 28, [], pins)]
  assert.ok(candidates.length > 1)
  for (const { result } of candidates) {
    const choices = choicesOf(result)
    for (const n of excerpt.notes) assert.equal(choices[n.id].side, n.staff === 1 ? 'right' : 'left')
    for (const [id, f] of Object.entries(pins)) {
      if (excerpt.notes.some((n) => n.id === +id)) assert.deepEqual(choices[+id], f)
    }
  }
  assert.throws(() => [...explore(score, defaults, 28, [], { ...pins, 1: pins[0] })], /same finger/)
  assert.throws(() => [...explore(score, { ...defaults, mode: 'right' }, 28, [], pins)], /excluded/)
})
