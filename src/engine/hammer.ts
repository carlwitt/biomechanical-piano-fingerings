import { clamp } from './types.ts'

// Reduced grand action. Both key colours drive the same effective hammer
// travel per normalized stroke. These are tuning assumptions, in SI units.
const gravity = 9.81
// Goebl, Bresin & Galembo (2005), Table I, Steinway pressed touch.
// Use launch speed as a proxy for peak hammer speed. Convert the fitted
// time to an effective ballistic distance. Freeze distance outside the
// calibration band so slow hammers can still fall short.
function flightLoss(launch: number) {
  const v = clamp(launch, .5, 4)
  const seconds = .00163 * v ** -1.403
  return 2 * gravity * seconds * (v - .5 * gravity * seconds)
}
const drive = .05
const catchDrop = .001
const recovery = Math.sqrt(2 * catchDrop / gravity)

// Convert the planner's half-step boundaries to impact speeds once.
// Below the first anchor, interpolate down to barely reaching the string.
const thresholds = Array.from({ length: 115 }, (_, i) => {
  const v = drive / (.065 - (12.5 + i) * .0004)
  return Math.sqrt(v * v - flightLoss(v))
})
function midiVelocity(speed: number) {
  if (speed < thresholds[0]) return Math.round(1 + 11.5 * speed / thresholds[0])
  let lo = 0, hi = thresholds.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (speed < thresholds[mid]) hi = mid
    else lo = mid + 1
  }
  return 12 + lo
}

export function escapeHammer(time: number, normalizedSpeed: number) {
  const launch = drive * normalizedSpeed
  const flight = flightLoss(launch)
  const square = launch * launch - flight
  if (square <= 0) {
    // A missed hammer must fall back through let-off before it can reset.
    return { ready: time + 2 * launch / gravity }
  }
  const impact = Math.sqrt(square)
  const start = time + flight / (gravity * (launch + impact))
  return { ready: start + recovery, impact, start, velocity: midiVelocity(impact) }
}
