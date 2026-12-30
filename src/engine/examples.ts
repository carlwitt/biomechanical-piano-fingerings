import { scoreFromNotes } from './midi.ts'
import type { Note, Score, Side } from './types.ts'

function study() {
  const bpm = 96
  const eighth = 30 / bpm
  const notes: Note[] = []
  const measures = [
    { bass: [50, 57, 53, 57], melody: [65, 69, 74, 72, 69, 65, 64, 62] },
    { bass: [46, 53, 50, 53], melody: [65, 70, 74, 77, 76, 74, 72, 69] },
    { bass: [48, 55, 52, 55], melody: [67, 72, 76, 74, 72, 67, 64, 67] },
    { bass: [45, 52, 49, 52], melody: [64, 69, 73, 76, 74, 73, 69, 64] },
    { bass: [50, 57, 53, 57], melody: [65, 69, 74, 77, 76, 72, 69, 65] },
    { bass: [46, 53, 50, 53], melody: [62, 65, 70, 74, 72, 70, 69, 65] },
    { bass: [45, 52, 49, 52], melody: [64, 69, 73, 76, 74, 73, 69, 64] },
  ]
  function add(pitch: number, at: number, length: number, velocity: number) {
    notes.push({ pitch, start: at * eighth, end: (at + length) * eighth, velocity })
  }
  measures.forEach(({ bass, melody }, bar) => {
    bass.forEach((p, i) => add(p, bar * 8 + i * 2, 1.8, i % 2 ? 56 : 68))
    melody.forEach((p, i) => add(p, bar * 8 + i, .88, [88, 75, 80, 82, 86, 74, 70, 64][i]))
  })
  for (const p of [50, 57, 65, 69, 74]) add(p, 56, 7.4, 70)
  return { ...scoreFromNotes('Étude in D minor', bpm, notes), keys: [{ quarter: 0, fifths: -1, minor: true }] }
}

function scaleDemo(side: Side): Score {
  const ascending = [60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 81, 83, 84]
  const pitches = [...ascending, ...ascending.slice(0, -1).reverse()]
  const last = pitches.length - 1
  const score = scoreFromNotes('C major scale', 90, pitches.map((pitch, i) => ({
    pitch: side === 'right' ? pitch : pitch - 12, start: i / 3, end: (i + (i === last ? 2 : .94)) / 3,
    velocity: 62 + Math.min(i, last - i) * 4,
  })))
  return { ...score, notes: score.notes.map(note => ({ ...note, staff: side === 'right' ? 1 : 2 })) }
}

function chords() {
  const notes: Note[] = []
  const shapes = [[48, 55, 64, 67, 72], [45, 52, 64, 69, 72], [41, 48, 65, 69, 72],
    [43, 50, 62, 67, 71], [48, 55, 60, 64, 67, 72]]
  shapes.forEach((shape, i) => shape.forEach(p => notes.push({
    pitch: p, start: i * 1.5, end: i * 1.5 + 1.24, velocity: 57 + 6 * i,
  })))
  return scoreFromNotes('Chord progression', 80, notes)
}

export const pedalStudy: Score = {
  ...scoreFromNotes('Three pedals', 120, [
    { pitch: 60, start: 0, end: .45, velocity: 70 },
    { pitch: 60, start: 1, end: 1.45, velocity: 70 },
    ...[2, 4].flatMap(t => [
      { pitch: 48, start: t, end: t + .6, velocity: 68 },
      { pitch: 64, start: t + .75, end: t + .95, velocity: 70 },
      { pitch: 67, start: t + 1.25, end: t + 1.45, velocity: 70 },
    ]),
  ]),
  soft: [{ start: .75, end: 1.75 }],
  sostenuto: [{ start: 2.25, end: 3.8 }],
  pedal: [{ start: 4.25, end: 5.8 }],
}

export const rightScale = scaleDemo('right'), leftScale = scaleDemo('left')
export const examples = [study(), rightScale, chords(), pedalStudy, leftScale]

// Contrary motion with simultaneous, connected attacks in both hands.
// The pedal spans all six pairs so the physical handoffs can be checked separately.
export const mirrorStudy: Score = {
  ...scoreFromNotes('Contrary motion', 86, [[55, 52, 48, 50, 53, 55], [60, 64, 67, 65, 62, 60]]
    .flatMap((line, hand) => line.map((pitch, i) => ({
      pitch, staff: hand ? 1 : 2, velocity: 75, start: (i + 1) * .35, end: (i + 2) * .35,
    })))),
  pedal: [{ start: 0, end: 2.5 }],
}
