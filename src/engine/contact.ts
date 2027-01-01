import { FRONT_MARGIN, keyFor, LENGTH, ON, PIVOT, resistanceN, SHARP_FRONT, surfaceAt, type Key, type Keyboard } from './keyboard.ts'
import { poseAt, type HandMotion } from './motion.ts'
import { clamp, type Strike } from './types.ts'

// Engineering assumptions for comparing attacks on the same virtual action.
// The effective mass and resistance are referred to the front of each key.
export const action = {
  resistanceN,
  massKg: 0.05,
  momentReferenceNm: 0.1,
  offsetMm: 4,
  directions: 16,
}

export function strikeForce(key: Key, z: number, stroke: number) {
  const dip = key.dip / 1000
  const speed = dip / stroke
  // Equivalent constant force doing the kinetic work up to the ON sensor.
  const atFront = action.resistanceN + (action.massKg * speed ** 2) / (2 * ON * dip)
  return (atFront * (key.front - PIVOT)) / (z - PIVOT)
}

// Distance to the footprint boundary, including the two re-entrant
// corners of a natural. Side contacts can have zero support margin.
export function edgeMargin(key: Key, x: number, z: number) {
  const front = Math.min(key.front - z, z + LENGTH)
  const width = key.width / 2 - Math.abs(x - key.x)
  const tail = Math.min(x - key.tailLeft, key.tailRight - x)
  if (key.black || z <= SHARP_FRONT) return Math.max(0, Math.min(front, tail))
  return Math.max(0, Math.min(front, width, Math.hypot(Math.max(tail, 0), z - SHARP_FRONT)))
}

export function contactStability(key: Key, x: number, z: number) {
  const marginMm = edgeMargin(key, x, z)
  // Deterministic placement sensitivity, not a probability of a missed note.
  let lost = 0
  for (let i = 0; i < action.directions; i++) {
    const theta = (2 * Math.PI * i) / action.directions
    if (surfaceAt(x + action.offsetMm * Math.cos(theta), z + action.offsetMm * Math.sin(theta)) !== key) lost++
  }
  return { marginMm, lostFraction: lost / action.directions }
}

type Contact = ReturnType<typeof contactStability> & { forceN: number; momentNm: number; driftMm: number; frontMarginMm: number }

export function contactLoads(board: Keyboard, motions: HandMotion[]) {
  const readings = new Map<Strike, Contact>()
  let forcePeakN = 0,
    momentPeakNm = 0,
    minMarginMm = Infinity,
    maxDriftMm = 0
  let rearRisk = 0
  let moment = 0,
    instability = 0,
    vulnerable = 0,
    nearFront = 0
  for (const [hit, { x, z, stroke, driftMm, frontMarginMm, rearZ }] of board.contacts) {
    const key = keyFor(hit.pitch)!
    const forceN = strikeForce(key, z, stroke)
    const stability = contactStability(key, x, z)
    let depth = -rearZ
    let momentNm = 0
    const motion = motions.find((m) => m.side === hit.side)
    if (motion && hit.finger > 0) {
      // Vertical reaction projected through the four anatomical hinge axes.
      // Report the largest absolute external joint moment in the striking digit.
      const pose = poseAt(motion, hit.start)
      const points = pose.chains[hit.finger - 1].points
      // A link can drive the key while the tip extends behind it.
      depth = Math.max(depth, -points[3].z)
      for (let j = 0; j < 4; j++) {
        const axis = pose.axes![6 + 4 * (hit.finger - 1) + j]
        const base = points[Math.max(0, j - 1)]
        const leverMm = axis.z * (x - base.x) - axis.x * (z - base.z)
        momentNm = Math.max(momentNm, (Math.abs(leverMm) * forceN) / 1000)
      }
    }
    // The last 30 mm before the fallboard offer little leverage. Score
    // each strike once, even if it stays deep for many replay frames.
    rearRisk += clamp((depth - (LENGTH - 30)) / 30, 0, 1) ** 2
    readings.set(hit, { ...stability, forceN, momentNm, driftMm, frontMarginMm })
    maxDriftMm = Math.max(maxDriftMm, driftMm)
    forcePeakN = Math.max(forcePeakN, forceN)
    momentPeakNm = Math.max(momentPeakNm, momentNm)
    minMarginMm = Math.min(minMarginMm, stability.marginMm)
    if (stability.lostFraction) vulnerable++
    moment += clamp(momentNm / action.momentReferenceNm, 0, 1) ** 2
    // Include a slide toward the lip after attack. Use the larger risk
    // so a strike close to the front is not charged twice for that edge.
    const shortfall = clamp(1 - frontMarginMm / FRONT_MARGIN, 0, 1)
    if (shortfall > 0) nearFront++
    instability += Math.max(stability.lostFraction, shortfall) ** 2
  }
  const count = Math.max(1, readings.size)
  // Small, bounded experimental deductions. Neither is a feasibility limit.
  const rearPenalty = 4 * Math.sqrt(rearRisk / count)
  const momentPenalty = 2 * Math.sqrt(moment / count)
  const stabilityPenalty = 2 * Math.sqrt(instability / count)
  return {
    readings,
    summary: {
      forcePeakN,
      momentPeakNm,
      maxDriftMm,
      minMarginMm: readings.size ? minMarginMm : null,
      vulnerable,
      nearFront,
      momentPenalty,
      stabilityPenalty,
      rearPenalty,
      penalty: momentPenalty + stabilityPenalty + rearPenalty,
    },
  }
}
