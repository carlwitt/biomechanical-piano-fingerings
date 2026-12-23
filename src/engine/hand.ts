import { clamp, distance, sign, smooth } from './types.ts'
import type { Point, Side, Wrist } from './types.ts'
import { travelAt } from './keyboard.ts'
import type { Key } from './keyboard.ts'

// Local right-hand coordinates, mirrored for the left. The wrist frame's
// x,z origin is under the knuckle arch. Digit indices run from thumb (1) to little (5).
const rad = Math.PI / 180
const anatomy = [
  // base x/y/z, link lengths, pad radius, relaxed tip x, yaw limits
  [-23, 31, 44, 42, 31, 22, 8.6, -55, -66,  14], // thumb: CMC, MCP, IP
  [-28, 48,  1, 43, 25, 17, 7.3, -26, -36,  29],
  [ -8, 51, -3, 46, 28, 18, 7.6,  -3, -28,  29],
  [ 12, 49,  0, 43, 26, 17, 7.1,  20, -26,  32],
  [ 31, 43, 10, 34, 20, 15, 6.4,  44, -22,  55],
]
export const neutralYaw = (f: number) => [-24, -2, 4, 8, 16][f - 1]
export function yawLimit(f: number, direction: number) {
  return anatomy[f - 1][direction < 0 ? 8 : 9]
}
export const padRadius = (f: number, scale: number) => anatomy[f - 1][6] * scale
export const neutralX = (side: Side, f: number, scale: number) => sign(side) * anatomy[f - 1][7] * scale
export function baseJoint(w: Wrist, side: Side, f: number, scale: number): Point {
  const d = anatomy[f - 1]
  return { x: w.x + sign(side) * d[0] * scale, y: d[1] * scale, z: w.z + d[2] * scale }
}
export function lengths(f: number, scale: number) {
  return anatomy[f - 1].slice(3, 6).map(l => l * scale)
}

// Tabulate the monotone reach of the three links for a coupled distal
// joint. Inverting it leaves yaw and a single rotation of the whole chain.
const tables = anatomy.map((d, i) => {
  const coupling = i === 0 ? .8 : .62
  const maxBend = i === 0 ? 72 : 105
  const table = Array.from({ length: maxBend * 4 + 1 }, (_, step) => {
    const b = step * rad / 4
    const c = b * (1 + coupling)
    const forward = d[3] + d[4] * Math.cos(b) + d[5] * Math.cos(c)
    const drop = d[4] * Math.sin(b) + d[5] * Math.sin(c)
    return { reach: Math.hypot(forward, drop), angle: Math.atan2(drop, forward) }
  })
  return { table, coupling }
})

export interface Chain {
  points: Point[]
  yaw: number
  flex: number
  bend: number
  distal: number
  error: number
}

export function solveDigit(w: Wrist, side: Side, f: number, target: Point, scale: number): Chain {
  const base = baseJoint(w, side, f, scale)
  const d = anatomy[f - 1]
  const { table, coupling } = tables[f - 1]
  const dx = (target.x - base.x) * sign(side)
  const dz = base.z - target.z
  const yaw = clamp(Math.atan2(dx, dz), d[8] * rad, d[9] * rad)
  const forward = Math.max(0, dx * Math.sin(yaw) + dz * Math.cos(yaw))
  const down = base.y - target.y
  const reach = Math.hypot(forward, down) / scale
  let lo = 0, hi = table.length - 1
  while (hi > lo + 1) {
    const mid = (lo + hi) >> 1
    if (table[mid].reach > reach) lo = mid
    else hi = mid
  }
  const a = table[lo], b = table[hi]
  const fraction = clamp((a.reach - reach) / (a.reach - b.reach), 0, 1)
  const bend = (lo + fraction) * rad / 4
  const distal = bend * coupling
  const flex = clamp(Math.atan2(down, forward) - (a.angle + fraction * (b.angle - a.angle)), -34 * rad, 90 * rad)
  const points = [base]
  for (const [i, angle] of [flex, flex + bend, flex + bend + distal].entries()) {
    const start = points[i]
    const len = d[3 + i] * scale
    const run = len * Math.cos(angle)
    points.push({ x: start.x + sign(side) * run * Math.sin(yaw),
      y: start.y - len * Math.sin(angle), z: start.z - run * Math.cos(yaw) })
  }
  // The thumb bends in an opposed plane. Rotate its intermediate
  // joints about the base-to-tip chord, preserving link lengths, bend
  // angles and the solved pad trajectory.
  if (f === 1) {
    const tip = points[3], span = distance(base, tip)
    const x = (tip.x - base.x) / span, y = (tip.y - base.y) / span, z = (tip.z - base.z) / span
    // Let the thumb roll toward vertical as it settles onto a key.
    const opposition = (42 - 14 * smooth((17 + d[6] * scale - tip.y) / 17)) * rad
    const c = Math.cos(opposition), s = -sign(side) * Math.sin(opposition)
    for (let j = 1; j <= 2; j++) {
      const px = points[j].x - base.x, py = points[j].y - base.y, pz = points[j].z - base.z
      const dot = (px*x + py*y + pz*z) * (1 - c)
      points[j] = {
        x: base.x + px*c + (y*pz - z*py)*s + dot*x,
        y: base.y + py*c + (z*px - x*pz)*s + dot*y,
        z: base.z + pz*c + (x*py - y*px)*s + dot*z,
      }
    }
  }
  return { points, yaw: yaw / rad, flex: flex / rad, bend: bend / rad, distal: distal / rad,
    error: distance(points[3], target) }
}

export function hover(w: Wrist, side: Side, f: number, scale: number): Point {
  return { x: w.x + neutralX(side, f, scale), y: 17 + padRadius(f, scale),
    z: w.z - [27, 51, 60, 53, 32][f - 1] * scale }
}

// Place the pad on the playable length of the key. Wide intervals favor
// the near edge to leave extra room for abduction.
export function pressTarget(w: Wrist, side: Side, f: number, k: Key, scale: number): Point {
  const root = baseJoint(w, side, f, scale)
  const radius = padRadius(f, scale)
  const deviation = k.x - w.x - neutralX(side, f, scale)
  const margin = k.black ? 1.5 : 5
  const x = k.x - clamp(deviation * .25, -margin, margin)
  const lateral = x - root.x
  const ideal = [86, 72, 79, 74, 59][f - 1] * scale
  const drop = root.y - k.top - radius + k.dip
  const run = Math.sqrt(Math.max((24 * scale) ** 2, ideal * ideal - lateral * lateral - drop * drop))
  const yawLimit = anatomy[f - 1][lateral * sign(side) < 0 ? 8 : 9]
  const minRun = Math.abs(lateral / Math.tan(yawLimit * rad))
  const z = clamp(root.z - Math.max(minRun, run), k.black || w.z < -15 ? -115 : -43, k.black ? -65 : -11)
  const contactX = !k.black && z <= -55 ? clamp(x, k.tailLeft + 3, k.tailRight - 3) : x
  return { x: contactX, y: k.top + radius - travelAt(k, z), z }
}

// Unitless pose regularizer. Error is in mm, angles in degrees. There
// is a steep penalty for assignments outside the constrained workspace.
export function postureCost(pose: Chain, f: number) {
  const thumb = f === 1
  return 32 * pose.error ** 2 +
    ((pose.yaw - neutralYaw(f)) / 23) ** 2 +
    ((pose.bend - (thumb ? 32 : 54)) / 54) ** 2 +
    ((pose.flex - (thumb ? 7 : 12)) / 50) ** 2
}
