import { armRadius, fingertipBodies, forearmContacts, forearmGap, keyPenetrations, nativePairs, nearPairs, PALM, PARTS } from './collisions.ts'
import type { Capsule, Pair } from './collisions.ts'
import { DOF, padRadius } from './hand.ts'
import { ON, surfaceAt, surfaceHeightAt, type Key } from './keyboard.ts'
import { HZ, RATE, closest, targetAt, poseAt, type HandMotion } from './motion.ts'
import { bodyAt, upperBody } from './upper-body.ts'
import { palmCenter } from './stress.ts'
import { constrain, Projector } from './trajectory.ts'
import { smooth, clamp, mix } from './types.ts'
import { chordClearance } from './clearance.ts'
import type { PhysicalCache } from './physical-cache.ts'

// Engineering limits in m/s². Applied to the kinematics before the
// independent replay. They are not measurements of a player's capacity.
export const bounds = { digit: 80, palm: 30, wrist: 25 }
export const angularLimit = (k: number) => (k < 6 || k === 26 ? 350 : 1000)
export const accelerationLimit = (part: number) =>
  part % PARTS < PALM ? bounds.digit : part % PARTS === PALM ? bounds.palm : bounds.wrist

const WIDTH = PARTS * 3
const buffer = Math.ceil(0.12 * HZ)
type Row = Float64Array

class Path extends Projector {
  positions: Row
  frames: Row
  lift?: Row
  constructor(m: HandMotion, count: number) {
    super(m)
    this.positions = new Float64Array(count * WIDTH)
    const frames = (this.frames = new Float64Array(count * DOF))
    for (let i = 0; i < count; i++) frames.set(poseAt(m, (i - buffer) / HZ).q!, i * DOF)
    m.frames = frames
    m.firstFrame = -buffer
    for (let i = 0; i < count; i++) this.locate(i)
  }
  // Only the airborne wrist follows the elbow up. Ease back to the
  // original trajectory before any finger starts bearing weight again.
  followElbow(values: Row) {
    if (!values.some(Boolean)) return
    this.lift = new Float64Array(this.frames.length / DOF)
    for (let i = 0; i < this.lift.length; i++) {
      const t = (i - buffer) / HZ
      const f = clamp(t * RATE, 0, values.length - 1)
      const lift = mix(values[Math.floor(f)], values[Math.ceil(f)], f % 1)
      if (!lift) continue
      let free = Infinity
      for (const track of this.motion.tracks) {
        const g = closest(track, t)
        if (g) free = Math.min(free, Math.max(g.contact - t, t - g.lift))
      }
      if (free <= 0) continue
      this.lift[i] = armRadius.forearm * lift * smooth(free / .12)
      this.frames[i * DOF + 1] += this.lift[i]
      this.locate(i)
    }
  }
  wristForce(x: number, y: number, z: number, weight: number) {
    this.force.fill(0)
    this.force[0] = x * weight
    this.force[1] = y * weight
    this.force[2] = z * weight
  }
  load(i: number, native = false) {
    this.q = this.frames.subarray(i * DOF, i * DOF + DOF)
    this.rig.evaluate(this.q, native)
  }
  locate(i: number) {
    this.load(i)
    let k = i * WIDTH
    const points = this.rig.points,
      pos = this.positions
    for (let f = 0; f < 5; f++)
      for (let j = 1; j <= 3; j++) {
        const p = points[f][j]
        pos[k++] = p.x
        pos[k++] = p.y
        pos[k++] = p.z
      }
    const p = palmCenter(this.pose)
    pos[k++] = p.x
    pos[k++] = p.y
    pos[k++] = p.z
    pos.set(this.q.subarray(0, 3), k)
  }
  // Diffuse curvature only where the actual Cartesian acceleration
  // would exceed its limit. A convex update preserves all joint ranges.
  fair(i: number) {
    const pos = this.positions
    let ratio = 0
    for (let j = 0; j < PARTS; j++) {
      const k = i * WIDTH + j * 3
      const x = pos[k - WIDTH] + pos[k + WIDTH] - 2 * pos[k]
      const y = pos[k + 1 - WIDTH] + pos[k + 1 + WIDTH] - 2 * pos[k + 1]
      const z = pos[k + 2 - WIDTH] + pos[k + 2 + WIDTH] - 2 * pos[k + 2]
      const limit = (accelerationLimit(j) * 1000) / HZ ** 2
      ratio = Math.max(ratio, (x * x + y * y + z * z) / (limit * limit))
    }
    for (let k = 3; k < DOF; k++) {
      const j = i * DOF + k,
        q = this.frames
      const angular = ((q[j - DOF] + q[j + DOF] - 2 * q[j]) * HZ ** 2) / angularLimit(k)
      ratio = Math.max(ratio, angular * angular)
    }
    if (ratio < 0.94) return false
    const alpha = 0.5 * (1 - 0.88 / Math.sqrt(ratio)),
      q = this.frames
    for (let k = i * DOF; k < (i + 1) * DOF; k++) q[k] += alpha * (q[k - DOF] + q[k + DOF] - 2 * q[k])
    this.locate(i)
    return true
  }
  support(t:number) {
    const {motion:m,rig,q}=this
    let changed=false
    for(let i=0;i<5;i++){
      const g=closest(m.tracks[i],t)
      if(!g||t<g.contact-.003||t>g.lift+.003) continue
      const {key}=g,p=rig.points[i][3],joint=rig.points[i][2]
      const x=g.deep ? (key.tailLeft+key.tailRight)/2 : key.x
      const margin = g.deep ? .28 : key.black ? 3 : 4
      const dx=clamp(p.x,x-margin,x+margin)-p.x
      const dz=(g.sustainDepth ? g.contactZ! : clamp(p.z, key.black||g.deep?-142:-47,key.black?-69:g.deep?-64:-3))-p.z
      const goal=targetAt(g,t,p.z).y
      const dy=goal-p.y
      const curl=i ? Math.max(0,p.z-joint.z-.2) : 0
      const side=g.deep ? clamp(joint.x,key.tailLeft+4.5,key.tailRight-4.5)-joint.x:0
      if(Math.abs(dx)+Math.abs(dz)+Math.abs(side)+curl<.01 && dy>=-.09 && dy<=.23)continue
      this.aim(i,p,dx,dy,dz,.65)
      if(Math.abs(side)>.01){
        this.force.fill(0)
        this.direction(this.bodies[3*i+2],0,1,0,0,false)
        this.freeDirections()
        this.apply(.48*side/(.01+this.norm()))
      }
      if(curl) {
        this.force.fill(0)
        this.direction(this.bodies[3*i+2],1,0,0,-1,true)
        this.direction(this.bodies[3*i+2],0,0,0,1,true)
        this.freeDirections()
        this.apply(.55*curl/(.01+this.norm()))
      }
      constrain(q,m.scale)
      changed=true
    }
    return changed
  }
  raise(body: Capsule, u: number, delta: number) {
    this.force.fill(0)
    this.direction(body, u, 0, 1, 0, true)
    this.freeDirections()
    if (this.norm() < 0.08) {
      this.force[1] = 1
    }
    this.apply(delta / (this.norm() + 0.015))
  }
}

// Project the interpolated, pressure-controlled samples themselves.
// Neither MIDI events nor recorded measurements are modified here.
export function refine(motions: HandMotion[], frames: number, cache?: PhysicalCache) {
  if (!motions.length) return
  const n = frames + 2 * buffer,
    paths = motions.map((m) => new Path(m, n))
  const bodies = paths.flatMap((p) => p.bodies),
    depths = new Float32Array(88)
  const native = paths.flatMap((p) => p.rig.native)
  const keyBodies = fingertipBodies(bodies, native)
  // Follow each projected wrist while keeping the slower elbow path from
  // the arm fit. The replay refits both arms to the corrected trajectory.
  const fit = paths.length === 2 ? upperBody(motions, (frames - 1) / HZ) : undefined
  if (fit?.lifts) for (const path of paths) path.followElbow(fit.lifts[path.motion.side])
  const elbows = fit && Array.from({ length: fit.spine.length / 3 }, (_, i) => {
    const { arms } = bodyAt(fit, i / RATE)
    return { left: arms.left!.elbow, right: arms.right!.elbow }
  })
  const arms = elbows && {
    left: { wrist: paths[0].rig.wrist, elbow: elbows[0].left.clone() },
    right: { wrist: paths[1].rig.wrist, elbow: elbows[0].right.clone() },
  }
  const pair = { s: 0, t: 0, x: 0, y: 0, z: 0 }
  const owner = (a: Capsule) => (a.id < PARTS ? paths[0] : paths[paths.length - 1])
  const left = motions.find(m => m.side === 'left')?.clearance
  const right = motions.find(m => m.side === 'right')?.clearance
  function limit(t: number, goal: HandMotion['clearance']) {
    if (!goal) return Infinity
    const elapsed = Math.min(t - goal.start, goal.end - t)
    // Ease the new constraint in to preserve the strike and release motion.
    // The full trial also tests a small allowance around either edge of the hold.
    const nominal = 10 * ON
    if (goal.limit < 0) {
      if (elapsed < -chordClearance.transition) return Infinity
      const duringTransition = nominal - (nominal - chordClearance.brush) *
        smooth((elapsed + chordClearance.transition) / chordClearance.transition)
      return duringTransition + (goal.limit - chordClearance.brush) * smooth(elapsed / .12)
    }
    if (elapsed <= 0) return Infinity
    return nominal - smooth(elapsed / .12) * (nominal - goal.limit)
  }
  let dirty = false
  function separate(a: Capsule, b: Capsule, v: Pair, d: number, depth: number) {
    if (d < 1e-8) return
    const A = owner(a),
      B = owner(b)
    A.force.fill(0)
    B.force.fill(0)
    A.direction(a, v.s, v.x / d, v.y / d, v.z / d, A === B)
    B.direction(b, v.t, -v.x / d, -v.y / d, -v.z / d, A === B)
    A.freeDirections()
    B.freeDirections()
    const step = (depth + 0.18) / (A.norm() + (A === B ? 0 : B.norm()) + 0.002)
    A.apply(step)
    if (A !== B) B.apply(step)
    dirty = true
  }
  function separateArm(body: Capsule, v: Pair, d: number, depth: number) {
    const hand = owner(body), arm = paths[body.id < PARTS ? 1 : 0]
    const x = d ? v.x / d : 0, y = d ? v.y / d : 1, z = d ? v.z / d : 0
    hand.force.fill(0)
    hand.direction(body, v.s, x, y, z, false)
    hand.freeDirections()
    arm.wristForce(x, y, z, v.t - 1)
    // Several neighbouring links can press on the same wrist in one pass.
    const step = (.5 * depth + .1) / (hand.norm() + arm.norm() + .002)
    hand.apply(step)
    arm.apply(step)
    dirty = true
  }
  const touched = new Set<Capsule>()
  let correct=false,now=0
  function clear(body: Capsule, key: Key, u: number, mm: number) {
    if (touched.has(body)) return
    if(correct){
      const f=Math.floor((body.id%PARTS)/3)
      if(f<5){
        const g=closest(owner(body).motion.tracks[f],now)
        if(g && now>g.contact-.003 && now<g.lift+.003 && g.key!==key)return
      }
    }
    touched.add(body)
    const path = owner(body)
    const finger = Math.floor((body.id % PARTS) / 3)
    const support = path.motion.lateralClearance && finger < 5
      ? closest(path.motion.tracks[finger], now)
      : undefined
    if (support && now >= support.contact - .010 && now <= support.lift && support.key !== key) {
      // Clear the neighboring key towards the intended key so the finger
      // can keep bearing weight while the wrist and the other digits move.
      const towardsKey = Math.sign(support.key.x - key.x)
      path.force.fill(0)
      path.direction(body, u, .5 * towardsKey, 1, 0, false)
      path.freeDirections()
      path.apply((mm + .22) / (.015 + path.norm()))
    } else {
      path.raise(body, u, mm + .22)
    }
    dirty = true
  }
  function project(i: number, first: boolean) {
    dirty = false
    const t = (i - buffer) / HZ
    now=t
    const limits = [limit(t, left), limit(t, right)] as const
    const clearance = limits.some(Number.isFinite)
    // A neighbouring key can yield under the side of a finger. Leave a
    // five percent margin below escapement for unplanned key movement.
    // The independent replay calculates actual travel from all contacts.
    depths.fill(ON - 0.05)
    touched.clear()
    for (const path of paths) {
      path.load(i, true)
      path.updatePalm()
      for (let j = 0; j < 5; j++) {
        const g = closest(path.motion.tracks[j], t)
        if (clearance) {
          if (g && t >= g.contact - .006 && t <= g.lift + (path.motion.coordinated?.006:g.release)) depths[g.key.pitch - 21] = 1
          continue
        }
        const p = path.rig.points[j][3]
        const bottom = p.y - padRadius(j + 1, path.rig.scale)
        if (bottom >= 12) continue
        const k = surfaceAt(p.x, p.z)
        if (!k || surfaceHeightAt(k, p.z) <= bottom) continue
        if (!g || g.key.pitch !== k.pitch || t < g.contact - 0.006 || t > g.lift + 0.006) continue
        const id = k.pitch - 21
        depths[id] = 1
      }
    }
    if(correct)for(const path of paths){
      if(path.motion.coordinated && path.support(t))dirty=true
    }
    // Reuse only a clean first projection. Always recheck the arms (the
    // elbow fit can change far away), acceleration and all later corrections.
    const frame = i - buffer
    const memo = first && !correct && !clearance && cache && frame >= 0 && frame < cache.clear.length ? cache : undefined
    const clean = memo?.check(frame, paths, depths)
    if (!clean) {
      nearPairs(bodies, 0, separate)
      nativePairs(native, separate)
    }
    if (arms && elbows) {
      const f = clamp(t * RATE, 0, elbows.length - 1)
      const a = elbows[Math.floor(f)], b = elbows[Math.ceil(f)]
      arms.left.elbow.lerpVectors(a.left, b.left, f % 1)
      arms.right.elbow.lerpVectors(a.right, b.right, f % 1)
      forearmContacts(keyBodies, arms, 1, separateArm)
      const gap = forearmGap(arms.left, arms.right, pair)
      if (gap < 2) {
        // At the cuffs the elbow has little leverage. Project the remaining
        // separation onto both wrists, with the elbow ends held fixed.
        const d = Math.hypot(pair.x, pair.y, pair.z)
        const x = d ? pair.x / d : 0, z = d ? pair.z / d : 0
        const y = d ? pair.y / d : arms.left.elbow.y > arms.right.elbow.y ? 1 : -1
        paths[0].wristForce(x, y, z, 1 - pair.s)
        paths[1].wristForce(x, y, z, pair.t - 1)
        const step = (.5 * (2 - gap) + .1) / (paths[0].norm() + paths[1].norm() + .002)
        paths[0].apply(step)
        paths[1].apply(step)
        dirty = true
      }
    }
    if (!clean || dirty) keyPenetrations(keyBodies, depths, clear, clearance ? limits : undefined)
    if (memo) memo.clear[frame] = Number(!dirty)
    if (dirty)
      for (const path of paths) {
        constrain(path.q, path.rig.scale, path.motion.spread, path.lift?.[i])
        path.locate(i)
      }
    return dirty
  }

  // Revisit only frames affected by a projection and their neighbours.
  const active = new Uint8Array(n).fill(1)
  const previous = paths.map(() => new Float64Array(DOF))
  const coordinated = motions.some(m => m.coordinated)
  for (let pass = 0; pass < 600; pass++) {
    correct = coordinated && pass < 60
    if (pass === 60 && coordinated) active.fill(2)
    let count = 0
    for (let k = 1; k < n - 1; k++) {
      const i = pass % 2 ? n - k - 1 : k
      if (!active[i]) continue
      const check = active[i] > 1 || pass === 0
      active[i] = 0
      let changed = false
      for (const path of paths) if (path.fair(i)) changed = true
      if ((check || changed) && pass < 380) {
        const spread = !correct && pass > 4 && pass % 5 === 0
        if (spread)
          for (let h = 0; h < paths.length; h++)
            previous[h].set(paths[h].frames.subarray(i * DOF, i * DOF + DOF))
        if (project(i, pass === 0)) {
          active[i] = 2
          changed = true
          // At key edges the local surface height jumps by 12 mm. Begin
          // clearing the obstacle several samples before we reach it.
          if (spread)
            for (let h = 0; h < paths.length; h++) {
              const path = paths[h],
                delta = previous[h]
              for (let k = 0; k < DOF; k++) delta[k] = path.frames[i * DOF + k] - delta[k]
              if (!delta.some((v) => Math.abs(v) > 1e-8)) continue
              const width = pass < 30 ? 11 : 17
              for (let j = Math.max(1, i - width + 1); j < Math.min(n - 1, i + width); j++) {
                if (i === j) continue
                const weight = Math.cos((Math.PI * 0.5 * (i - j)) / width) ** 2
                const q = path.frames.subarray(j * DOF, j * DOF + DOF)
                for (let k = 0; k < DOF; k++) q[k] += weight * delta[k]
                constrain(q, path.rig.scale, path.motion.spread, path.lift?.[j])
                path.locate(j)
                active[j] = 2
              }
            }
        }
      }
      if (changed) {
        active[i - 1] ||= 1
        active[i + 1] ||= 1
        count++
      }
    }
    if (!count) break
  }
  return fit?.lifts
}
