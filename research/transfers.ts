import { score } from './controlled-passage.ts'
export { score }
import { assess, choicesOf, simulateFingering } from '../src/engine/ergonomics.ts'
import { poseAt } from '../src/engine/motion.ts'
import { HZ, simulate, solve, type Result } from '../src/engine/simulate.ts'
import { PARTS } from '../src/engine/hand.ts'
import { STRIDE } from '../src/engine/stress.ts'
import { defaults, type PinMap } from '../src/engine/types.ts'

function phraseIds(measure: number) {
  const phrase = measure === 1 ? '56,53,49' : '55,51,46'
  const line = score.notes.filter((n) => n.staff === 2)
  const start = line.findIndex(
    (_, i) =>
      line
        .slice(i, i + 3)
        .map((n) => n.pitch)
        .join() === phrase,
  )
  if (start < 0) throw Error('Check the source measure.')
  return line.slice(start, start + 3).map((n) => n.id)
}

// Pin both control phrases; the free solver can now avoid the crossing.
function referenceTake() {
  const pins: PinMap = {}
  for (const measure of [1, 2]) {
    phraseIds(measure).forEach((id, i) => { pins[id] = { side: 'left', finger: [3, 2, 3][i] } })
  }
  return solve(score, defaults, pins)
}

export function compareTransfers(measure = 1, before = referenceTake()) {
  const prior = choicesOf(before)
  const ids = phraseIds(measure)
  if (ids.map((id) => prior[id].finger).join() !== '3,2,3') throw Error('Expected a 3-2-3 control.')
  const after = simulateFingering(score, defaults, { ...prior, [ids[0]]: { side: 'left', finger: 1 } }, before)
  if (!assess(before).possible || !assess(after).possible) throw Error('Both takes must pass replay.')
  return { before, after, ids }
}

// Recompute Cartesian derivatives independently from actual 360 Hz fingertip
// samples. All quantities are in SI except the unitless load channels.
export function sample(r: Result, frame: number, finger: number) {
  const m = r.motions.find((m) => m.side === 'left')!
  const get = (i: number) => poseAt(m, i / HZ)
  const tip = (p: ReturnType<typeof get>) => p.chains[finger - 1].points[3]
  const pose = get(frame),
    a = tip(get(frame - 1)),
    b = tip(pose),
    c = tip(get(frame + 1))
  const k = HZ ** 2 / 1000
  const x = (a.x - 2 * b.x + c.x) * k,
    y = (a.y - 2 * b.y + c.y) * k,
    z = (a.z - 2 * b.z + c.z) * k
  const axis = pose.axes![6 + (finger - 1) * 4 + 3]
  const start = frame * STRIDE
  return {
    speed: (Math.hypot(c.x - a.x, c.z - a.z) * HZ) / 2000,
    total: Math.hypot(x, y, z),
    horizontal: Math.hypot(x, z),
    lateral: x,
    across: Math.abs(x * axis.x + y * axis.y + z * axis.z),
    transfer: r.measures.transfer[start + 3 * finger - 1],
    hand: Math.max(...r.measures.transfer.subarray(start, start + PARTS)),
  }
}

export function twoTouches(interval: number, repeatKey = false) {
  // Retain the supplied pitches, velocities and source IDs, including
  // nonzero IDs to exercise the excerpt path.
  const notes = [score.notes[4], score.notes[repeatKey ? 4 : 5]].map((n, i) => ({
    ...n,
    id: score.notes[4 + i].id,
    start: i * interval,
    end: i * interval + 0.16,
  }))
  const snippet = { ...score, notes, pedal: [] }
  const settings = { ...defaults, mode: 'left' as const }
  const free = simulate(snippet, settings)
  const index = { side: 'left' as const, finger: 2 }
  const fixed = simulateFingering(snippet, settings, { [notes[0].id]: index, [notes[1].id]: index }, free)
  return { free, fixed }
}
