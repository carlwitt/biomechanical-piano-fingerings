import { PARTS, PALM, WRIST } from './collisions.ts'
import { DOF, limits } from './hand.ts'
import { HZ, type HandMotion } from './motion.ts'
import { accelerationLimit, bounds, angularLimit } from './refine.ts'
import { STRIDE, valueAt, type Measures } from './stress.ts'

// Validate the final replay independently of the optimizer's stopping rules.
// A failed solution remains inspectable and keeps all real keyboard strikes.
export function validate(data: Measures, motions: HandMotion[], attacksMatched: boolean, armReachable = true,
  contact = { unintended: 0, unsupported: 0, shallow: 0, nail: 0, thumbNail: 0, crossingNail: 0 },
  changesPassed = true) {
  const peak = () => ({ value: 0, part: 0, frame: 0 })
  const peaks = { digit: peak(), palm: peak(), wrist: peak() }
  let collisionFrames = 0,
    maxCollision = 0,
    accelerationFrames = 0,
    invalidCoordinates = 0
  const angular = { finger: 0, wrist: 0, fingerLimit: angularLimit(6), wristLimit: angularLimit(3) }
  let angularViolations = 0
  for (const { frames, firstFrame } of motions) {
    if (!frames) {
      invalidCoordinates++
      continue
    }
    for (let i = 0; i < frames.length; i++) {
      const k = i % DOF,
        value = frames[i]
      if (!Number.isFinite(value)) invalidCoordinates++
      else if (k >= 3 && k < 26) {
        const [low, high] = limits[k - 3]
        if (value < low - 1e-8 || value > high + 1e-8) invalidCoordinates++
      }
      const f = (i - k) / DOF + firstFrame!
      if (k >= 3 && f >= 0 && f < data.angle.length / STRIDE) {
        const a = Math.abs(frames[i - DOF] + frames[i + DOF] - 2 * value) * HZ ** 2
        if (k < 6 || k === 26) angular.wrist = Math.max(angular.wrist, a)
        else angular.finger = Math.max(angular.finger, a)
        if (!Number.isFinite(a) || a > angularLimit(k)) angularViolations++
      }
    }
  }
  for (let f = 0; f < data.collision.length / STRIDE; f++) {
    let collision = data.armCollision[f] > 0,
      fast = false
    maxCollision = Math.max(maxCollision, data.armCollision[f] / 100)
    for (let i = 0; i < STRIDE; i++) {
      const mm = valueAt(data, 'collision', f, i)
      if (mm > 0) collision = true
      maxCollision = Math.max(maxCollision, mm)
      const a = valueAt(data, 'acceleration', f, i)
      if (!Number.isFinite(a) || a > accelerationLimit(i)) fast = true
      const part = i % PARTS
      const p = part === WRIST ? peaks.wrist : part === PALM ? peaks.palm : peaks.digit
      if (a > p.value) {
        p.value = a
        p.frame = f
        p.part = i
      }
    }
    if (fast) accelerationFrames++
    if (collision) collisionFrames++
  }
  const motionPassed = armReachable && !(collisionFrames || accelerationFrames || angularViolations || invalidCoordinates)
  const contactPassed = !contact.unintended && !contact.unsupported && !contact.shallow && !contact.nail
  return {
    contactPassed,
    motionPassed,
    armReachable,
    attacksMatched,
    changesPassed,
    contact,
    // Keep motion and attack feasibility distinct from surface quality.
    // The report shows both, including for the best available fallback.
    passed: motionPassed && attacksMatched && changesPassed,
    collisionFree: !collisionFrames,
    accelerationBounded: !accelerationFrames && !angularViolations,
    angular,
    angularViolations,
    invalidCoordinates,
    collisionFrames,
    maxCollision,
    accelerationFrames,
    peaks,
    bounds,
    maxAcceleration: Math.max(peaks.digit.value, peaks.palm.value, peaks.wrist.value),
  }
}
