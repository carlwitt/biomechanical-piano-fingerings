import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import loadMujoco from '@mujoco/mujoco'
import { scaleScore } from '../research/scale-protocol.ts'
import { assess, simulateFingering } from '../src/engine/ergonomics.ts'
import { rightScale, leftScale } from '../src/engine/examples.ts'
import type { HandMotion } from '../src/engine/motion.ts'
import { withMuscles } from '../src/engine/muscles.ts'
import { scaleRun } from '../src/engine/scale.ts'
import { simulate } from '../src/engine/simulate.ts'
import { defaults } from '../src/engine/types.ts'

const xml = readFileSync(new URL('../src/engine/myohand-muscles.xml', import.meta.url), 'utf8')
const mj = await loadMujoco()

test('browser muscle model matches passive forces from the original Python MyoHand poses', () => {
  const fixtures = JSON.parse(readFileSync(new URL('../research/fk-reference.json', import.meta.url), 'utf8'))
  withMuscles(mj, xml, score => {
    // Measured on the source model by mj_forward with zero activation and velocity.
    for (const [i, muscle, force] of [[0, 'ECRL', 2.21506413], [1, 'FCU', .014210696]] as const) {
      const motion: HandMotion = {
        side: 'right', firstFrame: 0, scale: 1, controls: [], tracks: [], anchors: [],
        frames: new Float64Array([200, 30, -10, ...fixtures[i].q, .2]),
      }
      const result = score([motion], 1)
      assert.equal(result.peak.muscle, muscle)
      assert.ok(Math.abs(result.peak.forceN - force) < 1e-5)
      const other = score([{ ...motion, side: 'left', frames: new Float64Array([-200, 0, 0, ...fixtures[i].q, 0]) }], 1)
      assert.equal(other.rms, result.rms)
      assert.equal(other.peak.side, 'left')
    }
  })
})

for (const [mode, score, up] of [['right', rightScale, '123123412312345'], ['left', leftScale, '543213214321321']] as const) {
  const settings = { ...defaults, mode }
  const bothWays = up + up.slice(0, -1).split('').reverse().join('')
  test(mode + ' hand finds a consistent two-octave crossing and plays the return on the same fingers', () => {
    withMuscles(mj, xml, evaluate => {
      let calls = 0
      const result = simulate(score, settings, undefined, {
        scoreMuscles(motions, frames) { calls++; return evaluate(motions, frames) },
      })
      const grade = assess(result)
      assert.ok(grade.possible, grade.reason)
      assert.equal(result.solution.assignments.map(n => n.finger).join(''), bothWays)
      assert.equal(result.quality.pairs.map(h => h?.finger).join(''), bothWays)
      assert.ok(result.strikes.every(h => h.side === mode))
      assert.equal(result.quality.matched, 29)
      assert.equal(result.quality.extra.length, 0)
      assert.equal(result.quality.fidelityError, 0)
      assert.equal(result.measures.overlaps.length, 0)
      assert.equal(result.contacts.summary.vulnerable, 0)
      assert.ok(result.contacts.summary.maxDriftMm < 10)
      assert.equal(result.patternPenalty, 0)
      assert.ok(result.search.fingerings > 1 && calls >= result.search.fingerings)
      assert.equal(result.muscles?.count, 39)
      assert.equal(result.muscles?.rate, 60)
      assert.ok(result.muscles.penalty > 0 && result.muscles.penalty < 3)
      assert.ok(assess({ ...result, muscles: undefined }).comfort > grade.comfort)
    })
  })

  test(mode + ' hand keeps the complete opening group when moving from little finger to thumb', () => {
    const direction = mode === 'right' ? 'descending' : 'ascending'
    const run = scaleScore({ key: 'C', tonic: 0, side: mode, direction, bpm: 80, octaves: 2 })
    const result = withMuscles(mj, xml, scoreMuscles => simulate(run, settings, undefined, { scoreMuscles }))
    assert.ok(assess(result).possible)
    assert.equal(result.quality.pairs.map(h => h?.finger).join(''), '543213214321321')
  })

  test(mode + ' hand handles a faster unmarked run and respects explicit finger edits', () => {
    const run = scaleScore({ key: 'C', tonic: 0, side: mode, direction: 'ascending', bpm: 160, octaves: 2 })
    run.name = 'Imported passage'
    withMuscles(mj, xml, scoreMuscles => {
      const result = simulate(run, settings, undefined, { scoreMuscles })
      assert.ok(assess(result).possible)
      assert.equal(result.quality.pairs.map(h => h?.finger).join(''), up)
      const finger = mode === 'right' ? 2 : 4
      const pins = { [run.notes[0].id]: { side: mode, finger } }
      const edit = simulateFingering(run, settings, pins, result, { scoreMuscles })
      assert.equal(edit.solution.assignments[0].finger, finger)
      assert.ok(edit.patternPenalty > 0)
      assert.ok(edit.muscles)
    })
  })
}

test('scale scoring stays out of polyphony, mixed staves, repeated notes and short fragments', () => {
  const notes = rightScale.notes.map(n => ({ ...n }))
  assert.ok(scaleRun(notes, defaults))
  assert.equal(scaleRun(notes, { ...defaults, lockStaffHands: false }), undefined)
  assert.equal(scaleRun(notes.slice(0, 8), defaults), undefined)
  assert.equal(scaleRun(notes.with(1, { ...notes[1], start: 0 }), defaults), undefined)
  assert.equal(scaleRun(notes.with(1, { ...notes[1], staff: 2 }), defaults), undefined)
  assert.equal(scaleRun(notes.with(1, { ...notes[1], pitch: notes[0].pitch }), defaults), undefined)
})
