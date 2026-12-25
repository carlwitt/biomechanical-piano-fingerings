import { StressRecorder } from './stress.ts'
import { Keyboard } from './keyboard.ts'
import { keyBodiesOf } from './collisions.ts'
import { motionFor, poseAt, padsOf, HZ } from './motion.ts'
import { plan, type Plan } from './planner.ts'
import { optimize } from './trajectory.ts'
import { defaults, sides } from './types.ts'
import type { Source, Strike, Score, Settings, PedalSpan, Note, PinMap } from './types.ts'
import { assess, motionLoad } from './assessment.ts'
import { pedalTiming } from './pedal.ts'

import { refine } from './refine.ts'
import { validate } from './validation.ts'
export { HZ }
export const TOLERANCE = .06

export function ringingEnd(n: Note, pedal: PedalSpan[] = []) {
  return pedal.find(p => p.start <= n.end && p.end > n.end)?.end ?? n.end
}

export function soundingError(input: Note, hit: Note, pedal?: PedalSpan[]) {
  return 1000 * ((ringingEnd(hit, pedal) - hit.start) - (ringingEnd(input, pedal) - input.start))
}

// A simultaneous unison needs one key to sound through the longer voice.
// Count uncovered time once per key, stopping at a genuine reattack.
function sharedShortfallMs(score: Score, pairs: (Strike | null)[]) {
  if (!score.unisons) return 0
  const next = new Map<number, number>()
  let seconds = 0
  for (let i = score.notes.length - 1; i >= 0; i--) {
    const n = score.notes[i], hit = pairs[i]
    if (score.unisons[n.id] && hit) {
      const end = Math.min(n.end, next.get(n.pitch) ?? Infinity)
      const shortfall = end - ringingEnd(hit, score.pedal)
      if (shortfall > 1 / HZ) seconds += shortfall
    }
    next.set(n.pitch, n.start)
  }
  return Math.round(1000 * seconds)
}

// Compare individual attacks, independent of the planned finger. Each
// simulated strike can account for at most one source note.
export function compare(notes: Source[], strikes: Strike[], pedal?: PedalSpan[]) {
  const byPitch = new Map<number, Strike[]>()
  for (const hit of strikes) {
    if (!byPitch.has(hit.pitch)) byPitch.set(hit.pitch, [])
    byPitch.get(hit.pitch)!.push(hit)
  }
  let matched = 0, timing = 0, velocity = 0, duration = 0, sounding = 0
  const pairs = notes.map(note => {
    const queue = byPitch.get(note.pitch)
    const i = queue?.findIndex(hit => Math.abs(hit.start - note.start) <= TOLERANCE) ?? -1
    if (!queue || i < 0) return null
    const hit = queue.splice(i, 1)[0]
    matched++
    timing += Math.abs(hit.start - note.start)
    velocity += Math.abs(hit.velocity - note.velocity)
    duration += Math.abs((hit.end - hit.start) - (note.end - note.start))
    sounding += Math.abs(soundingError(note, hit, pedal))
    return hit
  })
  const extra = Array.from(byPitch.values()).flat().sort((a, b) => a.start - b.start)
  return { pairs, matched, extra, timing: matched ? timing * 1000 / matched : null,
    sounding: matched ? sounding / matched : null, duration: matched ? duration * 1000 / matched : null, velocity: matched ? velocity / matched : null }
}

// Keep the solo fingering prior at its reference hand size. The full
// inverse kinematics and replay always use the requested scale.
export function planningSettings(settings: Settings) {
  return { ...settings, scale: settings.mode === 'both' ? settings.scale : settings.scale / defaults.scale }
}

// Compare both hands around changes. Leave context on both sides for
// approach, braking and recovery. Keep the beam's exact holds and anchors.
function trial(score: Score, settings: Settings, solution: Plan, first: number, last: number) {
  let start = Math.max(0, Math.floor(first - 1))
  const end = Math.ceil(last + 1)
  // Include the beginnings of notes sustained into the comparison.
  for (const n of score.notes)
    if (n.start < start && n.end > first - .35) start = Math.max(0, Math.floor(n.start - .012))
  const inRange = (n: Note) => n.start >= start && n.start < end
  const shift = <T extends { start: number; end: number }>(n: T) => ({
    ...n, start: Math.max(n.start - start, 0), end: Math.min(n.end, end) - start,
  })
  const excerpt = { ...score, notes: score.notes.filter(inRange).map(shift),
    pedal: score.pedal?.filter(p => p.end > start && p.start < end).map(shift) }
  const anchors = (side: 'left' | 'right') => solution.anchors[side]
    .filter(a => a.time >= start && a.time < end).map(a => ({ ...a, time: a.time - start }))
  const result = replay(excerpt, settings, { ...solution, assignments: solution.assignments.filter(inRange).map(shift),
    anchors: { left: anchors('left'), right: anchors('right') } })
  const load = motionLoad(result, Math.floor((first - start - .35) * HZ), Math.ceil((last - start + .35) * HZ))
  return { possible: assess(result).possible, load, shortfall: result.quality.sharedShortfallMs }
}

export function choosePlan(score: Score, settings: Settings, pins?: PinMap): Plan {
  checkSize(score)
  const proposal = plan(score.notes, planningSettings(settings), score.pedal, (proposal, reference, first, last) => {
    const a = trial(score, settings, proposal, first, last)
    const b = trial(score, settings, reference, first, last)
    if (a.possible !== b.possible) return a.possible
    if (a.shortfall !== b.shortfall) return a.shortfall < b.shortfall
    return a.load <= b.load
  }, pins, score.unisons)
  if (!score.unisons) return proposal

  // During a hand crossing a pad can rebound onto an already sounding key.
  // Try lifting it before that second contact. Re-run the entire keyboard
  // with the same fingers and keep the change only if all strikes pass.
  const test = replay(score, settings, proposal)
  if (test.quality.extra.length) {
    for (const hit of test.quality.extra.slice(-3).reverse()) {
      const touch = proposal.assignments.findLast(n => n.side === hit.side && n.finger === hit.finger &&
        n.pitch === hit.pitch && n.start < hit.start && hit.start < n.end)
      if (!touch) continue
      const next = { ...proposal, assignments: proposal.assignments.map(n =>
        n === touch ? { ...n, end: hit.start } : n) }
      const result = replay(score, settings, next)
      if (assess(result).possible && result.quality.sharedShortfallMs <= test.quality.sharedShortfallMs) return next
    }
  }
  // A complete attack list can still truncate the longer voice. Try
  // neighboring digits on that hand without disturbing any user pins.
  if (test.quality.sharedShortfallMs) {
    for (const n of proposal.assignments) {
      if (!score.unisons[n.id] || pins?.[n.id]?.finger) continue
      for (const finger of [n.finger + 1, n.finger - 1]) {
        if (finger < 1 || finger > 5) continue
        const fixed = { ...pins, [n.id]: { side: n.side, finger, overrideStaff: !!n.handPin } }
        let next: Plan
        try {
          next = plan(score.notes, planningSettings(settings), score.pedal, undefined, fixed, score.unisons)
        } catch {
          continue
        }
        const result = replay(score, settings, next)
        if (assess(result).possible && result.quality.sharedShortfallMs < test.quality.sharedShortfallMs) return next
      }
    }
  }
  return proposal
}

function checkSize(score: Score) {
  const end = score.notes.reduce((t, n) => Math.max(t, n.end), score.pedal?.at(-1)?.end ?? 0)
  if (!Number.isFinite(end) || end > 600 || score.notes.length > 10000)
    throw Error('Choose a shorter excerpt, up to 10 minutes and 10,000 notes.')
  return end
}

export function simulate(score: Score, settings: Settings = defaults, proposal?: Plan) {
  return replay(score, settings, proposal ?? choosePlan(score, settings))
}

function replay(score: Score, settings: Settings, solution: Plan) {
  const end = checkSize(score)
  const motions = sides.flatMap(side => motionFor(solution, side, settings.scale, score.pedal) ?? [])
  const duration = Math.ceil((end + .18) * 10) / 10
  optimize(motions,duration)
  const frames = Math.ceil(duration * HZ) + 1
  refine(motions,frames)
  // Signed, normalized key displacements: left negative and right positive.
  const depths = new Int8Array(frames * 88)
  const board = new Keyboard()
  const recorder = new StressRecorder(frames, HZ, settings.scale)
  for (let frame = -Math.ceil(.11 * HZ); frame <= frames; frame++) {
    const t = frame / HZ
    const poses = motions.map(m => poseAt(m, t))
    if (frame < frames) board.step(poses.flatMap(padsOf), t, 1 / HZ, poses.flatMap(keyBodiesOf))
    if (frame >= -1) recorder.sample(frame, poses, board.depths)
    if (frame === frames) break
    if (frame < 0) continue
    for (let k = 0; k < 88; k++) {
      if (board.depths[k] > 0) {
        const direction = board.owners[k]?.side === 'left' ? -1 : 1
        depths[frame * 88 + k] = Math.round(board.depths[k] * 127) * direction
      }
    }
  }
  const strikes = board.strikes.sort((a, b) => a.start - b.start || a.pitch - b.pitch)
  // Dampers affect the ringing strings. The physical key releases in
  // strikes remain intact for MIDI note-offs and for the quality report.
  const sounding = strikes.map(n => ({ ...n, end: ringingEnd(n, score.pedal) }))
  const matched = compare(score.notes, strikes, score.pedal)
  const quality = { ...matched, sharedShortfallMs: sharedShortfallMs(score, matched.pairs) }
  const viability = validate(recorder.data, motions, quality.matched === score.notes.length && !quality.extra.length)
  return { score, settings, duration, depths, solution, motions, strikes, sounding, quality, pedaling: pedalTiming(score),
    measures: recorder.data, viability }
}
export type Result = ReturnType<typeof simulate>
