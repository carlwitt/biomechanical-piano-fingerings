import assert from 'node:assert/strict'
import { test } from 'node:test'
import midiFile from 'midi-file'
import { examples } from '../src/engine/examples.ts'
import { lengths, solveDigit } from '../src/engine/hand.ts'
import { Keyboard, keys, keyFor, surfaceAt, travelAt, WIDTH } from '../src/engine/keyboard.ts'
import type { Pad } from '../src/engine/keyboard.ts'
import { readMidi, scoreFromNotes, writeMidi } from '../src/engine/midi.ts'
import { poseAt } from '../src/engine/motion.ts'
import { compare, planningSettings, simulate, solve } from '../src/engine/simulate.ts'
import { defaults, distance } from '../src/engine/types.ts'
import { assess, compareGrades } from '../src/engine/assessment.ts'
import { plan } from '../src/engine/planner.ts'
import { asCsv } from '../src/engine/report.ts'

const note = (pitch: number, start = 0, end = start + .4, velocity = 80) => ({ pitch, start, end, velocity })
const chord = (...pitches: number[]) => scoreFromNotes('chord', 120, pitches.map(p => note(p)))

test('keyboard is A0–C8, notched sharps, correct pitch and lever travel', () => {
  assert.equal(keys.length, 88)
  assert.equal(keys[0].pitch, 21)
  assert.equal(keys.at(-1)?.pitch, 108)
  assert.equal(keys.filter(k => !k.black).length, 52)
  assert.equal(keyFor(72)!.x - keyFor(60)!.x, 7 * WIDTH)
  for (const k of keys) {
    assert.equal(surfaceAt(k.x, k.front - 10), k)
    assert.equal(surfaceAt(k.x, -100), k)
    assert.equal(travelAt(k, k.front), k.black ? 8 : 10)
    assert.ok(travelAt(k, -148) < k.dip)
  }
  assert.equal(surfaceAt(0, 10), undefined)
  assert.equal(surfaceAt(0, -180), undefined)
  assert.equal(surfaceAt(keyFor(61)!.x, -20)?.black, false)
})

test('only actual pad motion triggers sound, with sensed pitch, threshold, velocity and release', () => {
  // No score or finger plan is given to the keyboard.
  const board = new Keyboard()
  const size = 8, dt = .001
  const p: Pad = { side: 'left', finger: 2, radius: size, point: { x: 0, y: 0, z: -72 } }
  function press(pitch: number, frame: number, stroke: number, max: number) {
    const k = keyFor(pitch)!
    p.point.x = k.x
    for (let i = 0; i <= 100; i++) {
      const depth = Math.min(max, i * dt / stroke)
      p.point.y = k.top + size - depth * travelAt(k, p.point.z)
      board.step([p], (frame + i) * dt, dt)
    }
    for (let i = 101; i <= 130; ++i) board.step([], (frame + i) * dt, dt)
  }
  press(60, 0, .04, .6)
  assert.equal(board.strikes.length, 0)
  press(61, 150, .025, 1)
  press(64, 300, .045, 1)
  assert.equal(board.strikes.length, 2)
  assert.deepEqual(board.strikes.map(n => [n.pitch, n.velocity, n.finger]), [[61, 100, 2], [64, 50, 2]])
  // Let-off at .167 s followed by 1.5 mm of free flight at about 2 m/s.
  assert.ok(Math.abs(board.strikes[0].start - .16775) < .00001)
  assert.ok(Math.abs(board.strikes[0].end - .264) < .0001)
  assert.ok(board.depths.every(d => d === 0))
})

test('IK preserves rigid segment lengths under motion and unreachable goals', () => {
  const s = simulate(examples[0])
  for (const m of s.motions) {
    for (let t = 0; t < s.duration; t += .037) {
      const pose = poseAt(m, t)
      assert.equal(pose.chains.length, 5)
      pose.chains.forEach((chain, i) => {
        lengths(i + 1, m.scale).forEach((len, j) =>
          assert.ok(Math.abs(distance(chain.points[j], chain.points[j + 1]) - len) < 1e-7))
        assert.ok(chain.bend >= 0 && chain.bend <= 105.001)
        assert.ok(chain.flex >= -34.001 && chain.flex <= 90)
      })
    }
  }
  const target = { x: 500, y: 2, z: -10 }
  const pose = solveDigit({ x: 0, z: 0 }, 'right', 2, target, 1)
  assert.ok(pose.error > 400)
  assert.ok(pose.yaw <= 29.001)
})

test('type 1 tracks, tempo changes, velocity-zero note-offs and running status', () => {
  const input = midiFile.writeMidi({
    header: { format: 1, ticksPerBeat: 480, numTracks: 2 },
    tracks: [
      [{ type: 'setTempo', microsecondsPerBeat: 500000, deltaTime: 0 },
        { type: 'setTempo', microsecondsPerBeat: 1000000, deltaTime: 480 },
        { type: 'endOfTrack', deltaTime: 480 }],
      [{ type: 'noteOn', noteNumber: 59, channel: 1, velocity: 56, deltaTime: 0 },
        { type: 'noteOn', noteNumber: 76, channel: 1, velocity: 106, deltaTime: 480 },
        { type: 'noteOn', noteNumber: 76, channel: 1, velocity: 0, deltaTime: 240 },
        { type: 'noteOff', noteNumber: 59, channel: 1, velocity: 0, deltaTime: 240 },
        { type: 'endOfTrack', deltaTime: 0 }],
    ],
  }, { running: true })
  const score = readMidi(new Uint8Array(input), 'tempo')
  assert.deepEqual(score.notes, [{ id: 0, ...note(59, 0, 1.5, 56) }, { id: 1, ...note(76, .5, 1, 106) }])
  const s = simulate(score)
  assert.equal(s.quality.matched, 2)
  assert.ok(s.quality.duration! < .1)
  assert.throws(() => readMidi(new Uint8Array([0, 1, 2]), 'invalid'), /Could not read/)
})

for (const example of examples) test(example.name + ' reproduces all attacks via the keys, including export round-trip', () => {
  const s = simulate(example)
  if (example === examples[1]) {
    const ascending = [60,62,64,65,67,69,71,72,74,76,77,79,81,83,84]
    assert.deepEqual(example.notes.map(n => n.pitch), [...ascending, ...ascending.slice(0, -1).reverse()])
    assert.ok(s.solution.assignments.every(n => n.side === 'right'))
    assert.equal(s.solution.assignments.length, 29)
  }
  assert.equal(s.quality.matched, example.notes.length)
  assert.equal(s.quality.extra.length, 0)
  assert.ok(s.quality.timing! < 1)
  assert.ok(s.quality.duration! < 10)
  assert.ok(s.quality.velocity! < 1)
  const exported = readMidi(writeMidi(s.strikes), 'rendered')
  assert.equal(exported.notes.length, s.strikes.length)
  for (const n of s.strikes) {
    assert.ok(n.end > n.start)
    assert.ok(exported.notes.some(e => e.pitch === n.pitch && e.velocity === n.velocity &&
      Math.abs(e.start - n.start) < .0003 && Math.abs(e.end - n.end) < .0003))
  }
  assert.equal(asCsv(s).trim().split('\n').length, 1 + example.notes.length)
})

test('one-handed scales pass the thumb and octave search accounts for arm effort', () => {
  const pitches = [60,62,64,65,67,69,71,72,71,69,67,65,64,62,60]
  const scale = scoreFromNotes('one-octave scale', 90, pitches.map((pitch, i) => ({
    pitch, start: i / 3, end: (i + (i === 14 ? 2 : .94)) / 3, velocity: 62 + Math.min(i, 14 - i) * 4,
  })))
  for (const mode of ['left', 'right'] as const) {
    const s = simulate(scale, { ...defaults, mode })
    assert.deepEqual(s.motions.map(m => m.side), [mode])
    assert.equal(s.quality.matched, 15)
    assert.deepEqual(s.strikes.slice(0, 8).map(n => n.finger), mode === 'left' ? [5,4,3,2,1,3,2,1] : [1,2,3,1,2,3,4,5])
    const score = chord(60, 72), settings = { ...defaults, mode }
    // Keep the solo planner's reference scale fixed so its anchor is
    // identical to the automatic seed. Replay at the requested hand size.
    const original = simulate(score, settings, plan(score.notes, planningSettings(settings)))
    assert.deepEqual(original.strikes.map(n => n.finger).sort(), [1, 5])
    const octave = simulate(score, settings)
    assert.ok(assess(octave).possible)
    const fourth = solve(score, settings, Object.fromEntries(score.notes.map((n, i) =>
      [n.id, { side: mode, finger: i === (mode === 'left' ? 0 : 1) ? 4 : 1 }])))
    assert.ok(assess(fourth).possible)
    assert.deepEqual(fourth.strikes.map(n => n.finger).sort(), [1, 4])
    assert.deepEqual(octave.strikes.map(n => n.finger).sort(), [1, 5])
    assert.ok(octave.body.summary.rmsWrist < fourth.body.summary.rmsWrist)
    assert.ok(octave.body.summary.penalty < fourth.body.summary.penalty)
    assert.ok(compareGrades(assess(octave), assess(fourth)) < 0)
    assert.ok(compareGrades(assess(octave), assess(original)) <= 0)
  }
})

test('repeated notes return and re-arm the same key with changing velocity', () => {
  const notes = [30, 60, 80, 110, 82].map((v, i) => note(61, i * .15, (i + 1) * .15, v))
  const r = simulate(scoreFromNotes('trill', 100, notes))
  assert.deepEqual(r.strikes.map(n => n.velocity), notes.map(n => n.velocity))
  assert.ok(r.strikes.slice(1).every((n, i) => n.start > r.strikes[i].end))
})

test('out-of-range, duplicate and physically impossible notes are visible failures', () => {
  const s = simulate(chord(0, 21, 21, 108, 120), { ...defaults, mode: 'right' })
  assert.ok(s.quality.matched < 2)
  assert.equal(s.strikes.length, s.quality.matched + s.quality.extra.length)
  assert.ok(s.strikes.every(n => n.pitch >= 21 && n.pitch <= 108))
  assert.match(asCsv(s), /missed/)
  assert.equal(simulate(chord(2, 15, 123)).strikes.length, 0)
  const duplicates = compare(chord(60, 60).notes, [
    { ...note(60), side: 'left', finger: 1 }, { ...note(61), side: 'right', finger: 1 },
  ])
  assert.equal(duplicates.matched, 1)
  assert.equal(duplicates.extra[0].pitch, 61)
})

test('sustained fingers are reserved and a denser chord cannot reuse a digit', () => {
  const s = simulate(scoreFromNotes('hold', 90, [note(60, 0, 1), note(64, .1), note(67, .2)]),
    { ...defaults, mode: 'right' })
  assert.equal(s.quality.matched, 3)
  assert.equal(new Set(s.strikes.map(n => n.finger)).size, 3)
  assert.ok(s.strikes[0].end > .98)
  const dense = simulate(chord(60, 61, 62, 63, 64, 65), { ...defaults, mode: 'left' })
  assert.equal(dense.solution.assignments.length, 5)
  assert.ok(dense.quality.matched <= 5)
})

test('CC64 changes sounding duration without extending contact or hiding a hold error', () => {
  const score = { ...chord(60), pedal: [{start: .1, end: 1.5}] }
  const s = simulate(score)
  assert.ok(Math.abs(s.strikes[0].end - .4) < .001)
  assert.equal(s.sounding[0].end, 1.5)
  const exported = readMidi(writeMidi(s.strikes, score.pedal), 'pedal')
  assert.deepEqual(exported.pedal, score.pedal)
  assert.ok(Math.abs(exported.notes[0].end - .4) < .001)
  const shortened = compare(score.notes, [{ ...s.strikes[0], end: .2 }], score.pedal)
  assert.ok(shortened.duration! > 199)
  // The pedal masks only the release difference. Hammer flight can
  // leave a small onset error, identical for both sounding durations.
  assert.ok(Math.abs(shortened.sounding! - s.quality.sounding!) < .001)
  assert.ok(shortened.sounding! < 1 / 360 * 1000)
})

test('only redundant zero-tick duplicate attacks are removed', () => {
  const tr = (len: number, pitch: number) => [
    { type: 'noteOn' as const, noteNumber: pitch, channel: 0, velocity: 62, deltaTime: 0 },
    { type: 'noteOff' as const, noteNumber: pitch, channel: 0, velocity: 0, deltaTime: len },
    { type: 'endOfTrack' as const, deltaTime: 0 },
  ]
  const bytes = midiFile.writeMidi({ header: { format: 1, numTracks: 3, ticksPerBeat: 480 },
    tracks: [tr(0, 60), tr(480, 60), tr(0, 64)] })
  const score = readMidi(new Uint8Array(bytes), 'duplicate')
  assert.equal(score.duplicates, 1)
  assert.equal(score.notes.length, 2)
  assert.equal(score.notes[0].end, .5)
  assert.equal(score.notes[1].pitch, 64)
})
