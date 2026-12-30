import { Matrix3, Quaternion, Vector3 } from 'three'
import { forearmGap } from './collisions.ts'
import { DOF } from './hand.ts'
import { HZ, RATE, type HandMotion } from './motion.ts'
import { upper } from './myo-upper.ts'
import { clamp, sides, smooth, type Side } from './types.ts'

// L5 registration to the key lip in mm. Keep the bench fixed across replays.
export const seat = new Vector3(0, -95, 450)
const vec = (v: number[]) => new Vector3().fromArray(v)
function chain(data: typeof upper.spine) {
  return data.hinges.map(([driver, gain, ...values]) => ({
    driver,
    gain,
    anchor: vec(values),
    axis: vec(values.slice(3)).normalize(),
  }))
}
const chains = { spine: chain(upper.spine), left: chain(upper.left), right: chain(upper.right) }
type Transform = { rotation: Quaternion; offset: Vector3 }

// Each joint's pivot stays fixed during its rotation. The extracted axes are
// in the common zero-pose frame, including the coupled scapular rotations.
function forward(base: Transform, hinges: ReturnType<typeof chain>, q: number[]) {
  const rotation = base.rotation.clone(),
    offset = base.offset.clone()
  const step = new Quaternion(),
    tmp = new Vector3()
  const joints = hinges.map(({ anchor, axis, driver, gain }) => {
    const pivot = anchor.clone().applyQuaternion(rotation).add(offset)
    const direction = axis.clone().applyQuaternion(rotation).multiplyScalar(gain)
    rotation.multiply(step.setFromAxisAngle(axis, gain * q[driver]))
    offset.subVectors(pivot, tmp.copy(anchor).applyQuaternion(rotation))
    return { pivot, direction, driver }
  })
  return { rotation, offset, joints }
}

export function torsoPose(spine: number[]) {
  return forward({ rotation: new Quaternion(), offset: seat }, chains.spine, spine)
}
export function armPose(base: Transform, side: Side, q: number[]) {
  const { rotation, offset, joints } = forward(base, chains[side], q)
  const wrist = vec(upper[side].wrist).applyQuaternion(rotation).add(offset)
  return { shoulder: joints[11].pivot, elbow: joints[14].pivot, wrist, joints }
}

const rest = [1.12, 0.34, 0.25, 1.3, 1.35]
export function fitArm(base: Transform, side: Side, target: Vector3, roll: number, previous?: number[]) {
  const q = previous?.slice() ?? rest.slice()
  const limits = upper[side].limits
  q[4] = clamp(rest[4] + roll, limits[4][0], limits[4][1])
  let pose = armPose(base, side, q)
  let closest = { q: q.slice(), ...pose, residual: pose.wrist.distanceTo(target) }
  const error = new Vector3()
  const jac = Array.from({ length: 4 }, () => new Vector3())
  const tmp = new Vector3(),
    gram = new Matrix3()
  // Damped least squares. Sum every dependent hinge into its driver's
  // Jacobian column before solving for the four independent arm angles.
  for (let iter = 0; iter < 18; iter++) {
    error.subVectors(target, pose.wrist)
    jac.forEach((v) => v.setScalar(0))
    for (const { pivot, direction, driver } of pose.joints) {
      if (driver < 4) jac[driver].sub(tmp.subVectors(pose.wrist, pivot).cross(direction))
    }
    gram.identity().multiplyScalar(36)
    const bias = jac.map((v, k) => {
      const a = v.toArray()
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) gram.elements[3 * i + j] += a[i] * a[j]
      // Bias only the redundant motion, once per frame, toward a relaxed elbow.
      const step = iter ? 0 : (rest[k] - q[k]) * (previous ? 0.018 : 0.2)
      error.addScaledVector(v, -step)
      return step
    })
    error.applyMatrix3(gram.invert())
    // Preserve the step direction near full extension. If a target is
    // unreachable keep the closest iterate instead of oscillating at a stop.
    const delta = jac.map((v, k) => bias[k] + v.dot(error))
    const scale = 0.25 / Math.max(0.25, ...delta.map(Math.abs))
    delta.forEach((v, k) => {
      q[k] = clamp(q[k] + v * scale, limits[k][0], limits[k][1])
    })
    pose = armPose(base, side, q)
    const residual = pose.wrist.distanceTo(target)
    if (residual < 0.015) return { q, ...pose, residual }
    if (residual < closest.residual) closest = { q: q.slice(), ...pose, residual }
  }
  return closest
}

function wristAt(m: HandMotion, i: number) {
  const k = DOF * ((i * HZ) / RATE - m.firstFrame!)
  return { point: new Vector3().fromArray(m.frames!, k), roll: m.frames![k + 3] }
}

type ArmSample = Omit<ReturnType<typeof fitArm>, 'joints'>
type ElbowLifts = Record<Side, Float64Array>

// Keep one over/under order through a crossing. Favor the higher arm and
// the one with more leverage: a 100 mm elbow rise moves the sleeve at
// the closest point by about 100 times its fraction from the wrist.
function elbowLifts(left: ArmSample[], right: ArmSample[]) {
  const count = left.length
  let lifts: ElbowLifts | undefined
  const pair = { s: 0, t: 0, x: 0, y: 0, z: 0 }
  const ramp = Math.round(.3 * RATE)
  for (let i = 0; i < count; i++) {
    const start = i
    let preference = 0, depth = 0
    while (i < count) {
      const gap = forearmGap(left[i], right[i], pair)
      if (gap > 3) break
      preference += (3 - gap) * (pair.y + 100 * (pair.s - pair.t))
      depth = Math.max(depth, -gap)
      i++
    }
    if (!depth) continue
    lifts ??= { left: new Float64Array(count), right: new Float64Array(count) }
    const path = preference > 0 ? lifts.left : lifts.right
    for (let j = Math.max(0, start - ramp); j < Math.min(count, i + ramp); j++) {
      const weight = smooth(1 - Math.max(0, start - j, j - i + 1) / ramp)
      path[j] = Math.max(path[j], weight * Math.min(1, (depth + 3) / 35))
    }
  }
  return lifts
}

export const reachTolerance = 1 // mm at the wrist hinge
export function upperBody(motions: HandMotion[], duration: number, plannedLifts?: ElbowLifts) {
  const count = Math.round(duration * RATE) + 1
  const spine = new Float32Array(count * 3)
  const arms: Partial<Record<Side, Float32Array>> = {}
  // Both arms share one slowly moving lumbar chain. A symmetric Hann
  // window allows the trunk to anticipate travel without following each note.
  // A keyboard span alone misses a cross-body reach or a hand placed
  // deep between sharps. Reserve extension before a fast excursion so the
  // elbow can stay flexed as the hand reverses direction.
  const reach = Array.from({ length: count }, (_, i) =>
    Math.max(
      0,
      ...motions.map((m) => {
        const p = wristAt(m, i).point
        const shoulder = vec(upper[m.side].hinges[11].slice(2, 5)).add(seat)
        return p.distanceTo(shoulder)
      }),
    ),
  )
  const reserve = Math.round(0.28 * RATE)
  const path = Array.from({ length: count }, (_, i) => {
    const wrists = motions.map((m) => wristAt(m, i).point.x)
    const center = wrists.reduce((a, b) => a + b, 0) / Math.max(wrists.length, 1)
    const span = Math.max(0, ...wrists) - Math.min(0, ...wrists)
    const outer = Math.max(0, ...wrists.map(Math.abs))
    const extension = Math.max(...reach.slice(Math.max(0, i - reserve), i + reserve + 1))
    const lean =
      -0.052 -
      Math.max(
        Math.max(0, span - 460) * 0.00036 + Math.max(0, outer - 480) * 0.00045,
        (extension - 490) * 0.0016,
      )
    return [clamp(lean, -0.31, 0), clamp(center * 0.00047, -0.32, 0.32), clamp(-center * 0.0004, -0.23, 0.23)]
  })
  const window = Math.round(0.55 * RATE)
  for (let i = 0; i < count; i++) {
    const mean = [0, 0, 0]
    for (let j = -window; j <= window; j++) {
      const weight = (1 + Math.cos((Math.PI * j) / window)) / (2 * window)
      const row = path[clamp(i + j, 0, count - 1)]
      for (let k = 0; k < 3; k++) mean[k] += row[k] * weight
    }
    spine.set(mean, i * 3)
  }
  const bases = path.map((_, i) => torsoPose(Array.from(spine.subarray(i * 3, i * 3 + 3))))
  const fitted: Partial<Record<Side, ArmSample[]>> = {}
  for (const m of motions) {
    let last: number[] | undefined
    fitted[m.side] = bases.map((base, i) => {
      const { point, roll } = wristAt(m, i)
      const { q, shoulder, elbow, wrist, residual } = fitArm(base, m.side, point, roll, last)
      last = q
      return { q, shoulder, elbow, wrist, residual }
    })
  }
  const lifts = plannedLifts ?? (fitted.left && fitted.right && elbowLifts(fitted.left, fitted.right))
  let maxResidualMm = 0,
    peakTime = 0,
    travelMm = 0,
    reversalMm = 0,
    effort = 0,
    wristSquared = 0
  for (const m of motions) {
    const data = (arms[m.side] = new Float32Array(count * 5))
    const { humerus, forearm } = upper[m.side]
    const samples = bases.map((base, i) => {
      const { point, roll } = wristAt(m, i)
      let sample = fitted[m.side]![i]
      const lift = lifts?.[m.side][i]
      if (lift) {
        // Seed the redundant shoulder rotation and elevation together, then
        // solve back to the same wrist. Never trade reach for clearance.
        const seed = sample.q.slice()
        const delta = (upper[m.side].limits[2][1] - seed[2]) * lift
        seed[1] = Math.min(upper[m.side].limits[1][1], seed[1] + .5 * delta)
        seed[2] += delta
        const raised = fitArm(base, m.side, point, roll, seed)
        if (raised.residual < reachTolerance && raised.elbow.y > sample.elbow.y) sample = raised
      }
      const { q, shoulder, elbow, wrist, residual } = sample
      if (residual > maxResidualMm) {
        maxResidualMm = residual
        peakTime = i / RATE
      }
      data.set(q, i * 5)
      return [point, shoulder.lerp(elbow, 0.5), wrist.lerp(elbow, 0.5)]
    })
    const acceleration = new Vector3()
    for (let i = 1; i < count; i++) {
      const prev = samples[i - 1],
        curr = samples[i],
        next = samples[i + 1]
      travelMm += prev[0].distanceTo(curr[0])
      if (next) {
        const squared = (j: number) =>
          acceleration.addVectors(prev[j], next[j]).addScaledVector(curr[j], -2).lengthSq() *
          (RATE ** 2 / 1000) ** 2
        wristSquared += squared(0)
        effort += humerus * squared(1) + forearm * squared(2)
      }
      // Excess distance over a straight 200 ms segment, using sliding
      // windows to avoid depending on the alignment of the beat.
      const half = Math.round(0.1 * RATE)
      if (i >= half && i + half < count) {
        const a = samples[i - half][0],
          b = samples[i + half][0]
        reversalMm += (a.distanceTo(curr[0]) + b.distanceTo(curr[0]) - a.distanceTo(b)) / half
      }
    }
  }
  const n = Math.max(1, (count - 2) * motions.length)
  const rmsWrist = Math.sqrt(wristSquared / n)
  const load = Math.sqrt(effort / n)
  const penalty = Math.min(15, 0.95 * load + (0.06 * reversalMm) / Math.max(1, duration * motions.length))
  const summary = {
    maxResidualMm,
    peakTime,
    travelMm,
    reversalMm,
    rmsWrist,
    load,
    penalty,
    reachable: maxResidualMm <= reachTolerance,
  }
  return { spine, arms, lifts, summary }
}

export type Body = ReturnType<typeof upperBody>
export function bodyAt(body: Body, time: number) {
  const f = clamp(time * RATE, 0, body.spine.length / 3 - 1)
  function angles(data: Float32Array, k: number) {
    const start = Math.floor(f) * k,
      end = Math.ceil(f) * k
    return Array.from({ length: k }, (_, j) => data[start + j] + (f % 1) * (data[end + j] - data[start + j]))
  }
  const base = torsoPose(angles(body.spine, 3))
  const arms: Partial<Record<Side, ReturnType<typeof armPose>>> = {}
  for (const side of sides) {
    const q = body.arms[side]
    if (q) arms[side] = armPose(base, side, angles(q, 5))
  }
  return { base, arms }
}
