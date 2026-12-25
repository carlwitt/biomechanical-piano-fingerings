import assert from 'node:assert/strict'
import { test } from 'node:test'
import { scoreFromNotes } from '../src/engine/midi.ts'
import { assess, compareGrades } from '../src/engine/assessment.ts'
import { planningSettings, simulate } from '../src/engine/simulate.ts'
import { plan } from '../src/engine/planner.ts'
import { defaults, type Side } from '../src/engine/types.ts'

type Passage = {
  name: string
  pitches: number[]
  side: Side
  fingers: number[]
}

test('legacy wrist travel weights cannot affect fingering search', () => {
  const score = scoreFromNotes('wrist travel is not a cost', 120, [60, 67, 64].map((pitch, i) => ({
    pitch, start: i * .3, end: i * .3 + .2, velocity: 70,
  })))
  const settings = { ...defaults, travelWeight: 0 }
  const legacySettings = { ...settings, travelWeight: 100000 }
  assert.deepEqual(plan(score.notes, settings), plan(score.notes, legacySettings))
})

const cRightUp = [60, 62, 64, 65, 67, 69, 71, 72]
const cRightDown = [72, 71, 69, 67, 65, 64, 62, 60]
const cLeftUp = [60, 62, 64, 65, 67, 69, 71, 72]
const cLeftDown = [72, 71, 69, 67, 65, 64, 62, 60]

const passages: Passage[] = [
  { name: 'C major RH ascending', pitches: cRightUp, side: 'right', fingers: [1,2,3,1,2,3,4,5] },
  { name: 'C major RH descending', pitches: cRightDown, side: 'right', fingers: [5,4,3,2,1,3,2,1] },
  { name: 'C major LH ascending', pitches: cLeftUp, side: 'left', fingers: [5,4,3,2,1,3,2,1] },
  { name: 'C major LH descending', pitches: cLeftDown, side: 'left', fingers: [1,2,3,1,2,3,4,5] },
  { name: 'G major RH ascending', pitches: [55,57,59,60,62,64,66,67], side: 'right', fingers: [1,2,3,1,2,3,4,5] },
  { name: 'G major RH descending', pitches: [67,66,64,62,60,59,57,55], side: 'right', fingers: [5,4,3,2,1,3,2,1] },
  { name: 'D major LH ascending', pitches: [50,52,54,55,57,59,61,62], side: 'left', fingers: [5,4,3,2,1,3,2,1] },
  { name: 'D major LH descending', pitches: [62,61,59,57,55,54,52,50], side: 'left', fingers: [1,2,3,1,2,3,4,5] },
  { name: 'F major RH ascending', pitches: [53,55,57,58,60,62,64,65], side: 'right', fingers: [1,2,1,2,3,3,4,5] },
  { name: 'F major RH descending', pitches: [65,64,62,60,58,57,55,53], side: 'right', fingers: [5,4,3,3,2,1,2,1] },
  { name: 'B major LH ascending', pitches: [47,49,51,52,54,56,58,59], side: 'left', fingers: [5,4,3,5,4,3,2,1] },
  { name: 'B major LH descending', pitches: [59,58,56,54,52,51,49,47], side: 'left', fingers: [1,2,3,1,2,3,4,5] },
  { name: 'A minor RH ascending', pitches: [57,59,60,62,64,65,67,69], side: 'right', fingers: [1,2,3,1,2,3,4,5] },
  { name: 'A minor RH descending', pitches: [69,67,65,64,62,60,59,57], side: 'right', fingers: [5,4,3,2,1,3,2,1] },
  { name: 'D minor LH ascending', pitches: [50,52,53,55,57,58,60,62], side: 'left', fingers: [5,4,3,2,1,3,2,1] },
  { name: 'D minor LH descending', pitches: [62,60,58,57,55,53,52,50], side: 'left', fingers: [1,2,3,1,2,3,4,5] },
  { name: 'C major RH octave', pitches: [60,72], side: 'right', fingers: [1,5] },
  { name: 'C major LH octave', pitches: [48,60], side: 'left', fingers: [5,1] },
  { name: 'C major RH pentascale ascending', pitches: [60,62,64,65,67], side: 'right', fingers: [1,2,3,4,5] },
  { name: 'C major LH pentascale descending', pitches: [67,65,64,62,60], side: 'left', fingers: [1,2,3,4,5] },
  { name: 'C major right triads', pitches: [60,64,67,72], side: 'right', fingers: [1,2,3,5] },
  { name: 'C major left triads', pitches: [48,52,55,60], side: 'left', fingers: [5,4,2,1] },
  { name: 'C major right arpeggio', pitches: [60,64,67,72,67,64,60], side: 'right', fingers: [1,2,3,5,3,2,1] },
  { name: 'C major left arpeggio', pitches: [48,52,55,60,55,52,48], side: 'left', fingers: [5,3,2,1,2,3,5] },
  { name: 'C major thirds', pitches: [60,64,62,65,64,67,65,69], side: 'right', fingers: [1,3,2,3,2,4,3,5] },
]

for (const passage of passages) test(passage.name + ' matches or improves on the original regression take', () => {
  const score = scoreFromNotes(passage.name, 120, passage.pitches.map((pitch, i) => ({
    pitch, start: i * .25, end: i * .25 + .20, velocity: 70,
  })))
  const settings = { ...defaults, mode: passage.side }
  const result = simulate(score, settings)
  const played = result.strikes.map(n => n.finger)
  assert.deepEqual(played, result.solution.assignments.map(n => n.finger))
  // Retain every original fixture. A different sequence must beat its
  // measured replay under the same geometry, dynamics and release policy.
  if (played.join() !== passage.fingers.join()) {
    const pins = Object.fromEntries(passage.fingers.map((finger, i) => [i, {side: passage.side, finger}]))
    const original = simulate(score, settings, plan(score.notes, planningSettings(settings), [], undefined, pins))
    assert.deepEqual(original.strikes.map(n => n.finger), passage.fingers)
    assert.ok(compareGrades(assess(result), assess(original)) < 0, played + ' vs ' + passage.fingers)
  }
  assert.ok(assess(result).possible)
  assert.equal(result.quality.extra.length, 0)
  assert.equal(result.quality.matched, passage.pitches.length)
  assert.equal(result.measures.overlaps.length, 0)
  assert.ok(result.viability.accelerationBounded, JSON.stringify(result.viability.peaks))
  assert.equal(result.viability.invalidCoordinates, 0)
})
