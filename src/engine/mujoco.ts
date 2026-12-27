import { action, strikeForce } from './contact.ts'
import { DOF, neutral, padRadius } from './hand.ts'
import { OFF, ON, PIVOT, strokeTime, surfaceAt } from './keyboard.ts'
import { poseAt, RATE, targetAt } from './motion.ts'
import type { Result } from './simulate.ts'
import { constrain } from './trajectory.ts'
import type { Side } from './types.ts'

export interface KeyLoad {
  id: number
  pitch: number
  finger: number
  target: number[]
  forceN: number
}

export interface StressFrame {
  time: number
  q: number[]
  errorMm: number
  residualNm: number
  residualByJointNm: number[]
  activation: number[]
  passiveN: number[]
  tensionN: number[]
  keyTorqueNm: number[]
}

export interface MuscleFeedback {
  issues: string[]
  muscles: string[]
  joints: string[]
  frames: StressFrame[]
  starts: { errorMm: number; cost: number; converged: boolean; penetrationMm: number }[]
  selected: number
}

// Reconstruct the written key motion, not the replay's possibly abbreviated
// holds. A cheaper early release must not improve a fingering's load estimate.
export function stressRequest(result: Result, side: Side, start: number, end: number,
  placements?: ReadonlyMap<number, { x: number; z: number }>) {
  const motion = result.motions.find(m => m.side === side)
  if (!motion || result.settings.scale !== 1) throw Error('Select a playing hand at 100% MyoHand scale.')
  if (!(start >= -.1 && end - start >= .001 && end <= result.duration && end - start <= 2))
    throw Error('Select up to two seconds of the replay.')
  const notes = new Map(result.score.notes.map(n => [n.id, n]))
  const gestures = motion.tracks.flat().map(g => {
    const note = notes.get(g.note.id)!
    const stroke = strokeTime(note.velocity), release = .04
    const { x, z } = placements?.get(note.id) ?? g.note.target
    return { ...g, x, z, stroke, release, contact: note.start - ON * stroke, lift: note.end + OFF * release }
  })
  const count = Math.min(120, Math.ceil((end - start) * RATE * 2))
  const frames = Array.from({ length: count + 1 }, (_, i) => {
    const time = start + (end - start) * i / count
    const keys: KeyLoad[] = []
    for (const g of gestures) {
      if (time < g.contact || time > g.lift) continue
      const { key, x, z, note } = g
      if (surfaceAt(x, z) !== key) throw Error(`Contact outside key ${key.pitch} at ${time.toFixed(3)} s.`)
      const forceN = time <= g.contact + g.stroke ? strikeForce(key, z, g.stroke)
        : action.resistanceN * (key.front - PIVOT) / (z - PIVOT)
      keys.push({ id: note.id, pitch: key.pitch, finger: note.finger,
        target: [x, targetAt(g, time, z).y, z], forceN })
    }
    return { time, keys, q: Array.from(poseAt(motion, time).q!) }
  })
  const bounds = [-Infinity, Infinity].map(value => {
    const q = new Float64Array(DOF).fill(value)
    constrain(q, 1)
    return Array.from(q)
  })
  return { side, frames, bounds, neutral: Array.from(neutral({ x: 0, z: 0 }, side, 1)),
    radii: Array.from({ length: 5 }, (_, i) => padRadius(i + 1, 1)) }
}

export async function muscleFeedback(request: ReturnType<typeof stressRequest>, signal?: AbortSignal): Promise<MuscleFeedback> {
  const response = await fetch('http://127.0.0.1:8765/stress', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request), signal,
  })
  if (!response.ok) throw Error(`MuJoCo ${response.status}: ${await response.text()}`)
  const data: MuscleFeedback = await response.json()
  const vector = (a: number[], length: number) => Array.isArray(a) && a.length === length && a.every(Number.isFinite)
  if (!Array.isArray(data.issues) || !data.starts?.[data.selected] || !Array.isArray(data.frames) ||
    data.frames.length !== request.frames.length || !data.muscles?.length || !data.joints?.length ||
    data.frames.some((f, i) => f.time !== request.frames[i].time || !vector(f.q, DOF) ||
      ![f.keyTorqueNm, f.residualByJointNm].every(a => vector(a, data.joints.length)) ||
      ![f.activation, f.passiveN, f.tensionN].every(a => vector(a, data.muscles.length)) ||
      ![f.errorMm, f.residualNm].every(Number.isFinite)))
    throw Error('Invalid MuJoCo feedback.')
  return data
}
