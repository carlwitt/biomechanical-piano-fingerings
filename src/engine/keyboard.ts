import { clamp } from './types.ts'
import type { Point, Strike, Side } from './types.ts'

// Millimetres. +x toward the treble, +y up, +z toward the player.
// The front lip of a resting natural is z=0. All keys hinge behind the fallboard.
export const WIDTH = 23.5
export const GAP = .95
export const LENGTH = 150
export const SHARP_WIDTH = 12.5
export const SHARP_FRONT = -55
export const PIVOT = -245
export const ON = .68
export const OFF = .30
export const RELEASE = .020
export const strokeTime = (velocity: number) => .065 - .0004 * velocity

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
    return { pitch, black, x, width, top: black ? 12 : 0, front: black ? SHARP_FRONT : 0,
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

// Lowest point of a swept sphere over each key footprint, including the
// sides of a slanted phalanx. Split at rectangle edges so the squared
// horizontal distance is quadratic on each interval.
export function capsuleContacts(a: Point, b: Point, radius: number,
  visit: (key: Key, u: number, bottom: number, z: number, x: number) => void) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z
  const minX = Math.min(a.x, b.x) - radius, maxX = Math.max(a.x, b.x) + radius
  const minZ = Math.min(a.z, b.z) - radius, maxZ = Math.max(a.z, b.z) + radius
  const minY = Math.min(a.y, b.y) - radius
  if (minY >= 12 || minZ > 0 || maxZ < -LENGTH) return
  for (const key of keys) {
    if (minY >= key.top || maxX < key.x - key.width / 2 || minX > key.x + key.width / 2) continue
    let bottom = Infinity, at = 0, contactZ = 0, contactX = 0
    const rectangles = key.black
      ? [[key.tailLeft, key.tailRight, -LENGTH, SHARP_FRONT]]
      : [[key.x - key.width / 2, key.x + key.width / 2, SHARP_FRONT, 0],
        [key.tailLeft, key.tailRight, -LENGTH, SHARP_FRONT]]
    for (const [left, right, back, front] of rectangles) {
      if (maxX < left || minX > right || maxZ < back || minZ > front) continue
      const cuts = [0, 1]
      for (const t of [(left - a.x) / dx, (right - a.x) / dx,
        (back - a.z) / dz, (front - a.z) / dz]) {
        if (t > 0 && t < 1) cuts.push(t)
      }
      cuts.sort((x, y) => x - y)
      for (let j = 1; j < cuts.length; j++) {
        const lo = cuts[j - 1], hi = cuts[j], mid = (lo + hi) / 2
        const x = a.x + dx * mid, z = a.z + dz * mid
        const ax = x < left || x > right ? dx : 0
        const az = z < back || z > front ? dz : 0
        const bx = x < left ? a.x - left : x > right ? a.x - right : 0
        const bz = z < back ? a.z - back : z > front ? a.z - front : 0
        const A = ax * ax + az * az, B = ax * bx + az * bz
        const C = bx * bx + bz * bz
        let u: number
        if (A < 1e-12) {
          if (C > radius * radius) continue
          u = dy < 0 ? hi : lo
        } else {
          const center = -B / A
          const height = radius * radius - C + B * B / A
          if (height <= 0) continue
          const reach = Math.sqrt(height / A)
          const start = Math.max(lo, center - reach), end = Math.min(hi, center + reach)
          if (start > end) continue
          u = clamp(center - dy * Math.sqrt(height / (A * (A + dy * dy))), start, end)
        }
        const px = ax * u + bx, pz = az * u + bz
        const y = a.y + dy * u - Math.sqrt(Math.max(0, radius * radius - px * px - pz * pz))
        if (y < bottom) {
          bottom = y
          at = u
          contactX = clamp(a.x + dx * u, left, right)
          contactZ = clamp(a.z + dz * u, back, front)
        }
      }
    }
    if (bottom < key.top) visit(key, at, bottom, contactZ, contactX)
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
      if (y - pad.radius > 12) continue
      const k = surfaceAt(x, z)
      if (!k) continue
      const i = k.pitch - 21
      const fraction = (k.top + pad.radius - y) / travelAt(k, z)
      if (fraction > this.requests[i]) {
        this.requests[i] = Math.min(fraction, 1)
        this.pads[i] = pad
      }
    }
    for (const body of bodies) {
      capsuleContacts(body.a, body.b, body.r, (key, _, bottom, z, x) => {
        const i = key.pitch - 21
        const fraction = Math.min(1, (key.top - bottom) / travelAt(key, z))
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
