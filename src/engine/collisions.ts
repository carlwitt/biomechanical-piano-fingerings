import { linkRadius, PARTS, vector } from './hand.ts'
import { capsuleContacts, restingCompression, surfaceHeightAt, travelAt, type Key, type KeyBody } from './keyboard.ts'
import { thumbOnSide, type HandPose } from './motion.ts'
import { clamp, sign } from './types.ts'
import type { Point, Side } from './types.ts'

export { PARTS }
export const PALM = 15,
  WRIST = 16
export const LEFT_FOREARM = -2, RIGHT_FOREARM = -3
export const armRadius = { elbow: 34, forearm: 32, wrist: 18, cuff: 20 }
type Forearm = { wrist: Point; elbow: Point }
export type Forearms = Partial<Record<Side, Forearm>>
export type Capsule = { region?: 'nail' | 'link'; id: number; a: Point; b: Point; r: number }
export type Pair = { s: number; t: number; x: number; y: number; z: number }
const pair: Pair = { s: 0, t: 0, x: 0, y: 0, z: 0 }

// Closest approach of two finite line segments. Save the two line
// parameters for the gradients of the separation constraint.
export function segmentDistance(a: Point, b: Point, c: Point, d: Point, out = pair) {
  const ux = b.x - a.x,
    uy = b.y - a.y,
    uz = b.z - a.z
  const vx = d.x - c.x,
    vy = d.y - c.y,
    vz = d.z - c.z
  const wx = a.x - c.x,
    wy = a.y - c.y,
    wz = a.z - c.z
  const uu = ux * ux + uy * uy + uz * uz,
    vv = vx * vx + vy * vy + vz * vz
  const uv = ux * vx + uy * vy + uz * vz
  const uw = ux * wx + uy * wy + uz * wz,
    vw = vx * wx + vy * wy + vz * wz
  const det = uu * vv - uv * uv
  let s = det > 1e-10 ? clamp((uv * vw - vv * uw) / det, 0, 1) : 0
  let t = vv ? (uv * s + vw) / vv : 0
  if (t <= 0 || t >= 1) {
    t = clamp(t, 0, 1)
    s = uu ? clamp((uv * t - uw) / uu, 0, 1) : 0
  }
  out.s = s
  out.t = t
  out.x = wx + ux * s - vx * t
  out.y = wy + uy * s - vy * t
  out.z = wz + uz * s - vz * t
  return Math.sqrt(out.x * out.x + out.y * out.y + out.z * out.z)
}

function sleeveRadius(u: number) {
  return Math.max(armRadius.cuff, armRadius.wrist + (armRadius.forearm - armRadius.wrist) * Math.min(1, u))
}

// With nearly parallel sleeves the closest centerlines can be at the
// cuffs while the wider elbow ends overlap. Test both ends separately.
const endPair: Pair = { ...pair }
export function forearmGap(left: Forearm, right: Forearm, out = pair) {
  const d = segmentDistance(left.wrist, left.elbow, right.wrist, right.elbow, out)
  let gap = d - sleeveRadius(out.s) - sleeveRadius(out.t)
  const joint = armRadius.elbow
  if (d >= 2 * joint) return gap
  const a = segmentDistance(left.elbow, left.elbow, right.wrist, right.elbow, endPair)
  const leftGap = a - joint - (endPair.t === 1 ? joint : sleeveRadius(endPair.t))
  if (leftGap < gap) {
    gap = leftGap
    endPair.s = 1
    Object.assign(out, endPair)
  }
  const b = segmentDistance(left.wrist, left.elbow, right.elbow, right.elbow, endPair)
  const rightGap = b - joint - (endPair.s === 1 ? joint : sleeveRadius(endPair.s))
  if (rightGap < gap) {
    gap = rightGap
    endPair.t = 1
    Object.assign(out, endPair)
  }
  return gap
}

// Enclose the tapered sleeve and cuff using the widest cross-section
// reachable by each hand capsule, including its rounded ends.
export function forearmContacts(
  bodies: Capsule[], arms: Forearms, margin: number,
  visit: (body: Capsule, contact: Pair, distance: number, overlap: number) => void,
) {
  const joint = armRadius.elbow
  for (const b of bodies) {
    const arm = b.id < PARTS ? arms.right : arms.left
    if (!arm) continue
    const { wrist, elbow } = arm
    const reach = b.r + margin
    const bound = joint + reach
    if (Math.min(b.a.x, b.b.x) > Math.max(wrist.x, elbow.x) + bound ||
        Math.max(b.a.x, b.b.x) < Math.min(wrist.x, elbow.x) - bound ||
        Math.max(b.a.z, b.b.z) < Math.min(wrist.z, elbow.z) - bound) continue
    const d = segmentDistance(b.a, b.b, wrist, elbow)
    if (d >= bound) continue
    const dx = elbow.x - wrist.x, dy = elbow.y - wrist.y, dz = elbow.z - wrist.z
    const length = Math.hypot(dx, dy, dz)
    const along = (p: Point) => (p.x - wrist.x) * dx + (p.y - wrist.y) * dy + (p.z - wrist.z) * dz
    const far = (Math.max(along(b.a), along(b.b)) / length + reach) / length
    const radius = sleeveRadius(far)
    if (d < radius + reach) visit(b, pair, d, radius + reach - d)
    if (far * length > length - joint) {
      const dist = segmentDistance(b.a, b.b, elbow, elbow)
      if (dist < joint + reach) {
        pair.t = 1
        visit(b, pair, dist, joint + reach - dist)
      }
    }
  }
}

// The rigid capsules supplied by MyoHand overlap at the soft webbing.
// Fit widths to the fixed knuckle gaps, using the same radii for rendering.
export const radius = (i: number, j: number, scale: number) =>
  Math.min(linkRadius(i + 1, j, scale), (i && j < 2 ? 7.35 : 10) * scale)
export const palmLines = [
  [-12, 0, -13, -6, 6, -71, 12],
  [3, 0, -13, 10, 10, -69, 12],
  [17, 0, -13, 24, 9, -65, 12],
  [27, 0, -13, 34, 5, -56, 10],
  [-16, 0, 2, 16, 0, 2, 14],
]
export function palmPoint(p: Point, pose: HandPose, line: number[], offset: number) {
  const w = pose.wrist,
    m = pose.palm,
    scale = pose.scale
  const x = line[offset],
    y = line[offset + 1],
    z = line[offset + 2]
  p.x = w.x + scale * (m ? m[0] * x + m[1] * y + m[2] * z : sign(pose.side) * (x - 18))
  p.y = (w.y ?? 48 * scale) + scale * (m ? m[3] * x + m[4] * y + m[5] * z : y)
  p.z = w.z + scale * (m ? m[6] * x + m[7] * y + m[8] * z : z + 78)
}
export function bodiesFor(pose: HandPose) {
  const bodies: Capsule[] = []
  const base = pose.side === 'left' ? 0 : PARTS
  for (let i = 0; i < 5; i++) {
    const p = pose.chains[i].points
    for (let j = 0; j < 3; j++)
      bodies.push({ id: base + i * 3 + j, a: p[j], b: p[j + 1], r: radius(i, j, pose.scale) })
  }
  for (const line of palmLines) {
    const a = vector(),
      b = vector()
    palmPoint(a, pose, line, 0)
    palmPoint(b, pose, line, 3)
    bodies.push({ id: base + (line[2] > 0 ? WRIST : PALM), a, b, r: line[6] * pose.scale })
  }
  return bodies
}

// Taper the last link into the soft pad. Keep the full pad radius at the tip.
export const shaftRatio = .72
export const nailRatio = .43
export function fingertipBodies(bodies: Capsule[], native: Capsule[]) {
  const nails = new Map<number, Capsule>()
  for (const link of native) if (link.a === link.b) nails.set(link.id, link)
  const result: Capsule[] = []
  for (const body of bodies) {
    const local = body.id % PARTS
    if (local >= PALM || local % 3 !== 2) {
      result.push(body)
      continue
    }
    result.push({ ...body, r: body.r * shaftRatio }, { ...body, a: body.b })
    const nail = nails.get(body.id)
    if (nail) result.push({ ...nail, region: 'nail', r: body.r * nailRatio })
  }
  return result
}

export function keyBodiesOf(pose: HandPose): KeyBody[] {
  const edgewise = thumbOnSide(pose)
  return fingertipBodies(bodiesFor(pose), pose.native ?? []).map(body => {
    const finger = body.id % PARTS < PALM ? Math.floor(body.id % PARTS / 3) + 1 : 0
    const region = body.region === 'nail' && finger === 1 && edgewise ? 'thumb nail' : body.region
    return { ...body, region, side: pose.side, finger }
  })
}

function connected(i: number, j: number) {
  if (i >= PALM) return true
  if (j === PALM) return i % 3 === 0
  return Math.floor(i / 3) === Math.floor(j / 3) && j - i <= 1
}
export function nearPairs(
  bodies: Capsule[],
  margin: number,
  visit: (a: Capsule, b: Capsule, contact: Pair, distance: number, overlap: number) => void,
) {
  for (let i = 0; i < bodies.length; i++) {
    const a = bodies[i]
    const x0 = Math.min(a.a.x, a.b.x),
      x1 = Math.max(a.a.x, a.b.x)
    const z0 = Math.min(a.a.z, a.b.z),
      z1 = Math.max(a.a.z, a.b.z)
    const y0 = Math.min(a.a.y, a.b.y),
      y1 = Math.max(a.a.y, a.b.y)
    for (let j = i + 1; j < bodies.length; j++) {
      const b = bodies[j],
        sum = a.r + b.r + margin
      if (
        x1 + sum <= Math.min(b.a.x, b.b.x) ||
        x0 - sum >= Math.max(b.a.x, b.b.x) ||
        z1 + sum <= Math.min(b.a.z, b.b.z) ||
        z0 - sum >= Math.max(b.a.z, b.b.z) ||
        y1 + sum <= Math.min(b.a.y, b.b.y) ||
        y0 - sum >= Math.max(b.a.y, b.b.y)
      )
        continue
      if (a.id < PARTS === b.id < PARTS && connected(a.id % PARTS, b.id % PARTS)) continue
      const d = segmentDistance(a.a, a.b, b.a, b.b)
      if (d < sum) visit(a, b, pair, d, sum - d)
    }
  }
}
// MyoHand's XML excludes the proximal phalanx pairs 2–3, 3–4
// and 4–5 at their common webbing. The rendered capsules still
// check those pairs, including the rest of the proximal links.
export function nativePairs(bodies: Capsule[], visit: Parameters<typeof nearPairs>[2]) {
  nearPairs(bodies, 0, (a, b, v, d, mm) => {
    const i = a.id % PARTS
    if (i >= 3 && i <= 9 && i % 3 === 0 && b.id === a.id + 3) return
    visit(a, b, v, d, mm)
  })
}
export function collisions(
  poses: HandPose[],
  depths: Float32Array,
  record: (a: number, b: number, mm: number) => void,
  arms?: Forearms,
) {
  const bodies = poses.flatMap(bodiesFor)
  const check = (a: Capsule, b: Capsule, _: Pair, __: number, mm: number) => {
    if (mm > 0.01) record(a.id, b.id, mm)
  }
  nearPairs(bodies, 0, check)
  // Native capsule centers are offset from the anatomical landmarks.
  // Check both the visible hand and the original MyoHand link volumes.
  const native = poses.flatMap(p => p.native ?? [])
  nativePairs(native, check)
  const shell = fingertipBodies(bodies, native)
  if (arms) {
    forearmContacts(shell, arms, 0, (body, _, __, mm) => {
      if (mm > .01) record(body.id, body.id < PARTS ? RIGHT_FOREARM : LEFT_FOREARM, mm)
    })
    if (arms.left && arms.right) {
      const gap = forearmGap(arms.left, arms.right)
      if (gap < -.01) record(LEFT_FOREARM, RIGHT_FOREARM, -gap)
    }
  }
  keyPenetrations(shell, depths, (body, key, _, mm) => record(body.id, -key.pitch, mm))
}
export function keyPenetrations(
  bodies: Capsule[],
  depths: Float32Array,
  record: (body: Capsule, key: Key, t: number, mm: number) => void,
  limits?: readonly [number, number],
) {
  for (const body of bodies) {
    const limit = limits?.[body.id < PARTS ? 0 : 1] ?? Infinity
    capsuleContacts(body.a, body.b, body.r, (key, t, bottom, z) => {
      const depth = depths[key.pitch - 21]
      const travel = depth * travelAt(key, z)
      const allowance = key.black && limits ? Math.max(limit, restingCompression(key, z)) : limit
      const overlap = surfaceHeightAt(key, z) - bottom
      // A light touch can compress the pad even while the key is returning.
      if (!limits && overlap > travel && overlap <= restingCompression(key, z)) return
      const mm = surfaceHeightAt(key, z) - (depth === 1 ? travel : Math.min(travel, allowance)) - bottom
      // During projection, even a sub-tolerance excess above the pad's
      // resting compression will move an unplayed key on replay.
      if (mm > (allowance > limit && depth < 1 ? 0 : .01)) record(body, key, t, mm)
    }, Math.max(0, -limit))
  }
}
