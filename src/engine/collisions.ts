import { padRadius } from './hand.ts'
import { surfaceAt, travelAt } from './keyboard.ts'
import type { HandPose } from './motion.ts'
import { clamp } from './types.ts'
import type { Point } from './types.ts'

// Closest approach of two finite line segments. Clamping one parameter
// can move the closest point on the other segment to an endpoint.
export function segmentDistance(a: Point, b: Point, c: Point, d: Point) {
  const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z
  const vx = d.x - c.x, vy = d.y - c.y, vz = d.z - c.z
  const wx = a.x - c.x, wy = a.y - c.y, wz = a.z - c.z
  const uu = ux * ux + uy * uy + uz * uz, vv = vx * vx + vy * vy + vz * vz
  const uv = ux * vx + uy * vy + uz * vz
  const uw = ux * wx + uy * wy + uz * wz, vw = vx * wx + vy * wy + vz * wz
  const det = uu * vv - uv * uv
  let s = det > 1e-10 ? clamp((uv * vw - vv * uw) / det, 0, 1) : 0
  let t = vv ? (uv * s + vw) / vv : 0
  if (t <= 0 || t >= 1) {
    t = clamp(t, 0, 1)
    s = uu ? clamp((uv * t - uw) / uu, 0, 1) : 0
  }
  return Math.sqrt((wx + ux * s - vx * t) ** 2 + (wy + uy * s - vy * t) ** 2 + (wz + uz * s - vz * t) ** 2)
}

export const PARTS = 17 // 5 × 3 links, palm, wrist
export const PALM = 15, WRIST = 16
interface Capsule {
  id: number
  a: Point
  b: Point
  r: number
  x0: number; x1: number; y0: number; y1: number; z0: number; z1: number
}

function capsule(id: number, a: Point, b: Point, r: number): Capsule {
  return { id, a, b, r,
    x0: Math.min(a.x, b.x) - r, x1: Math.max(a.x, b.x) + r,
    y0: Math.min(a.y, b.y) - r, y1: Math.max(a.y, b.y) + r,
    z0: Math.min(a.z, b.z) - r, z1: Math.max(a.z, b.z) + r }
}

function proxies(poses: HandPose[]) {
  const bodies: Capsule[] = []
  for (const { scale, wrist, chains, side } of poses) {
    const base = side === 'left' ? 0 : PARTS
    for (let i = 0; i < chains.length; i++) {
      const points = chains[i].points
      for (let j = 0; j < 3; j++) {
        const radius = padRadius(i + 1, scale) * [1.12, 1.01, 1][j]
        bodies.push(capsule(base + i * 3 + j, points[j], points[j + 1], radius))
      }
    }
    const p = (x: number, z: number) => ({ x: wrist.x + x * scale, y: 43 * scale, z: wrist.z + z * scale })
    for (const x of [-21, 0, 21])
      bodies.push(capsule(base + PALM, p(x, 15), p(x * .8, 59), 14 * scale))
    bodies.push(capsule(base + WRIST, p(-15, 80), p(15, 80), 14 * scale))
  }
  return bodies
}

function connected(a: number, b: number) {
  if (Math.floor(a / PARTS) !== Math.floor(b / PARTS)) return false
  a %= PARTS
  b %= PARTS
  if (a >= PALM && b >= PALM) return true
  if (b === PALM) return a % 3 === 0 // metacarpal or proximal link attached to palm
  return Math.floor(a / 3) === Math.floor(b / 3) && Math.abs(a - b) <= 1
}

// Test the moving top underneath each link, using the keyboard's own
// vertical pad-contact convention. Ordinary displacement is not penetration.
function belowSurface(body: Capsule, depths: Float32Array, record: (a: number, b: number, mm: number) => void) {
  if (body.y0 >= 12 || body.z0 > 0) return
  const { a, b, r, id } = body
  const count = Math.ceil(Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z)) / 4) + 1
  for (let i = 0; i <= count; i++) {
    const t = i / count, bottom = a.y + (b.y - a.y) * t - r
    if (bottom >= 12) continue
    const z = a.z + (b.z - a.z) * t
    const key = surfaceAt(a.x + (b.x - a.x) * t, z)
    if (!key) continue
    const overlap = key.top - depths[key.pitch - 21] * travelAt(key, z) - bottom
    if (overlap > .01) record(id, -key.pitch, overlap)
  }
}

// A negative partner ID denotes a piano key. The 0.01 mm tolerance
// absorbs floating point noise at a normal surface contact.
export function collisions(poses: HandPose[], depths: Float32Array,
  record: (a: number, b: number, mm: number) => void) {
  const bodies = proxies(poses)
  for (let i = 0; i < bodies.length; i++) {
    const a = bodies[i]
    belowSurface(a, depths, record)
    for (let j = i + 1; j < bodies.length; j++) {
      const b = bodies[j]
      if (a.x0 >= b.x1 || a.x1 <= b.x0 || a.z0 >= b.z1 || a.z1 <= b.z0 ||
          a.y0 >= b.y1 || a.y1 <= b.y0 || connected(a.id, b.id)) continue
      const overlap = a.r + b.r - segmentDistance(a.a, a.b, b.a, b.b)
      if (overlap > .01) record(a.id, b.id, overlap)
    }
  }
}
