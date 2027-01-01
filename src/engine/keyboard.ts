import { escapeHammer } from './hammer.ts'
import { clamp } from './types.ts'
import type { Point, Strike, Side } from './types.ts'

// Millimetres. +x toward the treble, +y up, +z toward the player.
// The front lip of a resting natural is z=0. All keys hinge behind the fallboard.
export const WIDTH = 23.5
export const GAP = .95
export const LENGTH = 150
export const SHARP_LEAN = 4 * Math.PI / 180
const flankX = Math.cos(SHARP_LEAN), flankY = Math.sin(SHARP_LEAN)
export const SHARP_WIDTH = 11.5
export const SHARP_FRONT = -55
export const SHARP_FLAT_FRONT = SHARP_FRONT - 10
// Placement allowance at the player-facing lip, in millimetres.
export const FRONT_MARGIN = 6
const SHARP_TOP = 12
export const PIVOT = -245
export const ON = .68
// OFF closes the damper with the pedal up. The repetition action can
// rearm earlier in the return, while the damper is still lifted.
export const OFF = .30
export const ACTION_RESET = .40
const STROKE_SENSOR = .15
// Estimate static load from pad compression before the action gives way.
// Use the same front resistance as the strike model, adjusted for leverage.
export const resistanceN = .5
const stiffnessNPerMm = 1
export const restingCompression = (key: Key, z: number) =>
  resistanceN * (key.front - PIVOT) / ((z - PIVOT) * stiffnessNPerMm)

// Plan contact early enough for free flight. Replay still uses measured motion.
export const attackLead = (stroke: number) => ON * stroke + (escapeHammer(0, 1 / stroke).start ?? 0)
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
export const betweenSharps = (key: Key) =>
  !key.black && !!keyFor(key.pitch - 1)?.black && !!keyFor(key.pitch + 1)?.black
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
    // The rendered flanks taper inward above the white key. A capsule
    // grazing a flank compresses sideways, not through the whole key dip.
    // Signed distance to a plane is linear along the capsule's axis.
    if (key.black) {
      const side = a.x < key.x ? -1 : 1
      const edge = key.x + side * key.width / 2
      const da = side * (a.x - edge) * flankX + a.y * flankY
      const db = side * (b.x - edge) * flankX + b.y * flankY
      if (Math.min(da, db) >= radius - restingCompression(key, key.front)) continue
    }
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

export type ContactRegion = 'pad' | 'thumb edge' | 'thumb nail' | 'nail' | 'side' | 'link'
export type Pad = { side: Side; finger: number; point: Point; radius: number; region?: ContactRegion }
export type KeyRequests = { index: number; compression: number; depth: number; pad?: Pad }[]
export type KeyBody = { region?: ContactRegion; a: Point; b: Point; r: number; side: Side; finger: number }
// A quasi-static displacement model with a finite key return speed.
// Deliberately unaware of the MIDI score, IK goals and proposed fingering.
export class Keyboard {
  depths = new Float32Array(88)
  owners: (Pad | undefined)[] = new Array(88)
  strikes: Strike[] = []
  // Location and interpolated stroke duration of the winning contact at ON.
  contacts = new Map<Strike, { x: number; z: number; stroke: number; rearZ: number; holdX?: number; holdZ?: number; driftMm: number; frontMarginMm: number }>()
  readonly requests = new Float32Array(88)
  // Retain subthreshold compression only for interpolating the next sensor
  // crossing. Otherwise the first moving sample exaggerates the stroke speed.
  private compression = new Float32Array(88)
  private previousCompression = new Float32Array(88)
  private active: (Strike | undefined)[] = new Array(88)
  private touches = new Float64Array(88).fill(NaN)
  private repetitionTouches = new Float64Array(88).fill(NaN)
  private ready = new Float64Array(88).fill(-Infinity)
  private fired = new Uint8Array(88)
  private pads: (Pad | undefined)[] = new Array(88)

  private request(key: Key, z: number, overlap: number) {
    if (overlap <= 0) return false
    const i = key.pitch - 21
    const fraction = Math.min(1, overlap / travelAt(key, z))
    if (overlap <= restingCompression(key, z)) {
      this.compression[i] = Math.max(this.compression[i], fraction)
      return false
    }
    if (Math.fround(fraction) <= this.requests[i]) return false
    this.requests[i] = fraction
    return true
  }

  // Only the geometry is independent of prior frames. Even when it matches,
  // advance the key return, owners, sensor crossings and active strikes.
  requestsAtPose(): KeyRequests {
    const saved: KeyRequests = []
    for (let i = 0; i < keys.length; i++) {
      if (this.requests[i] || this.compression[i])
        saved.push({ index: i, compression: this.compression[i], depth: this.requests[i],
          pad: this.requests[i] ? this.pads[i] : undefined })
    }
    return saved
  }
  step(pads: Pad[], time: number, dt: number, bodies: KeyBody[] = [], saved?: KeyRequests) {
    this.previousCompression.set(this.compression)
    this.compression.fill(0)
    this.requests.fill(0)
    if (saved) for (const { index, compression, depth, pad } of saved) {
      this.compression[index] = compression
      this.requests[index] = depth
      this.pads[index] = pad
    }
    for (const pad of pads) {
      const { x, y, z } = pad.point
      if (y - pad.radius > SHARP_TOP) continue
      const k = surfaceAt(x, z)
      if (!k) continue
      if (this.request(k, z, surfaceHeightAt(k, z) + pad.radius - y)) this.pads[k.pitch - 21] = pad
    }
    for (const body of bodies) {
      capsuleContacts(body.a, body.b, body.r, (key, _, bottom, z, x) => {
        if (this.request(key, z, surfaceHeightAt(key, z) - bottom)) {
          this.pads[key.pitch - 21] = { side: body.side, finger: body.finger, point: { x, y: bottom, z }, radius: body.r, region: body.region ?? 'link' }
        }
      })
    }
    for (let i = 0; i < keys.length; i++) {
      const old = this.depths[i]
      if (!old && !this.requests[i]) continue
      const next = Math.max(0, old - dt / RELEASE, this.requests[i])
      const from = next > old ? Math.max(old, this.previousCompression[i]) : old
      const crossing = (threshold: number) => time - dt * (next - threshold) / (next - (from < threshold ? from : old))
      if (this.requests[i] > 0) this.owners[i] = this.pads[i]
      if (!next) this.owners[i] = undefined
      if (next <= ACTION_RESET && time >= this.ready[i]) {
        this.fired[i] = 0
        this.repetitionTouches[i] = NaN
        if (old > ACTION_RESET) this.touches[i] = NaN
      }
      if (old < STROKE_SENSOR && next >= STROKE_SENSOR) {
        this.touches[i] = crossing(STROKE_SENSOR)
      }
      if (old <= ACTION_RESET && next > ACTION_RESET) {
        this.repetitionTouches[i] = crossing(ACTION_RESET)
      }
      if (!this.fired[i] && old < ON && next >= ON) {
        const { side, finger } = this.owners[i]!
        const letOff = crossing(ON)
        // Estimate launch speed over the final part of the drive. Blend
        // toward the final sample for pronounced braking or acceleration.
        // Ignore small deviations from sampling the curved end of a stroke.
        const stroke = (letOff - this.touches[i]) / (ON - STROKE_SENSOR)
        const driveSpeed = (ON - ACTION_RESET) / (letOff - this.repetitionTouches[i])
        const finalSpeed = (next - old) / dt
        const weight = clamp((Math.abs(finalSpeed / driveSpeed - 1) - .2) / .3, 0, 1)
        const speed = driveSpeed + weight * (finalSpeed - driveSpeed)
        const flight = escapeHammer(letOff, speed)
        this.ready[i] = flight.ready
        this.fired[i] = 1
        this.touches[i] = NaN
        if (flight.start !== undefined) {
          const start = Math.max(0, flight.start)
          const hit = { pitch: i + 21, start, end: start, side, finger, velocity: flight.velocity }
          const { x, z } = this.owners[i]!.point
          this.contacts.set(hit, { x, z, stroke: Number.isFinite(stroke) ? stroke : 1 / speed,
            driftMm: 0, rearZ: z, frontMarginMm: keys[i].front - z })
          const previousHit = this.active[i]
          if (previousHit) previousHit.end = start
          this.strikes.push(hit)
          this.active[i] = hit
        }
      }
      const hit = this.active[i]
      if (hit && this.requests[i] >= ON) {
        const owner = this.owners[i]!
        if (owner.side === hit.side && owner.finger === hit.finger) {
          const c = this.contacts.get(hit)!
          // Hold drift starts at the first supported sample at or after
          // impact. Retain the launch location separately for force estimates.
          if (time >= hit.start) {
            c.holdX ??= owner.point.x
            c.holdZ ??= owner.point.z
            c.driftMm = Math.max(c.driftMm, Math.hypot(owner.point.x - c.holdX, owner.point.z - c.holdZ))
          }
          c.rearZ = Math.min(c.rearZ, owner.point.z)
          c.frontMarginMm = Math.min(c.frontMarginMm, keys[i].front - owner.point.z)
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
