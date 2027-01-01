import { DOF, lengths, neutral, Rig, padRadius, limits, rad } from './hand.ts'
import type { Chain, NativeLink } from './hand.ts'
import { attackLead, betweenSharps, keyFor, OFF, SHARP_FLAT_FRONT, SHARP_FRONT, WIDTH, strokeTime, travelAt } from './keyboard.ts'
import { clearanceTime, MIN_HOLD } from './transfer.ts'
import type { Pad, Key, ContactRegion } from './keyboard.ts'
import { clamp, mix, smooth, sign } from './types.ts'
import type { Point, Side, Wrist, Fingering, PedalSpan, Source } from './types.ts'
import type { Plan, Anchor } from './planner.ts'

export interface Gesture {
  note: Fingering
  contact: number
  lift: number
  stroke: number
  surface: number
  key: Key
  release: number
  deep?: boolean
  position?: 'front' | 'over'
  exchange?: boolean
  contactZ?: number
  sustainDepth?: boolean
  holdDepth?: number
}
export const HZ = 360
export const RATE = 60
export const PRE = 15
export interface HandMotion {
  lateralClearance?: boolean
  side: Side
  scale: number
  manoLengths?: number[][]
  anchors: Anchor[]
  tracks: Gesture[][]
  controls: Float64Array[]
  frames?: Float64Array
  firstFrame?: number
  coordinated?: boolean
  spread?: boolean
  clearance?: { start: number; end: number; limit: number }
}
export interface HandPose {
  side: Side
  wrist: Wrist & { y?: number }
  scale: number
  chains: Chain[]
  q?: Float64Array
  palm?: Float64Array
  axes?: Point[]
  native?: NativeLink[]
}

export function motionFor(
  plan: Plan,
  side: Side,
  scale: number,
  pedal: PedalSpan[] = [],
  manoLengths?: number[][],
): HandMotion | undefined {
  const anchors = plan.anchors[side]
  if (!anchors.length) return
  const nextTouches = new Map<number, number>()
  const maxLifts = new Map<number, number>()
  for (let i = plan.assignments.length - 1; i >= 0; i--) {
    const n = plan.assignments[i]
    const next = nextTouches.get(n.pitch)
    if (next != null) maxLifts.set(n.id, next - 0.008)
    nextTouches.set(n.pitch, n.start - attackLead(strokeTime(n.velocity)))
  }
  const tracks: Gesture[][] = Array.from({ length: 5 }, () => [])
  // During a thumb crossing, choose both targets together. Keep the
  // releasing thumb near the lip and give the incoming pad room behind it.
  const thumbDepth = new Map<number, number>()
  let previous: Fingering | undefined
  for (const n of plan.assignments) {
    if (n.finger !== 1) continue
    if (previous && previous.side !== n.side && previous.end >= n.start - attackLead(strokeTime(n.velocity))) {
      const other = keyFor(previous.pitch)!, key = keyFor(n.pitch)!
      const crossing = (other.x - key.x) * sign(n.side)
      if (!key.black && !other.black && crossing > 0 && crossing <= WIDTH) {
        thumbDepth.set(previous.id, -3)
        thumbDepth.set(n.id, SHARP_FRONT + 2 * padRadius(1, scale))
      }
    }
    previous = n
  }
  for (const n of plan.assignments) {
    if (n.side !== side) continue
    const key = keyFor(n.pitch)!,
      stroke = strokeTime(n.velocity),
      contact = n.start - attackLead(stroke)
    const track = tracks[n.finger - 1],
      prev = track.at(-1)
    if (prev) prev.lift = Math.min(prev.lift, contact - clearanceTime(prev.note, n))
    const lift = Math.min(maxLifts.get(n.id) ?? Infinity, n.end + 0.012)
    track.push({
      note: n,
      key,
      stroke,
      contact,
      contactZ: thumbDepth.get(n.id),
      lift,
      surface: key.top + padRadius(n.finger, scale),
      release: 0.04,
    })
  }
  for (const track of tracks)
    for (const g of track) {
      g.lift = Math.max(g.lift, g.note.start + MIN_HOLD)
      g.release = Math.min(0.04, Math.max(0.018, (g.lift - g.note.start - 0.4 * g.stroke) / 1.1))
    }
  // A wrist must be free to leave the last chord before a leap.
  for (const track of tracks)
    for (const g of track) {
      const idx = upperBound(anchors, g.note.start + 0.001, (n) => n.time)
      const start = anchors[Math.max(0, idx - 1)]
      for (let j = idx; j < anchors.length && anchors[j].time < g.lift + 0.21; j++) {
        const next = anchors[j],
          dx = Math.abs(start.x - next.x)
        const dist = Math.hypot(dx, 0.52 * (next.z - start.z))
        if (dist < 53 * scale) continue
        const lead = clamp(0.027 + 0.00075 * dist, 0.06, 0.24)
        g.lift = Math.min(g.lift, Math.max(g.note.start + 0.044, next.time - lead))
      }
      g.release = Math.min(0.04, Math.max(0.018, (g.lift - g.note.start - 0.4 * g.stroke) / 1.1))
    }
  for (const [i, track] of tracks.entries())
    for (const a of track) {
      for (let j = 0; j < 5; j++) {
        if (i === j) continue
        const next = tracks[j][upperBound(tracks[j], a.note.start + 0.012, (b) => b.note.start)]
        if (!next || next.contact > a.lift + 0.125) continue
        const lead = clearanceTime(a.note, next.note)
        if (lead) {
          a.lift = Math.max(a.note.start + 0.044, Math.min(a.lift, next.contact - lead))
        }
      }
    }
  // Anticipate a short grace note when the next hand position would
  // otherwise place one long finger through its neighbour.
  for (let i = 1; i < 5; i++)
    for (const a of tracks[i]) {
      const duration = a.note.end - a.note.start
      if (duration > 0.085 || duration < 0.045) continue
      for (let j = 1; j < 5; j++) {
        if (i === j) continue
        const next = tracks[j][upperBound(tracks[j], a.note.start + 0.012, (b) => b.note.start)]
        if (!next || next.note.start - a.note.start > 0.09) continue
        if ((next.key.x - a.key.x) * sign(side) * Math.sign(j - i) >= 0) continue
        a.contact -= 0.035
        a.lift = a.note.start + 0.002
        a.release = 0.02
        next.contact += 0.015
        break
      }
    }
  // For a large pedalled chord, let the little finger strike first and
  // lift into the damper pedal before the index reaches the upper voice.
  for (const a of tracks[4]) {
    const b = closest(tracks[1], a.note.start)
    if (!b || Math.abs(a.note.start - b.note.start) > 0.012) continue
    if (Math.abs(b.key.x - a.key.x) < 100 * scale) continue
    if (!pedal.some((p) => p.start <= a.contact - 0.055 && p.end >= a.note.end)) continue
    a.contact -= 0.048
    a.lift = a.note.start - 0.01
    a.release = 0.02
    b.contact += 0.048
  }
  // With the thumb and little finger on black keys an octave apart,
  // the middle fingers can reach a natural through its wide tail.
  for (let i = 1; i < 4; i++)
    for (const g of tracks[i]) {
      if (g.key.black || g.key.tailRight - g.key.tailLeft < 12.5) continue
      const a = closest(tracks[0], g.note.start),
        b = closest(tracks[4], g.note.start)
      if (
        a?.key.black &&
        b?.key.black &&
        Math.abs(a.key.x - b.key.x) > 145 &&
        Math.abs(g.note.start - a.note.start) < 0.012 &&
        Math.abs(g.note.start - b.note.start) < 0.012
      )
        g.deep = true
    }
  return { side, scale, manoLengths, anchors, tracks, controls: [] }
}

// When one hand repeats a natural and the other plays across it, give
// the repeating finger the front and let the other hand reach over it.
// Only adjust a fresh trial. Keep the plan and all finger assignments intact.
export function separateRepeatedKey(motions: HandMotion[], withinScore = false) {
  if (motions.length !== 2) return false
  // In a full reference replay, find the sustained repetition even if
  // the same hand plays unrelated material before and after it.
  let repeated: Gesture[] = []
  let front = motions[0]
  for (const m of motions) {
    const line = m.tracks.flat().sort((a, b) => a.contact - b.contact)
    for (let i = 0; i < line.length;) {
      const key = line[i].key
      let j = i + 1
      while (j < line.length && line[j].key === key && line[j].contact - line[j - 1].lift < .25) j++
      const count = j - i
      if (!key.black && count > repeated.length && (count === line.length || (withinScore && count >= 6))) {
        front = m
        repeated = line.slice(i, j)
      }
      i = j
    }
  }
  if (repeated.length < 3) return false
  const first = repeated[0], start = first.note.start - .2, stop = repeated.at(-1)!.note.end + .01
  const back = motions.find(m => m !== front)!
  const over = back.tracks.flat().filter(g => g.note.start >= start && g.note.start <= stop)
  if (!over.some(g => g.key.x <= first.key.x) || !over.some(g => g.key.x >= first.key.x)) return false
  for (const m of motions) {
    const near = m === front
    m.anchors = m.anchors.map(a => a.time < start || a.time > stop ? a : ({
      ...a,
      x: a.x + sign(m.side) * (near ? 25 : 15) * m.scale,
      z: a.z + (near ? 50 : -60) * m.scale,
    }))
    m.clearance = { start: start - .15, end: stop + .15, limit: .25 }
  }
  positionCrossing(repeated, over)
  return true
}

export function positionCrossing(front: Gesture[], over: Gesture[]) {
  const first = front[0]
  for (const g of front) {
    g.position = 'front'
    g.contactZ = -8
  }
  for (const g of over) {
    g.position = 'over'
    if (g.key.black) continue
    // Leave room to approach the first exchange from the preceding phrase.
    if (g.key === first.key) g.contactZ = first.note.start > .2 && g.note.start < first.note.start ? -35 : -45
    else if (g.note.finger === 1) g.contactZ = -39
    else {
      g.deep = true
      g.contactZ = -115
    }
  }
}

// The reach estimate can place a natural behind the bevel. Compare that
// position with a front strike instead of forcing either one on the IK.
export function gapTargets(motions: HandMotion[], deep: boolean) {
  let available = false
  for (const m of motions) for (const track of m.tracks.slice(1, 4)) for (const g of track) {
    if (!betweenSharps(g.key) || g.contactZ !== undefined || (!g.deep && g.note.target.z > SHARP_FLAT_FRONT)) continue
    available = true
    g.deep = deep
    if (deep) g.contactZ = Math.min(g.note.target.z, SHARP_FLAT_FRONT - padRadius(g.note.finger, m.scale))
  }
  return available
}

// Try the written release before accepting a convenient early lift. Preserve
// the key's return interval and never ask one finger for simultaneous contacts.
// IK and measured replay decide whether the longer holds are viable together.
export function restoreHolds(motions: HandMotion[], notes: Source[]) {
  // Separated fingers can stay in contact longer before the key resets.
  const clearance = (g: Gesture) => g.position ? .002 : .008
  const gestures = motions.flatMap(m => m.tracks.flat())
  const ends = new Map(notes.map(n => [n.id, n.end]))
  const nextKey = new Map<number, number>()
  const latest = new Map<number, number>()
  for (const g of gestures.sort((a, b) => b.note.start - a.note.start)) {
    latest.set(g.note.id, (nextKey.get(g.note.pitch) ?? Infinity) - clearance(g))
    nextKey.set(g.note.pitch, g.contact)
  }
  let changed = false
  for (const m of motions) for (const track of m.tracks) {
    for (const [i, g] of track.entries()) {
      const end = ends.get(g.note.id)
      if (end === undefined || g.lift < g.note.start + MIN_HOLD) continue
      const lift = Math.min(end + OFF * .04, latest.get(g.note.id)!,
        (track[i + 1]?.contact ?? Infinity) - clearance(g))
      if (lift <= g.lift + 1 / HZ) continue
      g.lift = lift
      g.release = clamp((lift - g.note.start - .4 * g.stroke) / 1.1, .018, .04)
      changed = true
    }
  }
  return changed
}

// Split support, not the attack. Do this after release/reattack planning so
// the two pads can overlap on the depressed key without asking it to reset.
export function substituteFingers(m: HandMotion) {
  const reach = (finger: number) => (m.manoLengths?.[finger - 1] ?? lengths(finger, 1)).reduce((a, b) => a + b)
  for (const g of m.tracks.flat()) {
    const { note, key } = g
    const second = note.substitution
    if (!second || g.exchange) continue
    const middle = (note.start + note.end) / 2
    const overlap = Math.min(.055, (note.end - note.start) / 4)
    const track = m.tracks[second - 1]
    const index = upperBound(track, middle, other => other.note.start)
    const previous = track[index - 1], next = track[index]
    const contact = middle - overlap
    const lift = Math.min(note.end + OFF * .04, (next?.contact ?? Infinity) - .008)
    if (overlap < MIN_HOLD || (previous && previous.lift > contact) ||
        lift < middle + overlap || g.lift < middle) continue
    m.coordinated = true
    const front = key.black ? -74 : -12
    const back = key.black ? -99 : -36
    // The shorter finger takes the near end of the key.
    const firstInFront = note.finger === 1 || (second !== 1 && reach(note.finger) < reach(second))
    g.deep = false
    g.exchange = true
    g.contactZ = firstInFront ? front : back
    g.lift = middle + overlap
    g.release = .04
    track.splice(index, 0, {
      note: { ...note, finger: second, substitution: undefined, start: middle },
      key, contact, lift, stroke: .04, release: .04,
      surface: key.top + padRadius(second, m.scale),
      exchange: true, contactZ: firstInFront ? back : front,
    })
  }
}

function upperBound<T>(array: T[], t: number, when: (element: T) => number) {
  let lo = 0,
    hi = array.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (when(array[mid]) <= t) lo = mid + 1
    else hi = mid
  }
  return lo
}

function seed(m: HandMotion, t: number) {
  const a = m.anchors,
    i = upperBound(a, t, (e) => e.time)
  if (!i || i === a.length) return neutral(a[Math.max(0, i - 1)], m.side, m.scale)
  const p = a[i - 1],
    n = a[i]
  const move = clamp(0.14 + Math.abs(n.x - p.x) * 0.0008, 0.14, 0.42)
  const u = smooth((t - Math.max(p.time, n.time - move)) / Math.min(n.time - p.time, move))
  return neutral({ x: mix(p.x, n.x, u), z: mix(p.z, n.z, u) }, m.side, m.scale)
}

export function priorAt(m: HandMotion, t: number) {
  const q = seed(m, t)
  const anchor = m.anchors[Math.max(0,upperBound(m.anchors,t+.08,a=>a.time)-1)] as Anchor & {height?:number}
  if(anchor.height)q[1]=anchor.height*m.scale
  const a = closest(m.tracks[0], t),
    b = closest(m.tracks[4], t)
  if (a && b) {
    const dt = Math.max(a.contact - t, t - a.lift, b.contact - t, t - b.lift, 0)
    const span = Math.abs(a.key.x - b.key.x) / m.scale
    const u = smooth((span - 122) / 38) * (1 - smooth(dt / 0.16))
    if (u > 0) {
      q[0] = mix(q[0], (a.key.x + b.key.x) / 2 + 4 * sign(m.side), u)
      q[1] = mix(q[1], 61 * m.scale, u)
      q[2] = mix(q[2], m.scale * 70 + (a.key.black ? -59 : 0), u)
      const spread = [-7, -7, 11, 34, 17, 22, -18, 8, 8, 35, 18, 8, 5, 40, 22, 7, -4, 40, 20, 12, -15, 14, 9]
      for (let k = 3; k < 26; k++) q[k] = mix(q[k], spread[k - 3] * rad, u)
      const index = closest(m.tracks[1], t)
      // A black-key octave with a wide index-to-little span needs
      // pronation and a straighter little finger before the descent.
      if (a.key.black && b.key.black && index?.key.black) {
        const d = Math.max(dt, index.contact - t, t - index.lift)
        const wide = smooth((Math.abs(index.key.x - b.key.x) / m.scale - 90) / 12) * (1 - smooth(d / 0.13)) * u
        q[0] = mix(q[0], (a.key.x + b.key.x) / 2 + 34 * sign(m.side), wide)
        q[1] = mix(q[1], 36 * m.scale, wide)
        q[2] = mix(q[2], 8, wide)
        const reach = [-18, 3, 1, 31, 8, 9, -8, 22, 15, 0, 64, 0, 7, 35, 22, 0, 7, 35, 22, 0, -15, 0, 0, 9]
        for (let k = 3; k < 27; k++) q[k] = mix(q[k], reach[k - 3] * rad, wide)
      }
    }
  }
  return q
}
export function closest(track: Gesture[], t: number) {
  const i = upperBound(track, t, (g) => g.contact)
  const a = track[i - 1],
    b = track[i]
  return b && (!a || b.contact - t < t - a.lift) ? b : a
}

// A constant velocity through the two sensing levels, with eased entry
// to the hold and release. Continue smoothly into the free-flight arc.
export function targetAt(g: Gesture, t: number, z: number) {
  const travel = travelAt(g.key, z)
  const dt = t - g.contact,
    remain = g.lift - t
  const approach = dt < 0
  const flight = Math.max(0, -dt, -remain)
  const stroke = approach ? g.stroke : g.release
  if (flight > 0) {
    const h = 17 - g.key.top,
      duration = Math.min(0.076, (2.4 * h * stroke) / travel)
    const u = clamp(flight / duration, 0, 1)
    const rise = h * smooth(u) + (travel / stroke) * duration * u * (1 - u) ** 2
    return { y: g.surface + rise, weight: 1 - smooth(u) }
  }
  const depth = (u: number) => (u <= 0.7 ? u : u < 1.26 ? 0.98 - (1.26 - u) ** 2 / 1.12 : 0.98)
  const relief = g.holdDepth === undefined ? 0 :
    (0.98 - g.holdDepth) * smooth((t - g.note.start - .045) / .08)
  return { y: g.surface - travel * Math.min(depth(dt / g.stroke), depth(remain / g.release), .98 - relief), weight: 1 }
}

// Interpolate generalized coordinates with a uniform cubic B-spline.
// Each pose is reconstructed with the same FK used by the optimizer.
export function interpolate(m: HandMotion, t: number) {
  const s = clamp(t * RATE + PRE, 1, m.controls.length - 2.00001)
  const i = Math.floor(s),
    u = s - i,
    v = 1 - u
  const a = (v * v * v) / 6,
    b = (4 - 6 * u * u + 3 * u * u * u) / 6,
    c = (4 - 6 * v * v + 3 * v * v * v) / 6,
    d = (u * u * u) / 6
  const q = new Float64Array(DOF),
    ctrl = m.controls
  for (let k = 0; k < DOF; k++)
    q[k] = a * ctrl[i - 1][k] + b * ctrl[i][k] + c * ctrl[i + 1][k] + d * ctrl[i + 2][k]
  return q
}

export function poseAt(m: HandMotion, t: number, rotations?: Float64Array): HandPose {
  const rig = new Rig(m.side, m.scale, m.manoLengths)
  rig.rotations = rotations
  if (m.frames) {
    const f = clamp(t * HZ - m.firstFrame!, 0, m.frames.length / DOF - 1)
    const a = DOF * Math.floor(f),
      u = f - Math.floor(f)
    const q = m.frames.slice(a, a + DOF)
    if (u > 0) for (let k = 0; k < DOF; k++) q[k] = mix(q[k], m.frames[a + DOF + k], u)
    return rig.pose(q)
  }
  const q = interpolate(m, t)
  rig.root(q)
  const jac = new Float64Array(4)
  for (let i = 0; i < 5; i++) {
    const g = closest(m.tracks[i], t)
    if (!g || t < g.contact - 0.1 || t > g.lift + 0.1) continue
    let tip = rig.digit(q, i)
    const goal = targetAt(g, t, tip.z)
    if (!goal.weight) continue
    const goalWeight = goal.weight
    const origin = tip.y
    for (let pass = 0; pass < 4; pass++) {
      const e = mix(origin, targetAt(g, t, tip.z).y, goalWeight) - tip.y
      if (Math.abs(e) < 1e-5) break
      let norm = 2
      for (let j = 0; j < 4; j++) {
        const k = 6 + 4 * i + j,
          [min, hi] = limits[k - 3],
          lo = k === 8 ? 0 : k === 6 ? -33 * rad : min
        const d = rig.gradient(k, tip, 0, 1, 0)
        jac[j] = d * smooth((d * e < 0 ? q[k] - lo : hi - q[k]) / 0.04)
        norm += jac[j] * d
      }
      for (let j = 0; j < 4; j++) {
        const k = 6 + 4 * i + j,
          [min, hi] = limits[k - 3],
          lo = k === 8 ? 0 : k === 6 ? -33 * rad : min
        q[k] = clamp(q[k] + (jac[j] * e) / norm, lo, hi)
      }
      tip = rig.digit(q, i)
    }
  }
  return rig.pose(q)
}

// The thumb IP hinge is transverse to the nail. Its signed axis follows
// the narrow playing edge through opposition and mirrors with the hand.
function thumbLateral(pose: HandPose) {
  const axis = pose.axes?.[9]
  return axis ? axis.y * sign(pose.side) : 0
}
const SIDEWAYS = .45
export const thumbOnSide = (pose: HandPose) => thumbLateral(pose) >= SIDEWAYS

export function contactRegion(pose: HandPose, i: number): ContactRegion {
  const [,, joint, tip] = pose.chains[i].points
  const nail = pose.native?.[15 + i]?.a
  const onNail = !!nail && nail.y < tip.y - 1.5 * pose.scale
  if (i === 0) {
    const lateral = thumbLateral(pose)
    // A thumb resting on its side meets the key with the edge of its nail.
    if (onNail) return lateral >= SIDEWAYS ? 'thumb nail' : 'nail'
    const forward = (joint.y - tip.y) / Math.hypot(joint.x - tip.x, joint.y - tip.y, joint.z - tip.z)
    // The playing patch lies between the lateral edge and the end of the thumb.
    return lateral >= SIDEWAYS && .8 * lateral + .6 * forward >= .7 ? 'thumb edge' : 'side'
  }
  if (onNail || tip.y >= joint.y || tip.z - joint.z > Math.tan(10 * rad) * (joint.y - tip.y)) return 'nail'
  return 'pad'
}

export function padsOf(pose: HandPose): Pad[] {
  return pose.chains.map((chain, i) => ({
    side: pose.side,
    finger: i + 1,
    point: chain.points[3],
    region: contactRegion(pose, i),
    radius: padRadius(i + 1, pose.scale),
  }))
}
