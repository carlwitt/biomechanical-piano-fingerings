import { musicalClock } from './grid.ts'
import { thumbNailPenalty } from './contact-audit.ts'
import { PARTS } from './collisions.ts'
import { accelerationLimit } from './refine.ts'
import { STRIDE } from './stress.ts'
import type { Result } from './simulate.ts'
import { pitchName, requiredHand, type FingeringMap } from './types.ts'

export function choicesOf(result: Result): FingeringMap {
  return Object.fromEntries(result.solution.assignments.map((n) => [n.id, { side: n.side, finger: n.finger,
    ...(n.substitution && { substitution: n.substitution }) }]))
}

// This score is a reproducible relative comparison, without a medical
// interpretation. Feasibility always takes precedence over comfort.
export function assess(r: Result) {
  const planned = choicesOf(r)
  const exceptions = new Map(r.solution.assignments.filter(n => n.handPin).map(n => [n.id, n.handPin]))
  let wrong = 0
  let wrongHand = 0
  let missedChanges = 0
  const failed: number[] = []
  r.quality.pairs.forEach((hit, i) => {
    const n = r.score.notes[i],
      goal = planned[n.id]
    const hand = exceptions.get(n.id) ?? requiredHand(n, r.settings)
    if (hand && hit && hit.side !== hand) {
      wrongHand++
      failed.push(n.id)
    } else if (!hit || !goal || goal.finger !== hit.finger || goal.side !== hit.side) {
      failed.push(n.id)
      if (hit) wrong++
    } else if (goal.substitution && hit.substitution !== goal.substitution) {
      failed.push(n.id)
      missedChanges++
    }
  })
  const errors: string[] = []
  const missed = r.score.notes.length - r.quality.matched
  if (missed) errors.push(missed + ' missed')
  if (r.quality.extra.length) errors.push(r.quality.extra.length + ' extra')
  if (wrong) errors.push(wrong + ' wrong finger')
  if (wrongHand) errors.push(wrongHand + ' wrong hand')
  if (missedChanges) errors.push(missedChanges + ' failed finger substitution')
  if (!r.body.summary.reachable) errors.push('arm reach exceeded')
  if (!r.viability.collisionFree) errors.push('collision')
  if (!r.viability.accelerationBounded) errors.push('acceleration over limit')
  if (r.viability.invalidCoordinates) errors.push('joint outside range')
  const first = r.score.notes.find((n) => n.id === failed[0]) ?? r.quality.extra[0]
  if (first) errors.push(pitchName(first.pitch) + ' · ' + musicalClock(r.score).label(first.start))
  const load = motionLoad(r)
  const contactPenalty = r.contacts.summary.penalty
  const penalties = contactPenalty + r.body.summary.penalty + r.patternPenalty + r.legatoPenalty +
    (r.muscles?.penalty ?? 0) + thumbNailPenalty(r.viability.contact.thumbNail)
  const handComfort = Math.max(0, Math.round(10 * (100 * (1 - load) - penalties)) / 10)
  const pedalPenalty = r.pedaling.penalty
  return {
    failed,
    // Keep an ordering for playable fallback paths when every candidate
    // violates the stricter surface-contact requirements.
    possible: r.viability.passed && !errors.length,
    contactPassed: r.viability.contactPassed,
    reason: errors.join(' · '),
    sharedShortfallMs: r.quality.sharedShortfallMs,
    fidelityError: r.quality.fidelityError,
    fingerChangePenalty: r.fingerChangePenalty,
    contactPenalty,
    handComfort,
    pedalPenalty,
    comfort: Math.max(0, Math.round(10 * (handComfort - pedalPenalty)) / 10),
  }
}

// Keep early releases inspectable. When choosing the best feasible replay,
// honor the longer voice before comparing hand and pedal load.
type Grade = Omit<ReturnType<typeof assess>, 'contactPassed'> & { contactPassed?: boolean }
// Preserve the raw MIDI error for reporting. One avoidable exchange per
// transition with a repeated key costs one unit when ranking replays.
function performanceCost(grade: Grade) {
  return grade.fidelityError + grade.fingerChangePenalty
}
export function compareGrades(a: Grade, b: Grade) {
  return (
    Number(b.possible) - Number(a.possible) ||
    (a.possible && b.possible ? a.sharedShortfallMs - b.sharedShortfallMs ||
      Number(!!b.contactPassed) - Number(!!a.contactPassed) ||
      performanceCost(a) - performanceCost(b) || b.comfort - a.comfort : 0)
  )
}

export function motionLoad(r: Result, start = 0, end = Infinity) {
  const d = r.measures
  let stretch = 0,
    rotation = 0,
    acceleration = 0,
    transfer = 0,
    count = 0
  const frames = d.angle.length / STRIDE
  for (let f = Math.max(0, start); f < Math.min(end, frames); f++) {
    for (const m of r.motions) {
      const offset = f * STRIDE + (m.side === 'right' ? PARTS : 0)
      let s = 0,
        a = 0,
        t = 0,
        w = 0
      for (let j = 0; j < PARTS; j++) {
        s = Math.max(s, d.stretch[offset + j] / 100)
        w = Math.max(w, d.rotation[offset + j] / 100)
        a = Math.max(a, d.acceleration[offset + j] / accelerationLimit(j))
        t = Math.max(t, d.transfer[offset + j] / 100)
      }
      stretch += s * s
      rotation += w * w
      acceleration += a * a
      // Short high-load reaches should remain visible in a long performance.
      transfer += t ** 4
      count++
    }
  }
  const samples = Math.max(count, 1)
  // Give directional bursts twice the weight of each whole-take RMS.
  return (
    (Math.sqrt(stretch / samples) +
      Math.sqrt(rotation / samples) +
      Math.sqrt(acceleration / samples) +
      2 * (transfer / samples) ** 0.25) /
    5
  )
}
