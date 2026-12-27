import { readFileSync } from 'node:fs'
import { choicesOf, simulateFingering } from '../src/engine/ergonomics.ts'
import { scoreBook } from '../src/engine/book.ts'
import { collisions, keyBodiesOf } from '../src/engine/collisions.ts'
import { Rig } from '../src/engine/hand.ts'
import { Keyboard } from '../src/engine/keyboard.ts'
import { HZ, padsOf } from '../src/engine/motion.ts'
import { muscleFeedback, stressRequest, type MuscleFeedback } from '../src/engine/mujoco.ts'
import { readMusicXML } from '../src/engine/musicxml.ts'
import { simulate } from '../src/engine/simulate.ts'
import { defaults, mix } from '../src/engine/types.ts'

function measure({ frames, starts, selected, muscles, issues, joints }: MuscleFeedback) {
  const board = new Keyboard(), rig = new Rig('left', 1)
  let overlapMm = 0
  const start = frames[0].time, end = frames.at(-1)!.time
  let worst
  for (let i = Math.ceil(start * HZ); i / HZ <= end; i++) {
    const f = (i / HZ - start) / (end - start) * (frames.length - 1), j = Math.floor(f)
    const a = frames[j], b = frames[Math.min(j + 1, frames.length - 1)]
    const pose = rig.pose(Float64Array.from(a.q, (v, k) => mix(v, b.q[k], f - j)))
    board.step(padsOf(pose), i / HZ, 1 / HZ, keyBodiesOf(pose))
    collisions([pose], board.depths, (a, b, mm) => {
      if (mm > overlapMm) {
        overlapMm = mm
        worst = { a, b, time: i / HZ }
      }
    })
  }
  const rms = (values: number[]) => Math.sqrt(values.reduce((s, x) => s + x*x, 0) / values.length)
  const passive = frames.flatMap(f => f.passiveN)
  const peak = passive.indexOf(Math.max(...passive))
  const residuals = frames.flatMap(f => f.residualByJointNm.map(Math.abs))
  const worstJoint = residuals.indexOf(Math.max(...residuals)) % joints.length
  return {
    issues, selected, starts, overlapMm, worst, strikes: board.strikes,
    peakResidualNm: Math.max(...frames.map(f => f.residualNm)),
    worstJoint: joints[worstJoint],
    rmsActivation: rms(frames.flatMap(f => f.activation)),
    peakActivation: Math.max(...frames.flatMap(f => f.activation)),
    peakTensionN: Math.max(...frames.flatMap(f => f.tensionN)),
    peakPassiveN: passive[peak], peakMuscle: muscles[peak % muscles.length],
    peakTime: frames[Math.floor(peak / muscles.length)].time, rmsPassiveN: rms(passive),
  }
}

const book = scoreBook(readMusicXML(readFileSync('examples/clair-de-lune-claude-debussy.mxl'), 'Clair de lune'))
const bar = book.labels.indexOf('41')
const excerpt = book.excerpt({ first: bar, last: bar })
const opening = excerpt.notes.filter(n => n.staff === 2).slice(0, 3)
const score = { ...excerpt, notes: opening, pedal: [] }
const base = simulate(score)
if (opening.map(n => n.pitch).join() !== '54,61,64') throw Error('Unexpected bar 41 notes')
const candidates = [4, 5].map(first => {
  const pins = choicesOf(base)
  opening.forEach((n, i) => { pins[n.id] = { side: 'left', finger: [first, 2, 1][i] } })
  return simulateFingering(score, defaults, pins, base)
})

// Pair both candidates with each coarse path, including its key placements.
// Include the approach and release, but no other attacks.
for (const reference of candidates) {
  const placements = new Map(reference.solution.assignments.map(n => [n.id, n.target]))
  const requests = candidates.map(r => stressRequest(r, 'left', -.05, opening[2].end + .05, placements))
  const seed = candidates.indexOf(reference)
  for (const [i, request] of requests.entries()) {
    request.frames.forEach((f, j) => { f.q = requests[seed].frames[j].q })
    const result = measure(await muscleFeedback(request))
    console.log(JSON.stringify({ reference: seed + 4, first: i + 4, ...result }))
    const fit = result.starts[result.selected]
    if (!fit.converged || fit.errorMm > 1 || fit.penetrationMm > .01 || result.overlapMm ||
        result.strikes.length !== opening.length || result.strikes.some((s, j) =>
          s.pitch !== opening[j].pitch || s.finger !== [i + 4, 2, 1][j] ||
          Math.abs(s.start - opening[j].start) > 1 / HZ || Math.abs(s.end - opening[j].end) > 1 / HZ ||
          Math.abs(s.velocity - opening[j].velocity) > 2)) {
      console.error('Fit or keyboard replay failed; do not compare this trial.')
      process.exitCode = 1
    }
  }
}
