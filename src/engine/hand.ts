import { anatomy } from './myohand.ts'
import { clamp, distance, sign } from './types.ts'
import type { Point, Side, Wrist } from './types.ts'

export const rad = Math.PI / 180
export const PARTS = 17 // 15 phalangeal regions, palm and wrist
export const DOF = 27 // xyz of wrist, the 23 MuJoCo coordinates, arm heading
export const limits = anatomy.limits
export const padRadius = (f: number, scale: number) => anatomy.radii[f - 1][2] * scale
export const linkRadius = (f: number, j: number, scale: number) => anatomy.radii[f - 1][j] * scale
export const neutralYaw = (f: number) => -restAngles[(f - 1) * 4 + 1]
export function yawLimit(f: number, direction: number) {
  return -limits[4 + (f - 1) * 4][direction < 0 ? 1 : 0] / rad
}
const joint = (p: number[]): Point => ({ x: p[0], y: p[1], z: p[2] })
const segments = anatomy.points.map((points) =>
  points.map((p, i) => {
    const b = i === 0 ? [0, 0, 0] : points[i - 1]
    return joint(p.map((v, k) => v - b[k]))
  }),
)
const lengthsMM = segments.map((points) => points.slice(1).map((v) => Math.hypot(v.x, v.y, v.z)))
export function lengths(f: number, scale: number) {
  return lengthsMM[f - 1].map((n) => n * scale)
}

export interface Chain {
  points: Point[]
  yaw: number
  flex: number
  bend: number
  distal: number
  error: number
}

const restAngles = [2, -24, 7, -7, 8, 8, 33, 18, 9, 5, 35, 18, 10, 0, 37, 19, 6, -7, 30, 17]
export function neutral(w: Wrist, side: Side, scale: number) {
  const q = new Float64Array(DOF)
  q[0] = w.x - sign(side) * 18 * scale
  q[1] = 48 * scale
  q[2] = w.z + 78 * scale
  for (let k = 0; k < restAngles.length; k++) q[6 + k] = restAngles[k] * rad
  return q
}

export function vector() {
  return { x: 0, y: 0, z: 0 }
}
const axes = anatomy.axes.map(joint)
const nails = anatomy.nails.map((n) => joint(n.offset))
const capsules = anatomy.capsules.map((pair) => pair.map(joint))
export type NativeLink = { a: Point; b: Point; r: number; id: number }
type Row = Float64Array
function transform(out: Point, from: Point, m: Row, p: Point, scale: number) {
  out.x = from.x + scale * (m[0] * p.x + m[1] * p.y + m[2] * p.z)
  out.y = from.y + scale * (m[3] * p.x + m[4] * p.y + m[5] * p.z)
  out.z = from.z + scale * (m[6] * p.x + m[7] * p.y + m[8] * p.z)
}

// Post-multiply by the local hinge rotation and save the current axis
// for the geometric Jacobian. Under a reflection axes are pseudovectors.
function turn(m: Row, k: number, q: number, axis: Point, dir: number) {
  const { x, y, z } = axes[k - 3]
  const c = Math.cos(q),
    s = Math.sin(q),
    v = 1 - c
  const xx = c + x * x * v,
    xy = x * y * v,
    xz = x * z * v
  const yy = c + y * y * v,
    yz = y * z * v,
    zz = c + z * z * v
  for (let j = 0; j < 9; j += 3) {
    const a = m[j],
      b = m[j + 1],
      d = m[j + 2]
    const projection = dir * (a * x + b * y + d * z)
    if (!j) axis.x = projection
    else if (j === 3) axis.y = projection
    else axis.z = projection
    m[j] = a * xx + b * (xy + z * s) + d * (xz - y * s)
    m[j + 1] = a * (xy - z * s) + b * yy + d * (yz + x * s)
    m[j + 2] = a * (xz + y * s) + b * (yz - x * s) + d * zz
  }
}

// A reusable instance lets the trajectory solver evaluate many candidate
// poses without allocating a scene graph for every iteration.
export class Rig {
  side: Side
  dir: number
  scale: number
  wrist = vector()
  palm = new Float64Array(9)
  private basis = new Float64Array(9)
  axes = Array.from({ length: DOF }, vector)
  origins: Point[]
  native: NativeLink[]
  points = Array.from({ length: 5 }, () => Array.from({ length: 4 }, vector))

  private manoLengths?: number[][]
  // Only requested by the skin renderer, in thumb-to-little order.
  rotations?: Float64Array
  constructor(side: Side, scale: number, manoLengths?: number[][]) {
    this.manoLengths = manoLengths
    this.side = side
    this.scale = scale
    this.dir = sign(side)
    this.native = capsules.map((_, k) => ({
      a: vector(),
      b: vector(),
      r: linkRadius(1 + Math.floor(k / 3), k % 3, scale),
      id: k + (side === 'left' ? 0 : PARTS),
    }))
    // Bound each distal ellipsoid by its circumscribed sphere for
    // conservative clearance between digits, apart from the pad sensor.
    anatomy.nails.forEach((n, i) => {
      const center = vector()
      this.native.push({ a: center, b: center, r: n.bound * scale, id: this.native[i * 3 + 2].id })
    })
    this.origins = Array.from({ length: DOF }, (_, k) =>
      k < 6 || k === 26 ? this.wrist : this.points[(k - 6) >> 2][Math.max(0, ((k - 6) % 4) - 1)],
    )
  }
  root(q: Row) {
    this.wrist.x = q[0]
    this.wrist.y = q[1]
    this.wrist.z = q[2]
    const m = this.palm
    m.fill(0)
    const yaw = q[26] || 0,
      c = Math.cos(yaw),
      s = Math.sin(yaw)
    m[0] = this.dir * c
    m[2] = this.dir * s
    m[4] = 1
    m[6] = -s
    m[8] = c
    this.axes[26].y = this.dir
    for (let k = 3; k < 6; k++) turn(m, k, q[k], this.axes[k], this.dir)
  }
  digit(q: Row, i: number, native = false) {
    const m = this.basis,
      points = this.points[i],
      links = segments[i]
    m.set(this.palm)
    transform(points[0], this.wrist, m, links[0], this.scale)
    for (let j = 0; j < 4; j++) {
      const k = 6 + 4 * i + j
      turn(m, k, q[k], this.axes[k], this.dir)
      if (!j) continue
      const index = i * 3 + j - 1
      this.rotations?.set(m, 9 * index)
      const scale = this.manoLengths ? this.scale * this.manoLengths[i][j - 1] / lengthsMM[i][j - 1] : this.scale
      transform(points[j], points[j - 1], m, links[j], scale)
      if (native) {
        const body = this.native[index],
          endpoints = capsules[index]
        transform(body.a, points[j - 1], m, endpoints[0], scale)
        transform(body.b, points[j - 1], m, endpoints[1], scale)
        if (j === 3) transform(this.native[15 + i].a, points[2], m, nails[i], scale)
      }
    }
    return points[3]
  }
  evaluate(q: Row, native = false) {
    this.root(q)
    for (let i = 0; i < 5; i++) this.digit(q, i, native)
    return this
  }
  chain(q: Row, i: number): Chain {
    const k = 6 + 4 * i
    return {
      points: this.points[i],
      yaw: -q[k + 1] / rad,
      flex: q[k] / rad,
      bend: q[k + 2] / rad,
      distal: q[k + 3] / rad,
      error: 0,
    }
  }
  pose(q: Row) {
    this.evaluate(q, true)
    return {
      native: this.native,
      side: this.side,
      scale: this.scale,
      wrist: this.wrist,
      palm: this.palm,
      axes: this.axes,
      q,
      chains: this.points.map((_, i) => this.chain(q, i)),
    }
  }
  // Project a single constraint on a point along its normal n. A small
  // damped inverse is enough for the subsequent nonlinear iterations.
  gradient(k: number, p: Point, nx: number, ny: number, nz: number) {
    const a = this.axes[k],
      b = this.origins[k]
    const x = p.x - b.x,
      y = p.y - b.y,
      z = p.z - b.z
    return nx * (a.y * z - a.z * y) + ny * (a.z * x - a.x * z) + nz * (a.x * y - a.y * x)
  }
}

export function hover(w: Wrist, side: Side, f: number, scale: number): Point {
  const q = neutral(w, side, scale)
  return new Rig(side, scale).evaluate(q).points[f - 1][3]
}
export function solveDigit(w: Wrist, side: Side, f: number, target: Point, scale: number) {
  const q = neutral(w, side, scale),
    rig = new Rig(side, scale),
    i = f - 1
  rig.root(q)
  const g = new Float64Array(4)
  for (let pass = 0; pass < 60; pass++) {
    const p = rig.digit(q, i)
    const error = distance(p, target)
    if (error < 1e-6) break
    const x = (target.x - p.x) / error,
      y = (target.y - p.y) / error,
      z = (target.z - p.z) / error
    let norm = 12
    for (let j = 0; j < 4; j++) {
      const k = 6 + 4 * i + j
      g[j] = rig.gradient(k, p, x, y, z)
      norm += g[j] * g[j]
    }
    for (let j = 0; j < 4; j++) {
      const k = 6 + 4 * i + j,
        [lo, hi] = limits[k - 3]
      q[k] = clamp(q[k] + clamp((0.65 * g[j] * error) / norm, -0.14, 0.14), lo, hi)
    }
  }
  const error = distance(rig.digit(q, i), target)
  return { ...rig.chain(q, i), error }
}
