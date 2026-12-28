import { clamp } from './types.ts'
import type { Point, Strike, Side } from './types.ts'

// Millimetres. +x toward the treble, +y up, +z toward the player.
// The front lip of a resting natural is z=0. All keys hinge behind the fallboard.
export const WIDTH = 23.5
export const GAP = .95
export const LENGTH = 150
export const SHARP_WIDTH = 11.5
export const SHARP_FRONT = -55
export const SHARP_FLAT_FRONT = SHARP_FRONT - 10
const SHARP_TOP = 12
export const PIVOT = -245
export const ON = .68
export const OFF = .30
export const RELEASE = .020
export const strokeTime = (velocity: number) => .065 - .0004 * velocity

// The mesh and contact solver use the same longitudinal profile. The front
// bevel has an 8.5 mm straight run and a tangent arc over the remaining 1.5 mm.
function makeSharpProfile() {
  const run = SHARP_FRONT - SHARP_FLAT_FRONT, straight = 8.5, arcSteps = 8
  let lo = 0, hi = Math.PI / 2
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2
    if (straight * Math.tan(mid) + (run - straight) * Math.tan(mid / 2) < SHARP_TOP) lo = mid
    else hi = mid
  }
  const radius = (run - straight) / Math.sin(lo)
  const profile = [{ z: -LENGTH, h: SHARP_TOP, ny: 1, nz: 0 }]
  for (let i = 0; i <= arcSteps; i++) {
    const a = lo * i / arcSteps
    profile.push({ z: SHARP_FLAT_FRONT + radius * Math.sin(a),
      h: SHARP_TOP + radius * (Math.cos(a) - 1), ny: Math.cos(a), nz: Math.sin(a) })
  }
  profile.push({ z: SHARP_FRONT, h: 0, ny: Math.cos(lo), nz: Math.sin(lo) })
  return profile
}

export const sharpProfile = makeSharpProfile()
const sharpSpans = sharpProfile.slice(1).map(({ z, h }, i) => {
  const back = sharpProfile[i]
  return { back: back.z, front: z, height: back.h, slope: (h - back.h) / (z - back.z) }
})

export interface Key {
  pitch: number
  x: number
  black: boolean
  top: number
  front: number
  width: number
  dip: number
  tailLeft: number
  tailRight: number
}
const offsets: Record<number, number> = { 1: -2.35, 3: 2.35, 6: -3.1, 8: 0, 10: 3.1 }
function makeKeys(): Key[] {
  let white = 0
  const keys = Array.from({ length: 88 }, (_, i) => {
    const pitch = 21 + i
    const black = pitch % 12 in offsets
    const width = black ? SHARP_WIDTH : WIDTH - GAP
    const x = (white - 26) * WIDTH + (black ? offsets[pitch % 12] : WIDTH / 2)
    if (!black) white++
    return { pitch, black, x, width, top: black ? SHARP_TOP : 0, front: black ? SHARP_FRONT : 0,
      dip: black ? 8 : 10, tailLeft: x - width / 2, tailRight: x + width / 2 }
  })
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]
    if (k.black) {
      keys[i - 1].tailRight = k.tailLeft - GAP
      keys[i + 1].tailLeft = k.tailRight + GAP
    }
  }
  return keys
}
export const keys = makeKeys()
export const keyFor = (pitch: number) => keys[pitch - 21] as Key | undefined
const whites = keys.filter(k => !k.black)
export const travelAt = (k: Key, z: number) => k.dip * (z - PIVOT) / (k.front - PIVOT)

export function surfaceHeightAt(key: Key, z: number) {
  if (!key.black || z <= sharpSpans[0].front) return key.top
  const span = sharpSpans.find(({ front }) => z <= front)
  return span ? span.height + span.slope * (z - span.back) : 0
}

export function surfaceAt(x: number, z: number) {
  if (z > 0 || z < -LENGTH) return
  const white = whites[Math.floor(x / WIDTH + 26)]
  if (!white) return
  if (z <= SHARP_FRONT) {
    if (x >= white.tailLeft && x <= white.tailRight) return white
    for (const p of [white.pitch - 1, white.pitch + 1]) {
      const k = keyFor(p)
      if (k?.black && Math.abs(k.x - x) <= k.width / 2) return k
    }
  } else if (Math.abs(white.x - x) <= white.width / 2) return white
}

// Deepest vertical overlap of a swept sphere with each key's top.
export function capsuleContacts(a: Point, b: Point, radius: number,
  visit: (key: Key, u: number, bottom: number, z: number, x: number) => void, clearance = 0) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z
  const minX = Math.min(a.x, b.x) - radius, maxX = Math.max(a.x, b.x) + radius
  const minZ = Math.min(a.z, b.z) - radius, maxZ = Math.max(a.z, b.z) + radius
  const minY = Math.min(a.y, b.y) - radius
  if (minY >= SHARP_TOP + clearance || minZ > 0 || maxZ < -LENGTH) return
  for (const key of keys) {
    if (minY >= key.top + clearance || maxX < key.x - key.width / 2 || minX > key.x + key.width / 2) continue
    let overlap = -clearance, bottom = 0, at = 0, contactZ = 0, contactX = 0
    function scan(left: number, right: number, back: number, front: number, height: number, slope = 0) {
      if (minY >= height + clearance || maxX < left || minX > right || maxZ < back || minZ > front) return
      // On a slope, first find the contact on the plane with unrestricted z.
      // Scan the seams separately for contacts constrained to a span edge.
      const verticalScale = Math.hypot(1, slope)
      const rate = (dy - slope * dz) / verticalScale
      const cuts = [0, 1]
      for (const t of [(left - a.x) / dx, (right - a.x) / dx]) {
        if (t > 0 && t < 1) cuts.push(t)
      }
      if (!slope) for (const t of [(back - a.z) / dz, (front - a.z) / dz]) {
        if (t > 0 && t < 1) cuts.push(t)
      }
      cuts.sort((x, y) => x - y)
      for (let j = 1; j < cuts.length; j++) {
        const lo = cuts[j - 1], hi = cuts[j], mid = (lo + hi) / 2
        const x = a.x + dx * mid, z = a.z + dz * mid
        const ax = x < left || x > right ? dx : 0
        const az = !slope && (z < back || z > front) ? dz : 0
        const bx = x < left ? a.x - left : x > right ? a.x - right : 0
        const bz = slope ? 0 : z < back ? a.z - back : z > front ? a.z - front : 0
        const A = ax * ax + az * az, B = ax * bx + az * bz
        const C = bx * bx + bz * bz
        let u: number
        if (A < 1e-12) {
          if (C > radius * radius) continue
          u = rate < 0 ? hi : lo
        } else {
          const center = -B / A
          const height = radius * radius - C + B * B / A
          if (height <= 0) continue
          const reach = Math.sqrt(height / A)
          const start = Math.max(lo, center - reach), end = Math.min(hi, center + reach)
          if (start > end) continue
          u = clamp(center - rate * Math.sqrt(height / (A * (A + rate * rate))), start, end)
        }
        const px = ax * u + bx, pz = az * u + bz
        const reach = Math.sqrt(Math.max(0, radius * radius - px * px - pz * pz))
        const centerZ = a.z + dz * u
        const zAt = slope ? centerZ + slope * reach / verticalScale : clamp(centerZ, back, front)
        if (zAt < back || zAt > front) continue
        const y = a.y + dy * u - reach / verticalScale
        const penetration = height + slope * (zAt - back) - y
        if (penetration > overlap) {
          overlap = penetration
          bottom = y
          at = u
          contactX = clamp(a.x + dx * u, left, right)
          contactZ = zAt
        }
      }
    }
    if (key.black) {
      for (const { back, front, height, slope } of sharpSpans) {
        scan(key.tailLeft, key.tailRight, back, front, height, slope)
        if (slope) scan(key.tailLeft, key.tailRight, front, front, height + slope * (front - back))
      }
    } else {
      scan(key.x - key.width / 2, key.x + key.width / 2, SHARP_FRONT, 0, key.top)
      scan(key.tailLeft, key.tailRight, -LENGTH, SHARP_FRONT, key.top)
    }
    if (overlap > -clearance) visit(key, at, bottom, contactZ, contactX)
  }
}

export type Pad = { side: Side; finger: number; point: Point; radius: number }
export type KeyBody = { a: Point; b: Point; r: number; side: Side; finger: number }
// A quasi-static displacement model with a finite key return speed.
// Deliberately unaware of the MIDI score, IK goals and proposed fingering.
export class Keyboard {
  depths = new Float32Array(88)
  owners: (Pad | undefined)[] = new Array(88)
  strikes: Strike[] = []
  // Location and interpolated stroke duration of the winning contact at ON.
  contacts = new Map<Strike, { x: number; z: number; stroke: number; driftMm: number }>()
  private requests = new Float32Array(88)
  private active: (Strike | undefined)[] = new Array(88)
  private touches = new Float64Array(88)
  private pads: (Pad | undefined)[] = new Array(88)

  step(pads: Pad[], time: number, dt: number, bodies: KeyBody[] = []) {
    this.requests.fill(0)
    for (const pad of pads) {
      const { x, y, z } = pad.point
      if (y - pad.radius > SHARP_TOP) continue
      const k = surfaceAt(x, z)
      if (!k) continue
      const i = k.pitch - 21
      const fraction = (surfaceHeightAt(k, z) + pad.radius - y) / travelAt(k, z)
      if (fraction > this.requests[i]) {
        this.requests[i] = Math.min(fraction, 1)
        this.pads[i] = pad
      }
    }
    for (const body of bodies) {
      capsuleContacts(body.a, body.b, body.r, (key, _, bottom, z, x) => {
        const i = key.pitch - 21
        const fraction = Math.min(1, (surfaceHeightAt(key, z) - bottom) / travelAt(key, z))
        if (fraction > this.requests[i]) {
          this.requests[i] = fraction
          this.pads[i] = { side: body.side, finger: body.finger, point: { x, y: bottom, z }, radius: body.r }
        }
      })
    }
    for (let i = 0; i < keys.length; i++) {
      const old = this.depths[i]
      if (!old && !this.requests[i]) continue
      const next = Math.max(0, old - dt / RELEASE, this.requests[i])
      const crossing = (threshold: number) => time - dt * (next - threshold) / (next - old)
      if (this.requests[i] > 0) this.owners[i] = this.pads[i]
      if (!next) this.owners[i] = undefined
      if (old < .15 && next >= .15) this.touches[i] = crossing(.15)
      if (!this.active[i] && old < ON && next >= ON) {
        const { side, finger } = this.owners[i]!
        const onset = crossing(ON)
        const stroke = (onset - this.touches[i]) / (ON - .15)
        const velocity = clamp(Math.round((.065 - stroke) / .0004), 1, 127)
        const start = Math.max(0, onset)
        const hit = { pitch: i + 21, start, end: start, side, finger, velocity }
        const { x, z } = this.owners[i]!.point
        this.contacts.set(hit, { x, z, stroke, driftMm: 0 })
        this.strikes.push(hit)
        this.active[i] = hit
      }
      const hit = this.active[i]
      if (hit && this.requests[i] >= ON) {
        const owner = this.owners[i]!
        if (owner.side === hit.side && owner.finger === hit.finger) {
          const c = this.contacts.get(hit)!
          c.driftMm = Math.max(c.driftMm, Math.hypot(owner.point.x - c.x, owner.point.z - c.z))
        }
      }
      if (hit && next <= OFF && old > OFF) {
        hit.end = Math.max(hit.start + .001, crossing(OFF))
        this.active[i] = undefined
      }
      this.depths[i] = next
    }
  }
}
