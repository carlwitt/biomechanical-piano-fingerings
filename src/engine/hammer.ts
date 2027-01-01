import { clamp } from './types.ts'

// Reduced grand action. Both key colours drive the same effective hammer
// travel per normalized stroke. These are tuning assumptions, in SI units.
const gravity = 9.81
const gap = .0015
const drive = .05
const catchDrop = .001
const recovery = Math.sqrt(2 * catchDrop / gravity)
const loss = 2 * gravity * gap

// Reference impact speeds preserve the planner's ordinary dynamic range.
// Extend the soft end continuously down to barely reaching the string.
const softImpact = Math.sqrt((drive / .06) ** 2 - loss)
function midiVelocity(speed: number) {
  const value = speed < softImpact ? 1 + 11.5 * speed / softImpact
    : (.065 - drive / Math.sqrt(speed ** 2 + loss)) / .0004
  return clamp(Math.round(value), 1, 127)
}

export function escapeHammer(time: number, normalizedSpeed: number) {
  const launch = drive * normalizedSpeed
  const square = launch * launch - loss
  if (square <= 0) {
    // A missed hammer must fall back through let-off before it can reset.
    return { ready: time + 2 * launch / gravity }
  }
  const impact = Math.sqrt(square)
  const start = time + 2 * gap / (launch + impact)
  return { ready: start + recovery, impact, start, velocity: midiVelocity(impact) }
}
