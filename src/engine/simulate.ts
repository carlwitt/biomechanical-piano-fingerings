import { StressRecorder, STRIDE, valueAt } from './stress.ts'
import { Keyboard } from './keyboard.ts'
import { motionFor, poseAt, padsOf } from './motion.ts'
import { plan } from './planner.ts'
import { defaults, sides } from './types.ts'
import type { Source, Strike, Score, Settings, PedalSpan, Note } from './types.ts'

export const HZ = 360
export const TOLERANCE = .06

export function ringingEnd(n: Note, pedal: PedalSpan[] = []) {
  return pedal.find(p => p.start <= n.end && p.end > n.end)?.end ?? n.end
}

export function soundingError(input: Note, hit: Note, pedal?: PedalSpan[]) {
  return 1000 * ((ringingEnd(hit, pedal) - hit.start) - (ringingEnd(input, pedal) - input.start))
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

export function simulate(score: Score, settings: Settings = defaults) {
  const end = score.notes.reduce((t, n) => Math.max(t, n.end), score.pedal?.at(-1)?.end ?? 0)
  if (!Number.isFinite(end) || end > 600 || score.notes.length > 10000)
    throw Error('Choose a shorter excerpt, up to 10 minutes and 10,000 notes.')
  const solution = plan(score.notes, settings, score.pedal)
  const motions = sides.flatMap(side => motionFor(solution, side, settings.scale) ?? [])
  const duration = Math.ceil((end + .18) * 10) / 10
  const frames = Math.ceil(duration * HZ) + 1
  // Signed, normalized key displacements: left negative and right positive.
  const depths = new Int8Array(frames * 88)
  const board = new Keyboard()
  const recorder = new StressRecorder(frames, HZ, settings.scale)
  for (let frame = -Math.ceil(.11 * HZ); frame <= frames; frame++) {
    const t = frame / HZ
    const poses = motions.map(m => poseAt(m, t))
    if (frame < frames) board.step(poses.flatMap(padsOf), t, 1 / HZ)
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
  const quality = compare(score.notes, strikes, score.pedal)
  let collisionFrames = 0
  let maxCollision = 0
  let maxAcceleration = 0
  const framesWithMeasures = recorder.data.collision.length / STRIDE
  for (let frame = 0; frame < framesWithMeasures; frame++) {
    let frameCollision = 0
    for (let part = 0; part < STRIDE; part++) {
      frameCollision = Math.max(frameCollision, valueAt(recorder.data, 'collision', frame, part))
      maxAcceleration = Math.max(maxAcceleration, valueAt(recorder.data, 'acceleration', frame, part))
    }
    if (frameCollision > 0) collisionFrames++
    maxCollision = Math.max(maxCollision, frameCollision)
  }
  const viability = {
    collisionFree: collisionFrames === 0,
    accelerationBounded: maxAcceleration < 5000,
    collisionFrames,
    maxCollision,
    maxAcceleration,
  }
  return { score, settings, duration, depths, solution, motions, strikes, sounding, quality,
    measures: recorder.data, viability }
}
export type Result = ReturnType<typeof simulate>
