import { clamp, distance, sign } from './types.ts'
import type { Point, Side, Wrist } from './types.ts'
import { SHARP_FLAT_FRONT, travelAt } from './keyboard.ts'
import type { Key } from './keyboard.ts'

// A cheap coupled-link reach estimate for ranking beam-search proposals.
// The fitted points and angles never drive contact or the visible hand.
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
export const padRadius = (f: number, scale: number) => anatomy[f - 1][6] * scale
export const neutralX = (side: Side, f: number, scale: number) => sign(side) * anatomy[f - 1][7] * scale
export function baseJoint(w: Wrist, side: Side, f: number, scale: number): Point {
  const d = anatomy[f - 1]
  return { x: w.x + sign(side) * d[0] * scale, y: d[1] * scale, z: w.z + d[2] * scale }
}
// Tabulate the monotone reach of the three links for a coupled distal
// joint. Inverting it leaves yaw and a single rotation of the whole chain.
function tabulate(links: number[], i: number) {
  const coupling = i === 0 ? .8 : .62
  const maxBend = i === 0 ? 72 : 105
  const table = Array.from({ length: maxBend * 4 + 1 }, (_, step) => {
    const b = step * rad / 4
    const c = b * (1 + coupling)
    const forward = links[0] + links[1] * Math.cos(b) + links[2] * Math.cos(c)
    const drop = links[1] * Math.sin(b) + links[2] * Math.sin(c)
    return { reach: Math.hypot(forward, drop), angle: Math.atan2(drop, forward) }
  })
  return { table, coupling, links }
}
const tables = anatomy.map((d, i) => tabulate(d.slice(3, 6), i))
const profiles = new WeakMap<number[][], typeof tables>()
function reachTables(lengths: number[][]) {
  let profile = profiles.get(lengths)
  if (!profile) profiles.set(lengths, profile = lengths.map(tabulate))
  return profile
}

export interface Chain {
  points: Point[]
  yaw: number
  flex: number
  bend: number
  distal: number
  error: number
}

export function solveDigit(w: Wrist, side: Side, f: number, target: Point, scale: number, lengths?: number[][]): Chain {
  const base = baseJoint(w, side, f, scale)
  const d = anatomy[f - 1]
  const { table, coupling, links } = (lengths ? reachTables(lengths) : tables)[f - 1]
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
    const len = links[i] * scale
    const run = len * Math.cos(angle)
    points.push({ x: start.x + sign(side) * run * Math.sin(yaw),
      y: start.y - len * Math.sin(angle), z: start.z - run * Math.cos(yaw) })
  }
  return { points, yaw: yaw / rad, flex: flex / rad, bend: bend / rad, distal: distal / rad,
    error: distance(points[3], target) }
}

// Place the pad on the playable length of the key. Wide intervals favor
// the near edge to leave extra room for abduction.
export function pressTarget(w: Wrist, side: Side, f: number, k: Key, scale: number, lengths?: number[][]): Point {
  const root = baseJoint(w, side, f, scale)
  const radius = padRadius(f, scale)
  const deviation = k.x - w.x - neutralX(side, f, scale)
  const margin = k.black ? 1.5 : 5
  const x = k.x - clamp(deviation * .25, -margin, margin)
  const lateral = x - root.x
  const ratio = lengths ? reachTables(lengths)[f - 1].table[0].reach / tables[f - 1].table[0].reach : 1
  const ideal = [86, 72, 79, 74, 59][f - 1] * scale * ratio
  const drop = root.y - k.top - radius + k.dip
  const run = Math.sqrt(Math.max((24 * scale) ** 2, ideal * ideal - lateral * lateral - drop * drop))
  const yawLimit = anatomy[f - 1][lateral * sign(side) < 0 ? 8 : 9]
  const minRun = Math.abs(lateral / Math.tan(yawLimit * rad))
  const z = clamp(root.z - Math.max(minRun, run), k.black || w.z < -15 ? -115 : -43, k.black ? SHARP_FLAT_FRONT : -11)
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
