import { hover, solveDigit, padRadius, yawLimit } from './hand.ts'
import type { Chain } from './hand.ts'
import { keyFor, OFF, ON, RELEASE, strokeTime, travelAt } from './keyboard.ts'
import type { Pad } from './keyboard.ts'
import { mix, sign, smooth } from './types.ts'
import type { Point, Side, Wrist, Fingering } from './types.ts'
import type { Plan, Anchor } from './planner.ts'

interface Gesture {
  note: Fingering
  contact: number
  lift: number
  stroke: number
  surface: number
  travel: number
}
export interface HandMotion {
  side: Side
  scale: number
  anchors: Anchor[]
  opposite: Anchor[]
  tracks: Gesture[][]
}
export interface HandPose {
  side: Side
  wrist: Wrist
  scale: number
  chains: Chain[]
}

export function motionFor(plan: Plan, side: Side, scale: number): HandMotion | undefined {
  const anchors = plan.anchors[side]
  if (!anchors.length) return
  // Reserve a return interval on the physical key even when a different
  // finger or the other hand takes the repeated note.
  const nextTouches = new Map<number, number>()
  const maxLifts = new Map<number, number>()
  for (let i = plan.assignments.length - 1; i >= 0; i--) {
    const n = plan.assignments[i]
    const next = nextTouches.get(n.pitch)
    if (next != null) maxLifts.set(n.id, next - .006)
    nextTouches.set(n.pitch, n.start - ON * strokeTime(n.velocity))
  }
  const tracks: Gesture[][] = Array.from({ length: 5 }, () => [])
  for (const n of plan.assignments) {
    if (n.side !== side) continue
    const k = keyFor(n.pitch)!
    const stroke = strokeTime(n.velocity)
    const contact = n.start - ON * stroke
    const track = tracks[n.finger - 1]
    const prev = track.at(-1)
    if (prev) prev.lift = Math.min(prev.lift, contact - (prev.note.pitch === n.pitch ? .006 : .033))
    track.push({ note: n, contact, lift: Math.min(maxLifts.get(n.id) ?? Infinity, Math.max(n.start + .014, n.end + OFF * RELEASE)),
      stroke, surface: k.top + padRadius(n.finger, scale), travel: travelAt(k, n.target.z) })
  }
  return { side, scale, anchors, tracks, opposite: plan.anchors[side === 'left' ? 'right' : 'left'] }
}

function upperBound<T>(array: T[], t: number, when: (element: T) => number) {
  let lo = 0, hi = array.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (when(array[mid]) <= t) lo = mid + 1
    else hi = mid
  }
  return lo
}

function smoothStep(t: number) {
  t = Math.max(0, Math.min(1, t))
  return t * t * t * (10 + t * (-15 + 6 * t))
}

function wristAt(anchors: Anchor[], t: number): Wrist {
  const index = upperBound(anchors, t + .045, a => a.time)
  if (index === 0) return anchors[0]
  if (index === anchors.length) return anchors[index - 1]
  const a = anchors[index - 1], b = anchors[index]
  const end = b.time - .045
  const start = Math.max(a.time - .045, Math.min(end - .015, Math.max(a.time + .04, end - .10)))
  const f = smoothStep((t - start) / (end - start))
  return { x: mix(a.x, b.x, f), z: mix(a.z, b.z, f) }
}

function goal(a: Gesture | undefined, b: Gesture | undefined, t: number, rest: Point): Point {
  if (a && t <= a.lift) {
    const depth = Math.min(1, (t - a.contact) / a.stroke, (a.lift - t) / RELEASE)
    return { ...a.note.target, y: a.surface - depth * a.travel }
  }
  // Release vertically, move over the black keys and settle vertically.
  const gap = a && b ? Math.max(.001, b.contact - a.lift) : Infinity
  const up = Math.min(.038, gap * .28)
  const move = Math.min(.11, gap * .44)
  const blend = (g: Gesture | undefined, elapsed: number, origin: Point) => {
    if (!g || elapsed >= up + move) return origin
    const amount = smooth((elapsed - up) / move)
    return {
      x: mix(g.note.target.x, origin.x, amount),
      y: mix(g.surface, origin.y, smooth(elapsed / up)),
      z: mix(g.note.target.z, origin.z, amount),
    }
  }
  const between = blend(a, a ? t - a.lift : Infinity, rest)
  return blend(b, b ? b.contact - t : Infinity, between)
}

// A raised finger can swing aside while its neighbor plays. Project the
// lateral angles toward finger order, distributing the adjustment between
// the free digits. No point at or below the tops of the sharps can swing.
function separate(chains: Chain[], side: Side, scale: number, restTimes: number[], wrist: Wrist) {
  const yaw = chains.map(c => c.yaw)
  const free = chains.map((c, i) => {
    const height = c.points[3].y - padRadius(i + 1, scale)
    return smooth(Math.min(restTimes[i] / .075, (height - 12) / 5))
  })
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 1; i < chains.length; i++) {
      const gap = i === 1 ? 18 : 0
      const violation = yaw[i - 1] + gap - yaw[i]
      if (violation <= 0) continue
      const amount = violation / Math.max(1, free[i - 1] + free[i])
      yaw[i - 1] = Math.max(yawLimit(i, -1), yaw[i - 1] - free[i - 1] * amount)
      yaw[i] = Math.min(yawLimit(i + 1, 1), yaw[i] + free[i] * amount)
    }
  }
  chains.forEach((chain, i) => {
    if (chain.yaw === yaw[i]) return
    const root = chain.points[0]
    const delta = sign(side) * (yaw[i] - chain.yaw) * Math.PI / 180
    const c = Math.cos(delta), s = Math.sin(delta)
    for (let j = 1; j <= 3; j++) {
      const p = chain.points[j], x = p.x - root.x, z = p.z - root.z
      p.x = root.x + x*c - z*s
      p.z = root.z + x*s + z*c
    }
    chain.yaw = yaw[i]
  })
  for (let i = 0; i < chains.length; i++) {
    if (restTimes[i] < .075) continue
    const chain = chains[i]
    const lift = 16 * smooth(Math.min(restTimes[i] / .16, 1))
    if (!lift) continue
    const tip = chain.points[3]
    chains[i] = solveDigit(wrist, side, i + 1, { ...tip, y: tip.y + lift }, scale)
  }
}

export function poseAt(motion: HandMotion, t: number): HandPose {
  const { side, scale, tracks, anchors } = motion
  const wrist = { ...wristAt(anchors, t) }
  const steps = tracks.map(track => {
    const i = upperBound(track, t, g => g.contact)
    return { previous: track[i - 1], next: track[i] }
  })
  const restTimes = steps.map(({ previous, next }) =>
    Math.min(t - (previous?.lift ?? -Infinity), (next?.contact ?? Infinity) - t))
  // Move an idle hand clear of the other thumb. Fade the correction
  // out before the next approach so a held pad stays on its target.
  if (motion.opposite.length) {
    const gap = sign(side) * (wrist.x - wristAt(motion.opposite, t).x)
    const clearance = 160 * scale - gap
    if (clearance > 0) wrist.x += sign(side) * clearance * smooth(Math.min(...restTimes) / .14)
  }
  const chains = steps.map(({ previous, next }, i) => {
    const rest = hover(wrist, side, i + 1, scale)
    const target = goal(previous, next, t, rest)
    const pose = solveDigit(wrist, side, i + 1, target, scale)
    // Let go if the wrist is leaving a held note's workspace. Retract
    // before the pad can skid onto an adjacent key.
    const tip = pose.points[3]
    const slip = Math.max(Math.hypot(tip.x - target.x, tip.z - target.z), target.y - tip.y)
    const clearance = padRadius(i + 1, scale) + 16
    if (slip > 1) {
      const lift = smooth((slip - 1) / 5)
      const retract = smooth((slip - 5) / 8)
      return solveDigit(wrist, side, i + 1, {
        x: mix(target.x, rest.x, retract),
        y: mix(target.y, clearance, lift),
        z: mix(target.z, rest.z, retract),
      }, scale)
    }
    return pose
  })
  separate(chains, side, scale, restTimes, wrist)
  return { side, wrist, scale, chains }
}

export function padsOf(pose: HandPose): Pad[] {
  return pose.chains.map((chain, i) => ({
    side: pose.side, finger: i + 1, point: chain.points[3], radius: padRadius(i + 1, pose.scale),
  }))
}

