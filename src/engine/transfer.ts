import { keyFor, ON, RELEASE, strokeTime } from './keyboard.ts'
import { clamp, sides, sign, type Note, type Point, type Strike } from './types.ts'

export const MIN_HOLD = 0.036
export const TRANSFER_REFERENCE = 20 // m/s², an engineering scale
export const TRANSFER_WINDOW = 0.12 // seconds

// Time to clear the previous key before the next pad lands, in seconds.
// The planner and the motion generator must agree about which pairs can
// remain in contact at the same time.
export function clearanceTime(from: Strike, to: Strike) {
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

export function groupAttacks<T extends Note>(notes: T[]) {
  const groups: T[][] = []
  for (const n of notes) {
    if (!keyFor(n.pitch)) continue
    const group = groups.at(-1)
    // A real reattack cannot be part of a chord on that same key.
    if (!group || n.start - group[0].start > .012 ||
      group.some(m => m.pitch === n.pitch && m.start !== n.start)) groups.push([n])
    else group.push(n)
  }
  return groups
}

// A connected handoff should let one pad support the arm until the next
// takes over. Fade the preference out over the incoming downstroke.
export function legatoCost(from: Strike, to: Strike, measuredGap = 0) {
  if (from.side !== to.side || from.pitch === to.pitch) return 0
  const rest = Math.max(0, to.start - from.end)
  const connected = Math.max(0, 1 - rest / (ON * strokeTime(to.velocity)))
  if (!connected) return 0
  const crossed = (to.pitch - from.pitch) * (to.finger - from.finger) * sign(to.side) < 0
  const thumbPass = Math.min(from.finger, to.finger) === 1 && Math.max(from.finger, to.finger) < 5
  // A stretch or a normal thumb pass can often recover some clearance
  // time. Reusing a finger or crossing long fingers leaves less freedom.
  const forced = from.finger === to.finger || (crossed && !thumbPass)
  const lead = clearanceTime(from, to) * (forced ? 1 : .5)
  return connected * (Math.max(lead, measuredGap - rest) / RELEASE) ** 2
}

// Same span estimate as the planner, in millimetres at unit hand scale.
export function spanLimit(a: number, b: number) {
  const step = Math.abs(a - b)
  return Math.min(a, b) === 1 ? 80 + 21 * step : 24 + 18 * step
}

// A rearticulated common tone can stay under its finger while the chord
// changes around it. Don't charge an exchange when that finger is needed
// elsewhere, would cross a neighbour or would exceed its estimated span.
export function fingerChanges(previous: Strike[], next: Strike[], scale: number) {
  let changes = 0
  for (const n of next) {
    const from = previous.find(p => p.pitch === n.pitch && p.side === n.side)
    if (!from || from.finger === n.finger) continue
    // Fast repetitions can benefit from alternating fingers. Fade in
    // the preference only when there is time to reset the same finger.
    const reset = clamp((n.start - from.start - .09) / .07, 0, 1)
    const connected = reset * clamp(1 - Math.max(0, n.start - from.end) / .16, 0, 1)
    if (!connected) continue
    const available = next.every(other => {
      if (n === other) return true
      const dx = keyFor(other.pitch)!.x - keyFor(n.pitch)!.x
      return dx * sign(n.side) * (other.finger - from.finger) > 0 &&
        Math.abs(dx) <= scale * spanLimit(from.finger, other.finger)
    })
    if (available) changes += connected
  }
  return changes
}

export function handoffs(notes: Note[], pairs: (Strike | null)[], scale: number) {
  const groups = groupAttacks(notes.flatMap((note, i) => {
    const hit = pairs[i]
    return hit ? [{ ...note, side: hit.side, finger: hit.finger, hit }] : []
  }))
  let loss = 0, count = 0, changes = 0, transitions = 0, supportGap = 0
  for (const side of sides) {
    let previous: typeof groups[number] = []
    for (const group of groups) {
      const hand = group.filter(n => n.side === side)
      if (!hand.length) continue
      if (previous.length === 1 && hand.length === 1) {
        const [from] = previous, [to] = hand
        const gap = to.hit.start - from.hit.end
        const cost = legatoCost(from, to, gap)
        // The estimate can penalize a stretch even with continuous support.
        // Track the actual excess release separately for interactive edits.
        if (cost > 0) supportGap = Math.max(supportGap, gap - Math.max(0, to.start - from.end))
        loss += cost
        count++
      }
      if (previous.some(p => hand.some(n => p.pitch === n.pitch))) {
        changes += fingerChanges(previous, hand, scale)
        transitions++
      }
      previous = hand.map(n => n.hit.substitution ? { ...n, finger: n.hit.substitution } : n)
    }
  }
  return {
    supportGap,
    legatoPenalty: Math.min(8, Math.sqrt(loss / Math.max(1, count))),
    fingerChangePenalty: changes / Math.max(1, transitions),
  }
}

export function legatoPenalty(notes: Note[], pairs: (Strike | null)[]) {
  return handoffs(notes, pairs, 1).legatoPenalty
}

// The flexion axis is normal to the plane in which the joint bends.
// In the reach model only the keyboard frame is available.
export function directionalSquared(x: number, y: number, z: number, axis?: Point) {
  const across = axis ? x * axis.x + y * axis.y + z * axis.z : x
  return 0.25 * (x * x + y * y + z * z) + 0.75 * across * across
}

type Contact = { pitch?: number; start: number; end?: number; target: Point }

// Predict demand while the beam is searching, before we have a rig trajectory.
// A smooth rest-to-rest reach with profile 10s³ − 15s⁴ + 6s⁵ peaks at
// (10/√3) D/T². The distinct-path search budgets the requested hold.
// Keep a permissive approach for paths needing a shortened or pedalled release.
export function transferCost(from: Contact, to: Contact & { velocity: number }, preserveHold = true) {
  // These are estimates of where the pad might land. On the same key
  // both strokes can use the same point. Charging for a change in the
  // estimated depth makes a reattack look like a high-speed reach.
  if (from.pitch != null && from.pitch === to.pitch) return 0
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
