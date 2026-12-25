import { keyFor, ON, strokeTime } from './keyboard.ts'
import { clamp, sign, type Fingering, type Point } from './types.ts'

export const MIN_HOLD = 0.036
export const TRANSFER_REFERENCE = 20 // m/s², an engineering scale
export const TRANSFER_WINDOW = 0.12 // seconds

// Time to clear the previous key before the next pad lands, in seconds.
// The planner and the motion generator must agree about which pairs can
// remain in contact at the same time.
export function clearanceTime(from: Fingering, to: Fingering) {
  const dx = keyFor(to.pitch)!.x - keyFor(from.pitch)!.x
  const step = to.finger - from.finger
  if (!step) return Math.abs(dx) < 1 ? 0.012 : Math.max(0.092, Math.sqrt(Math.abs(dx) * 0.00013))
  const gap = dx * sign(from.side) * Math.sign(step)
  const thumb = Math.min(from.finger, to.finger) === 1
  const limit = thumb ? 78 + 19 * Math.abs(step) : 23 + 18 * Math.abs(step)
  if (gap > limit + 5 || (gap < 0 && (!thumb || gap < -10)))
    return clamp(gap < 0 ? 0.052 + 0.00044 * Math.abs(gap) : 0.00043 * gap, 0.022, 0.12)
  return 0
}

// The flexion axis is normal to the plane in which the joint bends.
// In the reach model only the keyboard frame is available.
export function directionalSquared(x: number, y: number, z: number, axis?: Point) {
  const across = axis ? x * axis.x + y * axis.y + z * axis.z : x
  return 0.25 * (x * x + y * y + z * z) + 0.75 * across * across
}

type Contact = { start: number; end?: number; target: Point }

// Predict demand while the beam is searching, before we have a rig trajectory.
// A smooth rest-to-rest reach with profile 10s³ − 15s⁴ + 6s⁵ peaks at
// (10/√3) D/T². The distinct-path search budgets the requested hold.
// Keep a permissive approach for paths needing a shortened or pedalled release.
export function transferCost(from: Contact, to: Contact & { velocity: number }, preserveHold = true) {
  const a = from.target,
    b = to.target
  const contact = to.start - ON * strokeTime(to.velocity)
  const lift = Math.max(from.start + MIN_HOLD, preserveHold ? from.end ?? 0 : 0)
  const duration = Math.max(0.01, contact - lift)
  const distanceSquared = directionalSquared(b.x - a.x, b.y - a.y, b.z - a.z) / 1e6
  const peakSquared = ((100 / 3) * distanceSquared) / duration ** 4
  // Steep near the reference, soft saturation to keep even fast reaches
  // available and cheaper than dropping an attack.
  // The fourth-power burst term alone barely separates moderate reaches.
  // On the hold-aware beam also integrate squared acceleration relative
  // to a 4 m/s² planning scale. Preserve the old permissive proposal.
  const sustained = preserveHold && from.end != null ? peakSquared / 4 ** 2 : 0
  const effort = sustained + (peakSquared / TRANSFER_REFERENCE ** 2) ** 2
  return (80 * effort) / (80 + effort)
}

// Keep propulsion and braking in the same short window. Squaring before
// averaging avoids cancelling accelerations in opposite directions.
export class TransferLoad {
  private readonly history: Float64Array
  private readonly sums: Float64Array
  private readonly width: number
  constructor(rate: number, parts: number) {
    this.width = Math.max(1, Math.round(TRANSFER_WINDOW * rate))
    this.sums = new Float64Array(parts)
    this.history = new Float64Array(parts * this.width)
  }
  sample(frame: number, part: number, squared: number) {
    const index = part * this.width + (frame % this.width)
    this.sums[part] += squared - this.history[index]
    this.history[index] = squared
    const energy = Math.max(0, this.sums[part]) / Math.min(frame + 1, this.width)
    return Math.round((100 * energy) / (TRANSFER_REFERENCE ** 2 + energy))
  }
}
