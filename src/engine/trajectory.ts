import { bodiesFor, nearPairs, palmLines, palmPoint, PALM, PARTS } from './collisions.ts'
import type { Capsule, Pair } from './collisions.ts'
import { DOF, limits, padRadius, rad, Rig, vector } from './hand.ts'
import { travelAt, betweenSharps, FRONT_MARGIN, SHARP_FLAT_FRONT, SHARP_FRONT } from './keyboard.ts'
import { upper } from './myo-upper.ts'
import { closest, priorAt, targetAt, RATE, PRE } from './motion.ts'
import type { Gesture, HandMotion, HandPose } from './motion.ts'
import { clamp, smooth } from './types.ts'
import type { Point } from './types.ts'

// Leave room for forward pad drift during a strike near the bevel.
const SHARP_CONTACT_FRONT = SHARP_FLAT_FRONT - 4

// In the narrow tail of a natural, bias the pad away from the adjacent
// raised key so its rounded side also clears the key edge.
function targetX({ key, deep }: Gesture) {
  if (!deep) return key.x
  const middle = (key.tailLeft + key.tailRight) / 2
  if (betweenSharps(key)) return middle
  return middle + 1.4 * Math.sign(middle - key.x)
}

type Row = Float64Array
const weights = Float64Array.from([
  1.65,
  2.1,
  1.8,
  1 / 95 ** 2,
  1 / 98 ** 2,
  1 / 105 ** 2,
  ...Array.from({ length: 5 }, () => [1 / 49 ** 2, 1 / 39 ** 2, 1 / 39 ** 2, 1 / 51 ** 2]).flat(),
  1 / 105 ** 2,
])
const lo = Float64Array.from([-1000, 30, -63, ...limits.map((p) => p[0]), -0.38])
const hi = Float64Array.from([1000, 76, 151, ...limits.map((p) => p[1]), 0.38])
lo[3] = -0.32
hi[3] = 0.32
lo[5] = -0.36
hi[5] = 0.36
lo[6] = Math.max(lo[6], -33 * rad)
lo[8] = 0

export function constrain(q: Row, scale: number, spread = false, lift = 0) {
  const roll = q[3]
  for (let k = 0; k < DOF; k++)
    q[k] = k === 1 ? clamp(q[k], lo[k] * scale, hi[k] * scale + lift) : clamp(q[k], lo[k], hi[k])
  if (spread) q[3] = clamp(roll, -.75, .75)
}

// Damped least-squares projection of the constraint at a pad. Form the
// 3x3 task-space system, including the wrist translation and three rotations.
export class Projector {
  rig: Rig
  pose: HandPose
  bodies: Capsule[]
  q: Row
  gx = new Float64Array(DOF)
  gy = new Float64Array(DOF)
  gz = new Float64Array(DOF)
  force = new Float64Array(DOF)
  motion: HandMotion
  constructor(m: HandMotion) {
    this.motion = m
    this.rig = new Rig(m.side, m.scale, m.manoLengths)
    this.q = priorAt(m, 0)
    this.pose = this.rig.pose(this.q)
    this.bodies = bodiesFor(this.pose)
  }
  aim(i: number, p: Point, dx: number, dy: number, dz: number, strength: number) {
    const { rig, gx, gy, gz, q } = this
    const base = 6 + 4 * i
    let mask = 0
    for (let attempt = 0; attempt < 4; attempt++) {
      let a = weights[0] + 0.1,
        b = 0,
        c = 0,
        d = weights[1] + 0.05,
        e = 0,
        f = weights[2] + 0.1
      for (let j = 0; j < 8; j++) {
        const k = j === 7 ? 26 : j < 3 ? 3 + j : base + j - 3
        if (mask & (1 << j)) {
          gx[k] = gy[k] = gz[k] = 0
          continue
        }
        const axis = rig.axes[k],
          origin = rig.origins[k],
          w = weights[k]
        const x = p.x - origin.x,
          y = p.y - origin.y,
          z = p.z - origin.z
        const u = (gx[k] = axis.y * z - axis.z * y),
          v = (gy[k] = axis.z * x - axis.x * z),
          r = (gz[k] = axis.x * y - axis.y * x)
        a += w * u * u
        b += w * u * v
        c += w * u * r
        d += w * v * v
        e += w * v * r
        f += w * r * r
      }
      const aa = d * f - e * e,
        bb = c * e - b * f,
        cc = b * e - c * d,
        dd = a * f - c * c,
        ee = b * c - a * e,
        ff = a * d - b * b
      const factor = strength / (a * aa + b * bb + c * cc)
      const x = (aa * dx + bb * dy + cc * dz) * factor
      const y = (bb * dx + dd * dy + ee * dz) * factor
      const z = (cc * dx + ee * dy + ff * dz) * factor
      let blocked = 0
      for (let j = 0; j < 8; j++) {
        const k = j === 7 ? 26 : j < 3 ? 3 + j : base + j - 3
        const step = weights[k] * (x * gx[k] + y * gy[k] + z * gz[k])
        if ((q[k] <= lo[k] + 0.002 && step < 0) || (q[k] >= hi[k] - 0.002 && step > 0)) blocked |= 1 << j
      }
      if (blocked && attempt < 3) {
        mask |= blocked
        continue
      }
      const size = Math.max(1, Math.hypot(weights[0] * x, weights[1] * y, weights[2] * z) / 5)
      q[0] += (weights[0] * x) / size
      q[1] += (weights[1] * y) / size
      q[2] += (weights[2] * z) / size
      for (let j = 0; j < 8; j++) {
        const k = j === 7 ? 26 : j < 3 ? 3 + j : base + j - 3
        q[k] += clamp((weights[k] * (x * gx[k] + y * gy[k] + z * gz[k])) / size, -0.1, 0.1)
      }
      break
    }
  }
  contacts(t: number, reverse: boolean, strength: number) {
    const { motion: m, q, rig } = this
    for (let j = 0; j < 5; j++) {
      const i = reverse ? 4 - j : j,
        g = closest(m.tracks[i], t)
      const dt = g ? Math.max(g.contact - t, t - g.lift, 0) : 10
      const weight = 1 - smooth(dt / 0.059)
      rig.root(q)
      const p = rig.digit(q, i)
      if (!weight) {
        const height = padRadius(i + 1, m.scale) + 15
        if (p.y < height) this.aim(i, p, 0, height - p.y, 0, 0.7)
        continue
      }
      const { key } = g
      // Uncurl the distal joint when reaching over the other hand would
      // otherwise put the nail below the pad. Refit the tip on each pass.
      const uncurl = m.coordinated && i ? clamp(.013 * (p.z - rig.points[i][2].z + 2), 0, .08) : g.position === 'over' && i ? clamp(.005 * (p.z - rig.points[i][2].z + 1), 0, .08) : 0
      const { y } = targetAt(g, t, p.z)
      const xMargin = g.deep ? 0.15 : key.black ? 1 : m.coordinated ? 1.5 : 2.8
      const x = (m.coordinated && g.deep ? (key.tailLeft+key.tailRight)/2 : targetX(g)) - p.x
      const z = g.contactZ ?? clamp(
        p.z,
        key.black || g.deep ? -135 : -35,
        key.black ? SHARP_CONTACT_FRONT : g.deep ? -71 : -FRONT_MARGIN,
      )
      const center = g.contactZ ?? (i === 0 ? (key.black ? SHARP_FLAT_FRONT : -FRONT_MARGIN) : key.black || g.deep ? -86 : -30)
      this.aim(
        i,
        p,
        x - 0.91 * clamp(x, -xMargin, xMargin),
        y - p.y,
        z - p.z + (i === 0 ? 0.29 : 0.01) * (center - z),
        strength * weight,
      )
      q[9 + 4 * i] -= uncurl
      if(m.coordinated && i===3 && !closest(m.tracks[4],t)?.key.black) q[23]=Math.min(q[23],q[19]-.03)
      constrain(q, m.scale)
    }
    rig.evaluate(q)
    for (let i = 0; i < 5; i++) {
      const tip = rig.points[i][3]
      const g = closest(m.tracks[i], t)
      const dt = g ? Math.max(g.contact - t, t - g.lift, 0) : 10
      const floor = padRadius(i + 1, m.scale) + 15
      if (dt < 0.03 || tip.y >= floor) continue
      this.force.fill(0)
      this.direction(this.bodies[3 * i + 2], 1, 0, 1, 0, false)
      this.apply((0.9 * (floor - tip.y) * smooth((dt - 0.03) / 0.022)) / (0.05 + this.norm()))
    }
    for (let i = 0; i < 5; i++) {
      const p = rig.points[i][2]
      const bottom = 12 * smooth((-p.z - 48) / 9) - 13 * smooth((p.z - 5) / 10)
      const dy = bottom + this.bodies[3 * i + 1].r + (i ? 2.5 : 4.5) - p.y
      if (dy > 0) {
        this.force.fill(0)
        this.direction(this.bodies[3 * i + 1], 1, 0, 1, 0, false)
        const tip = rig.points[i][3]
        const base = 6 + 4 * i
        let correlation = 0,
          norm = weights[1]
        for (let j = 0; j < 8; j++) {
          const k = j === 7 ? 26 : j < 3 ? 3 + j : base + j - 3
          const v = rig.gradient(k, tip, 0, 1, 0)
          correlation += v * weights[k] * this.force[k]
          norm += v * v * weights[k]
        }
        const u = (correlation + weights[1]) / norm
        for (let j = 0; j < 8; j++) {
          const k = j === 7 ? 26 : j < 3 ? 3 + j : base + j - 3
          this.force[k] -= u * rig.gradient(k, tip, 0, 1, 0)
        }
        this.force[1] -= u
        this.apply((0.68 * dy) / (0.08 + this.norm()))
      }
    }
  }
  // Jacobian of a material point on a capsule. A self-contact is
  // invariant to the shared rigid wrist transform.
  direction(body: Capsule, u: number, x: number, y: number, z: number, self: boolean) {
    const { a, b } = body,
      { rig, force: g } = this,
      local = body.id % PARTS,
      i = (local / 3) | 0
    const p = sample
    p.x = a.x + (b.x - a.x) * u
    p.y = a.y + (b.y - a.y) * u
    p.z = a.z + (b.z - a.z) * u
    if (!self) {
      g[0] += x
      g[1] += y
      g[2] += z
      g[26] += rig.gradient(26, p, x, y, z)
      for (let k = 3; k < 6; k++) g[k] += rig.gradient(k, p, x, y, z)
    }
    if (local >= PALM) return
    for (let j = 0; j <= 1 + (local % 3); j++) {
      const k = 6 + 4 * i + j
      g[k] += rig.gradient(k, p, x, y, z)
    }
  }
  // Remove saturated directions from the inverse before taking a step.
  freeDirections() {
    for (let k = 3; k < DOF; k++) {
      if ((this.force[k] > 0 && this.q[k] >= hi[k] - 1e-6) || (this.force[k] < 0 && this.q[k] <= lo[k] + 1e-6))
        this.force[k] = 0
    }
  }
  updatePalm() {
    for (let j = 0; j < palmLines.length; j++) {
      const body = this.bodies[PALM + j]
      palmPoint(body.a, this.pose, palmLines[j], 0)
      palmPoint(body.b, this.pose, palmLines[j], 3)
    }
  }
  norm() {
    let v = 0
    for (let k = 0; k < DOF; k++) v += this.force[k] ** 2 * weights[k]
    return v
  }
  apply(step: number) {
    for (let k = 0; k < DOF; k++)
      this.q[k] += clamp(this.force[k] * weights[k] * step, k < 3 ? -3 : -0.06, k < 3 ? 3 : 0.06)
  }
}
const sample = vector()
function smoothControls(src: Row[], dst: Row[], prior: Row[], pass: number, passes: number, inertia: number, start: number, end: number) {
  const fall = Math.min(1, (passes - pass) / 10)
  for (let i = start; i < end; i++) {
    const a = src[Math.max(0, i - 1)],
      b = src[i],
      c = src[Math.min(i + 1, src.length - 1)]
    const row = dst[i],
      rest = prior[i]
    for (let k = 0; k < DOF; k++) {
      const gain = k < 6 || k === 26 ? 0.399 : 0.34
      // Share some of the smoothing with a longer time scale for the
      // translating mass of the arm. Re-project contacts after every pass.
      if (inertia && k < 3) {
        const back = src[Math.max(0, i - 4)][k]
        const ahead = src[Math.min(src.length - 1, i + 4)][k]
        row[k] = b[k] + fall * ((gain - inertia) * (a[k] + c[k] - 2 * b[k]) +
          inertia * (back + ahead - 2 * b[k]) + .003 * (rest[k] - b[k]))
        continue
      }
      const stiffness = k < 3 ? 0.003 : k < 6 || k === 26 ? 0.005 : 0.006
      row[k] = b[k] + gain * fall * (a[k] + c[k] - 2 * b[k]) + fall * stiffness * (rest[k] - b[k])
    }
  }
}

// Cache the output of the coupled projection passes before alignment, spread
// fitting and refinement mutate the controls. Both hands share one dirty range.
type Projection = { model: string; prior: Row[][]; goals: string[][]; controls: Row[][] }
export class ProjectionCache {
  readonly physical = new Map<number, import('./physical-cache.ts').PhysicalCache>()
  readonly entries = new Map<number, Projection>()
  reused = 0
}

function projectionInputs(motions: HandMotion[], prior: Row[][]) {
  const model = JSON.stringify(motions.map(m => [m.side, m.scale, m.manoLengths, m.coordinated]))
  const keys = new Map<Gesture, string>()
  const goals = motions.flatMap((m, j) => m.tracks.map((track, finger) => prior[j].map((_, i) => {
    const t = (i - PRE) / RATE
    const g = closest(track, t)
    if (!g) return ''
    // Outside the contact and clearance windows only coordinated ring
    // finger placement still inspects the nearest little finger's key.
    if (Math.max(g.contact - t, t - g.lift) > .06)
      return m.coordinated && finger === 4 && g.key.black ? 'black' : ''
    if (!keys.has(g)) keys.set(g, JSON.stringify(g))
    return keys.get(g)!
  })))
  return { model, prior, goals }
}

export function optimize(motions: HandMotion[], duration: number, inertiaScale = 0, cache?: ProjectionCache) {
  if (!motions.length) return
  const n = Math.ceil(duration * RATE) + PRE * 2 + 1
  const solvers = motions.map((m) => new Projector(m))
  const prior = motions.map((m) => Array.from({ length: n }, (_, i) => priorAt(m, (i - PRE) / RATE)))
  const work: Row[][] = prior.map((rows) => rows.map((q) => q.slice()))
  for (const [j, m] of motions.entries()) m.controls = prior[j].map((row) => row.slice())
  const bodies = solvers.flatMap((p) => p.bodies)
  const left = solvers[0],
    right = solvers.at(-1)!
  function resolve(a: Capsule, b: Capsule, v: Pair, d: number, overlap: number) {
    if (d < 1e-6) return
    if ((a.id % PARTS) % 3 === 0 && (b.id % PARTS) % 3 === 0 && v.s < 0.12 && v.t < 0.12)
      overlap = Math.max(0, overlap - 1.6)
    if (a.id % PARTS === 2 && b.id % PARTS >= 3 && b.id % PARTS < 6) overlap += 0.6
    const A = a.id < PARTS ? left : right,
      B = b.id < PARTS ? left : right
    A.force.fill(0)
    B.force.fill(0)
    A.direction(a, v.s, v.x / d, v.y / d, v.z / d, A === B)
    B.direction(b, v.t, -v.x / d, -v.y / d, -v.z / d, A === B)
    const step = (0.78 * overlap) / (A.norm() + (A === B ? 0 : B.norm()) + 0.04)
    A.apply(step)
    if (A !== B) B.apply(step)
  }
  const passes = 60
  const input = cache && projectionInputs(motions, prior)
  const previous = cache?.entries.get(inertiaScale)
  let first = 0, end = n
  // Each Jacobi pass reads adjacent rows, plus +/-4 with arm inertia.
  // Expand changed inputs forward to find all affected outputs, then
  // expand backwards for the inputs needed to compute those outputs.
  const radius = inertiaScale ? 4 : 1
  if (input && previous && previous.model === input.model && previous.prior[0].length === n) {
    const unchanged = (i: number) => input.goals.every((track, j) => track[i] === previous.goals[j][i]) &&
      prior.every((rows, j) => rows[i].every((v, k) => Object.is(v, previous.prior[j][i][k])))
    while (first < n && unchanged(first)) first++
    while (end > first && unchanged(end - 1)) end--
    if (first < end) {
      first = Math.max(0, first - passes * radius)
      end = Math.min(n, end + passes * radius)
    }
  }
  for (let pass = 0; first < end && pass < passes; pass++) {
    const margin = (passes - pass - 1) * radius
    const start = Math.max(0, first - margin), stop = Math.min(n, end + margin)
    for (const [j, m] of motions.entries()) {
      const { forearm, humerus } = upper[m.side]
      smoothControls(m.controls, work[j], prior[j], pass, passes, inertiaScale * .06 * (forearm + .25 * humerus), start, stop)
      const old = m.controls
      m.controls = work[j]
      work[j] = old
    }
    for (let i = start; i < stop; i++) {
      const t = (i - PRE) / RATE
      for (const s of solvers) {
        s.q = s.motion.controls[i]
        s.contacts(t, !!(pass % 2), pass < 5 ? 0.45 : pass >= passes - 8 ? 0.32 : 0.87)
      }
      for (const s of solvers) s.updatePalm()
      nearPairs(bodies, 2.1, resolve)
      for (const s of solvers) constrain(s.q, s.rig.scale)
    }
  }
  if (cache && input) {
    if (previous) {
      cache.reused += n - (end - first)
      for (const [j, m] of motions.entries())
        for (let i = 0; i < n; i++)
          if (i < first || i >= end) m.controls[i].set(previous.controls[j][i])
    }
    cache.entries.set(inertiaScale, { ...input, controls: motions.map(m => m.controls.map(q => q.slice())) })
  }
  for (const s of solvers) {
    alignContacts(s)
    if (s.motion.coordinated) polish(s)
    fitSpread(s)
  }
}

// Give the key's usable contact area precedence over the preferred posture.
// Work on the spline controls so corrections begin before the impact.
function alignContacts(s: Projector) {
  const { motion: m, rig } = s
  for (let k = 0; k < m.controls.length; k++) {
    const t = (k - PRE) / RATE,
      q = (s.q = m.controls[k])
    const goals = m.tracks.map((track) => closest(track, t))
    let maxError = 0
    for (let n = 0; n < 45; n++) {
      let error = 0
      for (let j = 0; j < 5; j++) {
        const i = n % 2 ? 4 - j : j,
          g = goals[i]
        if (!g) continue
        const dt = Math.max(g.contact - t, t - g.lift, 0)
        if (dt > 0.035) continue
        const weight = 1 - smooth(dt / 0.035)
        const key = g.key
        rig.root(q)
        const p = rig.digit(q, i)
        const x = (m.coordinated && g.deep ? (key.tailLeft+key.tailRight)/2 : targetX(g)) - p.x
        const margin = g.deep ? 0.3 : key.black ? 3.7 : i === 0 ? 2.1 : 6.5
        const dx = x - clamp(x, -margin, margin)
        const dz = (g.contactZ ?? clamp(p.z, key.black || g.deep ? -141 : -39, key.black ? SHARP_CONTACT_FRONT : g.deep ? -64 : -FRONT_MARGIN)) - p.z
        const dy = targetAt(g, t, p.z).y - p.y
        error = Math.max(error, weight * Math.max(Math.abs(dx), Math.abs(dz)))
        if (n === 0 && error < 0.15) continue
        s.aim(i, p, dx, dy, dz, 0.65 * weight)
        constrain(q, m.scale)
      }
      maxError = Math.max(error, maxError)
      if (error < 0.08 || maxError < 0.15) break
    }
    // Balance remaining horizontal slack when two spread fingers
    // are both at their abduction limits.
    if (maxError > 1) {
      let left = Infinity,
        right = -Infinity
      rig.evaluate(q)
      for (let j = 0; j < 5; j++) {
        const g = goals[j]
        if (!g || g.contact > t + 0.014 || g.lift < t - 0.014) continue
        const key = g.key,
          x = rig.points[j][3].x
        const low = g.deep ? key.tailLeft : key.x - key.width / 2
        const high = g.deep ? key.tailRight : key.x + key.width / 2
        left = Math.min(left, high - x)
        right = Math.max(right, low - x)
      }
      if (Number.isFinite(left) && (left < 0.65 || right > -0.65)) q[0] += clamp((left + right) * 0.5, -2, 2)
    }
  }
}

const spreadDepth = .89

// Build a supported wide-chord pose with room for the neighboring keys.
// Fit all contacts together so the wrist can roll as the fingers spread.
function spreadPose(s: Projector, goals: Gesture[]) {
  const { rig, q, motion } = s
  const velocity = new Float64Array(DOF)
  const fingers = motion.tracks.map((_, i) => goals.find(g => g.note.finger === i + 1))
  const scale = motion.scale
  const bound = (x: number, low: number, high: number) => clamp(x, low, high) - x
  // Seed the forearm rotation and heading inside the MyoHand joint limits.
  q[3] = -.62
  q[26] = -.36
  for (let pass = 0; pass < 3800; pass++) {
    rig.evaluate(q)
    s.force.fill(0)
    for (let i = 0; i < 5; i++) {
      const body = s.bodies[3 * i + 2], { a, b } = body
      const g = fingers[i]
      if (!g) {
        s.direction(body, 1, 0, Math.max(0, 23 * scale - b.y), 0, false)
        // Keep idle fingers loosely curled instead of pushing them to
        // their abduction limits to clear the black keys.
        const k = 6 + 4 * i
        const yaw = i === 3 ? .01 : (3 - i) * .1
        s.force[k + 1] -= 100 * (q[k + 1] - yaw)
        s.force[k + 2] -= 35 * (q[k + 2] - .65)
        s.force[k + 3] -= 35 * (q[k + 3] - .24)
        continue
      }
      const margin = i === 4 ? 3.5 : .3
      const dx = bound(b.x, g.key.x - margin, g.key.x + margin)
      const dy = g.surface - spreadDepth * travelAt(g.key, b.z) - b.y
      // Allow the longer fingers to reach toward the sharps while
      // keeping the thumb on the supported part of the key.
      const dz = i ? bound(b.z, SHARP_FRONT + 5, -3) : bound(b.z, -FRONT_MARGIN - .9, -FRONT_MARGIN)
      s.direction(body, 1, dx, dy, dz, false)
      // The thumb joint must clear the adjacent natural as the pad moves inward.
      s.direction(body, 0, 0, Math.max(0, (i ? 11 : 11.5) * scale - a.y), 0, false)
      if (i) {
        const curl = Math.min(0, a.z - b.z)
        s.direction(body, 1, 0, 0, curl, false)
        s.direction(body, 0, 0, 0, -curl, false)
        const joint = 9 + 4 * i
        s.force[joint] -= 150 * Math.max(0, q[joint] - q[joint - 1] * .9)
      }
    }
    // Prefer a straight wrist. Let the forearm roll more freely than
    // the wrist bends sideways as the fingertips find support.
    s.force[3] -= 10 * q[3]
    s.force[4] -= 320 * q[4]
    for (let k = 0; k < DOF; k++) {
      const gain = k < 3 ? .045 : k < 6 || k === 26 ? .000002 : .00002
      velocity[k] = .93 * velocity[k] + gain * s.force[k]
      q[k] += velocity[k]
    }
    constrain(q, scale, true)
  }
  return q.slice()
}

function fitSpread(s: Projector) {
  const m = s.motion
  // Only move the whole hand together when no other voice needs support.
  for (const thumb of m.tracks[0]) {
    const goals = m.tracks.flatMap(track => {
      const g = closest(track, thumb.contact)
      return g && Math.abs(g.contact - thumb.contact) < .001 && Math.abs(g.lift - thumb.lift) < .001 ? [g] : []
    })
    if (goals.length < 3 || goals.some(g => g.key.black) || Math.abs(thumb.key.x - goals.at(-1)!.key.x) < 145 * m.scale) continue
    const overlap = m.tracks.some(track => track.some(g => !goals.includes(g) &&
      g.lift > thumb.contact - .2 && g.contact < thumb.lift + .2))
    if (overlap) continue
    s.q = priorAt(m, thumb.note.start)
    const pose = spreadPose(s, goals)
    const thumbZ = s.rig.evaluate(pose).points[0][3].z
    m.spread = true
    const start = Math.max(0, Math.floor((thumb.contact - .2) * RATE) + PRE)
    const end = Math.min(m.controls.length, Math.ceil((thumb.lift + .2) * RATE) + PRE)
    for (let i = start; i < end; i++) {
      const time = (i - PRE) / RATE
      const flight = Math.max(0, thumb.contact - time, time - thumb.lift)
      const weight = 1 - smooth((flight - .04) / .16)
      if (!weight) continue
      const row = m.controls[i]
      for (let k = 0; k < DOF; k++) row[k] += weight * (pose[k] - row[k])
      row[1] += weight * (targetAt(thumb, time, thumbZ).y - thumb.surface + spreadDepth * travelAt(thumb.key, thumbZ))
    }
  }
}

function polish(s:Projector) {
  const { motion: m, rig } = s
  for (let k = 0; k < m.controls.length; k++) {
    const t = (k - PRE) / RATE, q = (s.q = m.controls[k])
    const goals = m.tracks.map((track) => closest(track, t))
    for (let n = 0; n < 32; n++) {
      let error = 0
      for (let j = 0; j < 5; j++) {
        const i = n % 2 ? 4 - j : j, g = goals[i]
        const dt = g ? Math.max(g.contact - t, t - g.lift, 0) : 1
        rig.root(q)
        const p = rig.digit(q, i)
        if(dt>=.036){
          const dy=padRadius(i+1,m.scale)+15-p.y
          if(dy>0){
            s.force.fill(0)
            s.direction(s.bodies[3*i+2],1,0,1,0,true)
            s.freeDirections()
            s.apply(.7*dy/(.05+s.norm()))
            constrain(q,m.scale)
          }
          continue
        }
        const weight = 1 - smooth(dt / 0.036)
        const key = g.key
        const x = (g.deep ? (key.tailLeft+key.tailRight)/2 : targetX(g)) - p.x
        const margin = g.deep ? .03 : key.black ? 2 : 2.8
        const dx = x - clamp(x, -margin, margin)
        const dz = (g.contactZ ?? clamp(p.z, key.black || g.deep ? -135 : -44, key.black ? SHARP_CONTACT_FRONT : g.deep ? -70 : -FRONT_MARGIN)) - p.z
        const dy = targetAt(g, t, p.z).y - p.y
        const curl = i ? Math.max(0,p.z-rig.points[i][2].z+1) : 0
        error = Math.max(error, weight * Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz),curl))
        s.aim(i, p, dx, dy, dz, 0.8 * weight)
        if(curl) {
          s.force.fill(0)
          s.direction(s.bodies[3*i+2],1,0,0,-1,true)
          s.direction(s.bodies[3*i+2],0,0,0,1,true)
          s.freeDirections()
          s.apply(.65*weight*curl/(.01+s.norm()))
        }
        if(i===3 && (!goals[4]||goals[4].contact>t+.03||goals[4].lift<t-.03))q[23]=Math.min(q[23],q[19]-.03)
        constrain(q, m.scale)
      }
      if(error<.08)break
    }
  }
}
