import {coordinate} from './coordination.ts'
import type { MuscleScorer } from './muscles.ts'
import { naturalScaleContacts, scaleRun, scalePenalty } from './scale.ts'
import { handoffs } from './transfer.ts'
import { bodyAt, upperBody } from './upper-body.ts'
import { StressRecorder } from './stress.ts'
import { attackLead, Keyboard, OFF, ON, SHARP_FLAT_FRONT, strokeTime } from './keyboard.ts'
import { keyBodiesOf, PARTS, PALM } from './collisions.ts'
import { gapTargets, motionFor, poseAt, padsOf, restoreHolds, separateRepeatedKey, substituteFingers, HZ, type HandMotion } from './motion.ts'
import { alternativePlans, FingeringError, fingeringSignature, plan, referencePlan, type Plan } from './planner.ts'
import { optimize, type ProjectionCache } from './trajectory.ts'
import { clamp, completeFingering, defaults, fitsPin, sides, solveLimits } from './types.ts'
import type { Source, Strike, Score, Settings, Pedals, PedalSpan, Note, PinMap } from './types.ts'
import { assess, compareGrades } from './assessment.ts'
import { clipPedals, pedalAt, pedalTiming, scoreEnd } from './pedal.ts'
import { contactLoads } from './contact.ts'
import { refine } from './refine.ts'
import { physicalCache } from './physical-cache.ts'
import { ContactAudit } from './contact-audit.ts'
import { validate } from './validation.ts'
import { chordClearance, clearanceChords, measureClearance } from './clearance.ts'
export { HZ }
export const TOLERANCE = .06
// Nominal solver stages in the order a solve reaches them. A stage can
// repeat with an iteration number. Details describe the current replay phase.
export type Stage = 'load' | 'plan' | 'initial' | 'alternatives' | 'inertia' | 'clearance'
export const stages: Record<Stage, { label: string; unit?: string }> = {
  load: { label: 'Load MyoHand in MuJoCo' },
  plan: { label: 'Plan finger assignments', unit: 'local review' },
  initial: { label: 'Simulate initial fingering' },
  alternatives: { label: 'Compare alternative fingerings', unit: 'fingering' },
  inertia: { label: 'Smooth wrist motion with arm inertia', unit: 'attempt' },
  clearance: { label: 'Improve chord clearance', unit: 'trial' },
}
export type ProgressUpdate = { stage: Stage; iteration?: number } | { detail: string }
export type Progress = (update: ProgressUpdate) => void
export type Evaluation = { projections?: ProjectionCache; progress?: Progress; scoreMuscles?: MuscleScorer }
const evaluation = (arg: Progress | Evaluation): Evaluation => typeof arg === 'function' ? { progress: arg } : arg

// Prefix replay phases with the pass that requested them.
function during(context: Evaluation, pass: string): Evaluation {
  const { progress } = context
  if (!progress || !pass) return context
  return { ...context, progress: update => progress('detail' in update ? { detail: pass + ' · ' + update.detail } : update) }
}

export function ringingEnd(n: Note, commands: Pedals | PedalSpan[] = []) {
  const { pedal = [], sostenuto = [] } = Array.isArray(commands) ? { pedal: commands } : commands
  const latch = sostenuto[pedalAt(sostenuto, n.end)]
  // A later sustain press can take over a latched damper, but sostenuto
  // cannot catch a key that was already released under sustain.
  const caught = latch && (latch.captured ? latch.captured.includes(n.pitch) : n.start <= latch.start && latch.start < n.end)
  const release = caught ? latch.end : n.end
  return pedal[pedalAt(pedal, release)]?.end ?? release
}

export function soundingError(input: Note, hit: Strike, commands?: Pedals | PedalSpan[]) {
  return 1000 * ((ringingEnd(hit, commands) - hit.start) - (ringingEnd(input, commands) - input.start))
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
      const shortfall = end - ringingEnd(hit, score)
      if (shortfall > 1 / HZ) seconds += shortfall
    }
    next.set(n.pitch, n.start)
  }
  return Math.round(1000 * seconds)
}

// Compare individual attacks, independent of the planned finger. Each
// simulated strike can account for at most one source note.
export function compare(notes: Source[], strikes: Strike[], commands?: Pedals | PedalSpan[]) {
  const byPitch = new Map<number, Strike[]>()
  for (const hit of strikes) {
    if (!byPitch.has(hit.pitch)) byPitch.set(hit.pitch, [])
    byPitch.get(hit.pitch)!.push(hit)
  }
  let matched = 0, timing = 0, velocity = 0, duration = 0, sounding = 0, squared = 0
  // Ignore differences up to one simulation sample and two velocity steps.
  // Square per note so a single truncated hold survives aggregation.
  const excess = (ms: number) => Math.max(0, Math.abs(ms) - 1000 / HZ)
  const pairs = notes.map(note => {
    const queue = byPitch.get(note.pitch)
    const i = queue?.findIndex(hit => Math.abs(hit.start - note.start) <= TOLERANCE) ?? -1
    if (!queue || i < 0) return null
    const hit = queue.splice(i, 1)[0]
    matched++
    const onset = Math.abs(hit.start - note.start)
    const dynamic = Math.abs(hit.velocity - note.velocity)
    const hold = Math.abs((hit.end - hit.start) - (note.end - note.start))
    const sound = Math.abs(soundingError(note, hit, commands))
    timing += onset
    velocity += dynamic
    duration += hold
    sounding += sound
    squared += (excess(1000 * onset) / 10) ** 2 + (Math.max(0, dynamic - 2) / 5) ** 2 +
      .5 * ((excess(1000 * hold) / 20) ** 2 + (excess(sound) / 20) ** 2)
    return hit
  })
  const extra = Array.from(byPitch.values()).flat().sort((a, b) => a.start - b.start)
  const fidelityError = Math.round(10000 * Math.sqrt(squared / Math.max(1, matched))) / 10000
  return { pairs, matched, extra, fidelityError, timing: matched ? timing * 1000 / matched : null,
    sounding: matched ? sounding / matched : null, duration: matched ? duration * 1000 / matched : null, velocity: matched ? velocity / matched : null }
}

// The solo fingering prior was calibrated at 106% hand scale. The full
// inverse kinematics and replay always use the requested scale.
export function planningSettings(settings: Settings) {
  return { ...settings, scale: settings.mode === 'both' ? settings.scale : settings.scale / 1.06 }
}

// Compare both hands around changes. Leave context on both sides for
// approach, braking and recovery. Keep the beam's exact holds and anchors.
function trial(score: Score, settings: Settings, solution: Plan, first: number, last: number, scoreMuscles?: MuscleScorer) {
  let start = Math.max(0, Math.floor(first - 1))
  const end = Math.ceil(last + 1)
  // Include the beginnings of notes sustained into the comparison.
  for (const n of score.notes)
    if (n.start < start && n.end > first - .35) start = Math.max(0, Math.floor(n.start - .012))
  const inRange = (n: Note) => n.start >= start && n.start < end
  const shift = <T extends { start: number; end: number }>(n: T) => ({
    ...n, start: Math.max(n.start - start, 0), end: Math.min(n.end, end) - start,
  })
  const excerpt = { ...score, notes: score.notes.filter(inRange).map(shift), ...clipPedals(score, start, end) }
  const anchors = (side: 'left' | 'right') => solution.anchors[side]
    .filter(a => a.time >= start && a.time < end).map(a => ({ ...a, time: a.time - start }))
  const result = replay(excerpt, settings, { ...solution, assignments: solution.assignments.filter(inRange).map(shift),
    anchors: { left: anchors('left'), right: anchors('right') } }, { scoreMuscles })
  return assess(result)
}

// Keep the local two-beam review as a seed. Independently search whole
// fingering histories, including paths that converge on the same wrist.
export function solve(score: Score, settings: Settings, pins?: PinMap, options: Progress | Evaluation = {}): Result {
  const context = evaluation(options)
  const { progress, scoreMuscles } = context
  const end = checkSize(score)
  progress?.({ stage: 'plan' })
  const forecast = planningSettings(settings)
  let reviews = 0
  const seed = plan(score.notes, forecast, score.pedal, (proposal, reference, first, last) => {
    progress?.({ stage: 'plan', iteration: ++reviews })
    const a = trial(score, settings, proposal, first, last, scoreMuscles)
    const b = trial(score, settings, reference, first, last, scoreMuscles)
    return compareGrades(a, b) <= 0
  }, pins, score.unisons)
  progress?.({ stage: 'initial' })
  let best = replay(score, settings, seed, context)
  let grade = assess(best)
  if (score.notes.every(n => pins?.[n.id]?.finger)) return improveClearance(retryPinnedReference(condition(best, context), pins, context), context, pins)

  progress?.({ stage: 'alternatives' })
  const seen = new Set([fingeringSignature(seed)])
  function consider(proposal: Plan) {
    const id = fingeringSignature(proposal)
    if (seen.has(id)) return
    seen.add(id)
    progress?.({ stage: 'alternatives', iteration: seen.size - 1 })
    const candidate = replay(score, settings, proposal, context)
    const next = assess(candidate)
    if (compareGrades(next, grade) < 0 ||
        (!next.possible && !grade.possible && next.failed.length + candidate.quality.extra.length <
          grade.failed.length + best.quality.extra.length)) {
      best = candidate
      grade = next
    }
  }

  // Keep the longer shared voice in the candidate pool even if its
  // approach was pruned by the independent, narrower search.
  if (score.unisons && grade.sharedShortfallMs) {
    for (const n of seed.assignments) {
      if (!score.unisons[n.id] || pins?.[n.id]?.finger) continue
      for (const finger of [n.finger + 1, n.finger - 1]) {
        if (finger < 1 || finger > 5 || seen.size >= 5) continue
        const fixed = { ...pins, [n.id]: { side: n.side, finger, overrideStaff: !!n.handPin } }
        let next: Plan
        try {
          progress?.({ detail: 'Planning around a shared unison' })
          next = plan(score.notes, forecast, score.pedal, undefined, fixed, score.unisons)
        } catch {
          continue
        }
        consider(next)
      }
    }
  }
  // Full IK and 360 Hz validation dominate the cost. Bound the number
  // of replays for longer pieces and retain just the best in memory.
  const budget = end <= 6 ? 8 : end <= 12 ? 5 : end <= 30 ? 3 : 2
  progress?.({ detail: 'Searching additional fingering paths' })
  const pool = alternativePlans(score.notes, forecast, score.pedal, end > 30 ? 14 : end <= 6 && settings.mode !== 'both' ? 128 : 32, pins, score.unisons)
  const limit = seen.size + budget - 1
  for (const candidate of pool) {
    if (seen.size >= limit) break
    consider(candidate)
  }
  // The beam can prune a useful digit before the other contacts are
  // known. Preserve every other assignment and all explicit pins.
  function tryAdjacent(note: Plan['assignments'][number]) {
    if (pins?.[note.id]?.finger) return
    for (const finger of [note.finger + 1, note.finger - 1]) {
      if (finger < 1 || finger > 5) continue
      const fixed: PinMap = Object.fromEntries(best.solution.assignments.map(n =>
        [n.id, { ...pins?.[n.id], side: n.side, finger: n.finger, overrideStaff: !!n.handPin }]))
      fixed[note.id] = { ...fixed[note.id], side: note.side, finger }
      let candidate: Plan
      try {
        candidate = plan(score.notes, forecast, score.pedal, undefined, fixed, score.unisons)
      } catch (e) {
        if (e instanceof FingeringError) continue
        throw e
      }
      consider(candidate)
    }
  }
  if (end <= 6 && best.solution.assignments.length === score.notes.length) {
    const opening = sides.flatMap(side => best.solution.assignments.find(n => n.side === side) ?? [])
    for (const note of opening) {
      const next = best.solution.assignments.find(n => n.side === note.side && n.start > note.start + .012)
      if (next?.pitch === note.pitch) continue
      progress?.({ detail: 'Planning a different opening finger' })
      tryAdjacent(note)
    }
  }
  // With different segment proportions an inner finger can prevent the
  // outer pad from reaching a chord. Retry only the first failed chord.
  if (settings.manoLengths && end <= 12 && grade.failed.length) {
    const failed = best.solution.assignments.find(n => n.id === grade.failed[0])
    if (failed) {
      const chord = best.solution.assignments.filter(n =>
        n.side === failed.side && Math.abs(n.start - failed.start) <= .012)
      if (chord.length >= 3) {
        progress?.({ detail: 'Checking adjacent fingers for the missed chord' })
        for (const note of chord) tryAdjacent(note)
      }
    }
  }
  best = condition(best, context)
  best.search.fingerings = seen.size
  let recovered = retryPinnedReference(best, pins, context)
  if (recovered === best && end <= 12 && !assess(best).possible &&
      best.solution.assignments.length === score.notes.length) {
    // MIDI has no reference digits. Refit the chosen fingers to the
    // source holds before offering the same recovery as a marked score.
    const written = new Map(score.notes.map(n => [n.id, n]))
    const proposal = { ...best.solution, assignments: best.solution.assignments.map(n =>
      ({ ...n, end: written.get(n.id)!.end })) }
    recovered = recoverThumbReach(best, proposal, () => prepareReference(score, settings, proposal), end, context)
    if (recovered !== best) recovered.search.fingerings = best.search.fingerings
  }
  if (recovered !== best) return recovered
  return improveClearance(best, context, pins, seen)
}

// A constrained beam can discard the written wrist path or shorten holds
// before replay. If its result fails, retry compatible complete markings.
function retryPinnedReference(original: Result, pins: PinMap | undefined, context: Evaluation) {
  const { score, settings } = original
  if (!pins || scoreEnd(score) > 12 || assess(original).possible) return original
  const fingers = completeFingering(score)
  if (!fingers || !Object.keys(pins).length || score.notes.some(n =>
    (pins[n.id] && !fitsPin(fingers[n.id], pins[n.id])) ||
    (settings.mode !== 'both' && fingers[n.id].side !== settings.mode))) return original
  const result = replayReference(score, settings, context)
  if (!assess(result).possible) return original
  result.search.fingerings = original.search.fingerings + Number(
    fingeringSignature(result.solution) !== fingeringSignature(original.solution))
  return result
}

export function choosePlan(score: Score, settings: Settings, pins?: PinMap) {
  return solve(score, settings, pins).solution
}

function checkSize(score: Score) {
  const end = scoreEnd(score)
  if (!Number.isFinite(end) || end > solveLimits.seconds || score.notes.length > solveLimits.notes)
    throw Error('Choose a shorter excerpt, up to 10 minutes and 10,000 notes.')
  return end
}

export function simulate(score: Score, settings: Settings = defaults, proposal?: Plan, options: Progress | Evaluation = {}): Result {
  const context = evaluation(options)
  return proposal ? condition(replay(score, settings, proposal, context), context) : solve(score, settings, undefined, context)
}

function prepareReference(score: Score, settings: Settings, solution: Plan) {
  const motions = sides.flatMap(side => motionFor(solution, side, settings.scale, score.pedal, settings.manoLengths) ?? [])
  if (motions.length === 1 && scaleRun(score.notes, settings)?.naturals)
    naturalScaleContacts(motions[0], solution.assignments)
  separateRepeatedKey(motions, true)
  const restored = restoreHolds(motions, score.notes)
  coordinate(motions)
  return { motions, restored }
}

// Replay the supplied fingers and try the full written holds first.
export function replayReference(score: Score, settings: Settings, context: Evaluation = {}) {
  const end = checkSize(score)
  const fingers = completeFingering(score)
  if (!fingers) throw Error('The score has no complete reference fingering.')
  if (settings.mode !== 'both' && score.notes.some(n => fingers[n.id].side !== settings.mode))
    settings = { ...settings, mode: 'both' }
  const solution = referencePlan(score.notes, settings, fingers)
  const prepare = () => prepareReference(score, settings, solution)
  const initial = prepare()
  let result = run(score, settings, solution, initial.motions, end, initial.restored, context)
  // In a short reference passage, try clearing a neighboring key sideways
  // if the supporting hand collided with itself during an overlapping hold.
  const sidesWithCollisions = end <= 12 ? sides.filter(side => {
    const offset = side === 'right' ? PARTS : 0
    const inHand = (part: number) => part >= offset && part < offset + PALM
    const assigned = solution.assignments.filter(note => note.side === side)
    return result.measures.overlaps.some(o => {
      if (!inHand(o.a) || !inHand(o.b)) return false
      const time = o.peak / HZ
      let held = false
      for (const note of assigned) {
        if (note.start > time) break
        if (note.end <= time) continue
        if (held) return true
        held = true
      }
      return false
    })
  }) : []
  if (sidesWithCollisions.length) {
    const alternate = prepare()
    for (const motion of alternate.motions) motion.lateralClearance = sidesWithCollisions.includes(motion.side)
    const trial = run(score, settings, solution, alternate.motions, end, alternate.restored,
      during(context, 'Fitting clearance around held keys'))
    if (betterReferenceSupport(trial, result)) result = trial
  }
  if (end <= 12 && !assess(result).possible) result = recoverThumbReach(result, solution, prepare, end, context)
  result.search.reference = true
  return result
}

// A little finger holding the bass can pull the index off its key or
// re-strike the bass as the thumb reaches out. Fit all affected reaches
// together so a second failure cannot disqualify a repaired first one.
function recoverThumbReach(original: Result, solution: Plan, prepare: () => { motions: HandMotion[]; restored: boolean },
  end: number, context: Evaluation) {
  const { score, settings } = original
  const failed = new Set(assess(original).failed)
  const reaches = []
  for (const { side, tracks } of original.motions) for (const bass of tracks[4]) {
    if (bass.note.substitution || score.unisons?.[bass.note.id]) continue
    const index = tracks[1].find(g => Math.abs(g.note.start - bass.note.start) <= .012)
    if (!index || index.note.substitution || index.key.black !== bass.key.black) continue
    const thumb = tracks[0].find(g => g.note.start > bass.note.start + .012)
    if (!thumb || thumb.note.start >= bass.note.end || thumb.note.substitution ||
        Math.abs(thumb.note.start - index.note.end) > 1 / HZ ||
        Math.abs(thumb.key.x - bass.key.x) < 160 * settings.scale) continue
    const restruck = original.quality.extra.some(hit => hit.side === side && hit.pitch === bass.note.pitch &&
      hit.start > bass.note.start && hit.start < bass.note.end)
    if (bass.key.black) {
      if (Math.abs(index.key.x - bass.key.x) < 105 * settings.scale ||
          Math.abs(thumb.key.x - bass.key.x) < 170 * settings.scale) continue
    } else if (!restruck || thumb.key.black) continue
    if (!restruck && ![bass, index, thumb].some(g => failed.has(g.note.id))) continue
    reaches.push({ side, bass, index, thumb })
  }
  if (!reaches.length) return original

  let best = original
  // Prefer the staggered grip seen in the performance: little finger on
  // the bevel, index on the flat. Give the thumb time to take the load.
  const bevel = { sharp: 28, bassOffset: 5, natural: 14, leads: [.05] }
  const placements = [
    ...(reaches.some(reach => reach.bass.key.black) ? [bevel] : []),
    { sharp: 30, bassOffset: -3, natural: 10, leads: [.015, .027, .04] },
    { sharp: 38, bassOffset: -3, natural: 14, leads: [.015, .027, .04] },
  ]
  for (const placement of placements) for (const lead of placement.leads) {
    const { motions, restored } = prepare()
    let adjusted = false
    for (const { side, bass, index, thumb } of reaches) {
      const motion = motions.find(m => m.side === side)!
      const low = motion.tracks[4].find(g => g.note.id === bass.note.id)!
      const support = motion.tracks[1].find(g => g.note.id === index.note.id)!
      const next = motion.tracks[0].find(g => g.note.id === thumb.note.id)!
      const lift = next.note.start - lead
      if (lift >= low.lift || lift < low.note.start + .09) continue
      if (bass.key.black) {
        // Preserve the staggered pads through the final collision pass.
        motion.coordinated = true
        low.sustainDepth = support.sustainDepth = true
        low.contactZ = SHARP_FLAT_FRONT + placement.bassOffset
        support.contactZ = SHARP_FLAT_FRONT - placement.sharp
      } else {
        // Keep the outside fingers near the front of the white keys.
        // Leave the index deeper so it can carry the hand through the roll.
        motion.lateralClearance = true
        low.contactZ = next.contactZ = -placement.natural
        support.contactZ = -40
      }
      low.lift = lift
      next.contact -= .008
      adjusted = true
    }
    if (!adjusted) continue
    const candidate = run(score, settings, solution, motions, end, restored,
      during(context, 'Fitting the thumb reach around a held dyad'))
    const grade = assess(candidate)
    if (!grade.possible || candidate.viability.contact.unintended ||
        grade.sharedShortfallMs > original.quality.sharedShortfallMs ||
        candidate.legatoPenalty > original.legatoPenalty + .01) continue
    const strike = (id: number) => candidate.quality.pairs[score.notes.findIndex(n => n.id === id)]!
    if (reaches.some(({ index, thumb }) => {
      const from = strike(index.note.id), to = strike(thumb.note.id)
      return to.start - from.end > 1 / HZ || !sharesSupport(motions, from, to)
    })) continue
    if (placement === bevel) return candidate
    if (compareGrades(grade, assess(best)) < 0) best = candidate
  }
  return best
}

// A returning key can still sound after the finger has lifted. Require
// simultaneous displacement by the intended digits, independent of pedal.
function sharesSupport(motions: HandMotion[], from: Strike, to: Strike) {
  const board = new Keyboard()
  const a = from.pitch - 21, b = to.pitch - 21
  for (let frame = Math.floor((to.start - .03) * HZ); frame <= Math.ceil(to.start * HZ); frame++) {
    const time = frame / HZ
    const poses = motions.map(m => poseAt(m, time))
    board.step(poses.flatMap(padsOf), time, 1 / HZ, poses.flatMap(keyBodiesOf))
    const index = board.owners[a], thumb = board.owners[b]
    if (board.requests[a] > 0 && board.requests[b] > 0 &&
        index?.side === from.side && index.finger === from.finger &&
        thumb?.side === to.side && thumb.finger === to.finger) return true
  }
  return false
}

// Compare key releases as well as strikes. A fallback is useful only if it
// preserves the successfully played fingers and improves physical support.
function betterReferenceSupport(trial: Result, initial: Result) {
  const prior = assess(initial), after = assess(trial)
  if (!trial.viability.motionPassed || trial.quality.extra.length > initial.quality.extra.length ||
    after.failed.some(id => !prior.failed.includes(id)) ||
    after.sharedShortfallMs > prior.sharedShortfallMs || trial.legatoPenalty > initial.legatoPenalty ||
    trial.viability.contact.unintended > initial.viability.contact.unintended) return false
  let improvement = 0
  for (const [i, source] of initial.score.notes.entries()) {
    const before = initial.quality.pairs[i], now = trial.quality.pairs[i]
    if (!before || !now) continue
    improvement += Math.max(0, source.end - before.end) - Math.max(0, source.end - now.end)
  }
  return improvement >= -1 / HZ && (after.possible || trial.quality.fidelityError < initial.quality.fidelityError)
}

function replay(score: Score, settings: Settings, solution: Plan, context: Evaluation): Result {
  const { progress } = context
  const end = checkSize(score)
  progress?.({ detail: 'Preparing wrist paths and finger gestures' })
  const naturalScale = scaleRun(score.notes, settings)?.naturals
  let hasGap = false
  function prepare(deep: boolean) {
    const motions = sides.flatMap(side => motionFor(solution, side, settings.scale, score.pedal, settings.manoLengths) ?? [])
    if (naturalScale && motions.length === 1) naturalScaleContacts(motions[0], solution.assignments)
    hasGap = gapTargets(motions, deep)
    return motions
  }
  const original = replayPlacement(score, settings, solution, context, end, () => prepare(false))
  if (!hasGap) return original
  progress?.({ detail: 'Comparing contact between black keys' })
  const candidate = replayPlacement(score, settings, solution, context, end, () => prepare(true))
  const grade = assess(candidate), prior = assess(original)
  if (prior.possible && (candidate.legatoPenalty > original.legatoPenalty ||
      grade.sharedShortfallMs > prior.sharedShortfallMs)) return original
  return compareGrades(grade, prior) < 0 ? candidate : original
}

function replayPlacement(score: Score, settings: Settings, solution: Plan, context: Evaluation, end: number,
  prepare: () => HandMotion[]) {
  const motions = prepare()
  const restored = restoreHolds(motions, score.notes)
  let requested = run(score, settings, solution, motions, end, restored, context)
  let grade = assess(requested)
  // One bounded feedback pass on short excerpts. Change the approach speed
  // in the IK target and remeasure the keyboard, never the recorded strike.
  if (end <= 12 && grade.possible && grade.fidelityError && requested.quality.velocity) {
    const errors = new Map<number, number>()
    requested.quality.pairs.forEach((hit, i) => {
      const n = score.notes[i]
      if (hit && Math.abs(hit.velocity - n.velocity) > 2) errors.set(n.id, n.velocity - hit.velocity)
    })
    if (errors.size) {
      const adjusted = prepare()
      if (restored) restoreHolds(adjusted, score.notes)
      for (const m of adjusted) for (const track of m.tracks) for (const g of track) {
        const error = errors.get(g.note.id)
        if (!error) continue
        const stroke = strokeTime(clamp(g.note.velocity + clamp(error, -12, 12), 1, 127))
        g.contact += attackLead(g.stroke) - attackLead(stroke)
        g.stroke = stroke
      }
      const corrected = run(score, settings, solution, adjusted, end, restored, during(context, 'Refining attack velocities'))
      const revised = assess(corrected)
      if (compareGrades(revised, grade) < 0) {
        requested = corrected
        grade = revised
        requested.search.adjusted = true
      }
    }
  }
  if (!restored || (grade.possible && !grade.sharedShortfallMs && !grade.fidelityError)) return requested
  // A missed attack on one hand need not break legato in the other.
  // Recheck both hands together, including clearance on shared keys.
  if (end <= 12 && motions.length === 2 && grade.failed.length) {
    const failed = new Set(grade.failed)
    const blocked = new Set(solution.assignments.filter(n => failed.has(n.id)).map(n => n.side))
    if (blocked.size === 1) {
      const keep = new Set(solution.assignments.filter(n => !blocked.has(n.side)).map(n => n.id))
      const partial = prepare()
      if (restoreHolds(partial, score.notes.filter(n => keep.has(n.id)))) {
        const candidate = run(score, settings, solution, partial, end, true, during(context, 'Preserving holds on the other hand'))
        const next = assess(candidate)
        if (compareGrades(next, grade) < 0) {
          requested = candidate
          grade = next
        }
      }
    }
  }
  const clearance = run(score, settings, solution, prepare(), end, false, during(context, 'Clearance-focused motion'))
  return compareGrades(grade, assess(clearance)) < 0 ? requested : clearance
}

// Evaluate an arm-inertia trajectory on the selected fingering. Keep the
// original contact solution if the longer smoothing window spoils the replay.
function condition(original: Result, context: Evaluation) {
  const { progress } = context
  const { score, settings, solution, motions, search } = original
  if (!motions.length) return original
  const end = checkSize(score)
  if (motions.length === 2 && (!original.viability.contactPassed || !original.viability.passed)) {
    const fresh = sides.flatMap(side => motionFor(solution, side, settings.scale, score.pedal, settings.manoLengths) ?? [])
    if (separateRepeatedKey(fresh)) {
      const restored = restoreHolds(fresh, score.notes)
      const trial = run(score, settings, solution, fresh, end, restored, during(context, 'Separating hands on a repeated key'))
      const prior = assess(original), next = assess(trial)
      if (next.possible && (!prior.possible ||
          (trial.legatoPenalty <= original.legatoPenalty && compareGrades(next, prior) < 0))) {
        trial.search.fingerings = search.fingerings
        return trial
      }
    }
  }
  // Try the same contacts with clearance across the entire phrase. Keep
  // the measured handoffs and timing, including under the sustain pedal.
  if (end <= 12 && original.viability.contact.unintended) {
    progress?.({ detail: 'Checking clearance above unplayed keys' })
    const fresh = motions.map(m => ({ ...m, controls: [], frames: undefined, firstFrame: undefined,
      clearance: { start: -1, end: end + 1, limit: .25 } }))
    const trial = run(score, settings, solution, fresh, end, search.restored, context)
    if (trial.viability.contactPassed && assess(trial).possible && trial.quality.fidelityError <= original.quality.fidelityError &&
        trial.quality.sharedShortfallMs <= original.quality.sharedShortfallMs && trial.legatoPenalty <= original.legatoPenalty) {
      trial.search = { ...search }
      return trial
    }
  }
  if (settings.armInertia === false) return original
  const prior = assess(original)
  // A wide window can disturb sustained contacts. On short excerpts,
  // back off once before keeping the initial path.
  for (const [attempt, strength] of (end <= 12 ? [1, .25] : [1]).entries()) {
    progress?.({ stage: 'inertia', iteration: attempt + 1 })
    const fresh = motions.map(m => ({ ...m, controls: [], frames: undefined, firstFrame: undefined }))
    const candidate = run(score, settings, solution, fresh, end, search.restored,
      during(context, strength < 1 ? 'Gentler wrist smoothing' : ''), strength)
    const next = assess(candidate)
    const order = compareGrades(next, prior)
    if (next.possible && (order < 0 || (order === 0 && candidate.body.summary.penalty < original.body.summary.penalty))) {
      candidate.search = { ...search, smoothed: true }
      return candidate
    }
  }
  return original
}

function improveClearance(original: Result, context: Evaluation, pins: PinMap = {}, evaluated = new Set<string>()) {
  const { score, settings, solution, motions, search } = original
  const end = scoreEnd(score)
  if (end > 12 || !assess(original).possible) return original
  const focus = clearanceChords(score.notes).map(window => ({
    ...window, clearance: measureClearance(score.notes, motions, window.start, window.end),
  })).sort((a, b) => b.clearance.rms - a.clearance.rms)[0]
  if (!focus || focus.clearance.worst <= chordClearance.brush || !focus.clearance.side) return original
  const side = focus.clearance.side
  const ids = new Set(focus.chord.map(n => n.id))
  const originalGrade = assess(original)
  let best = original
  let clearance = focus.clearance
  let trials = 0, pass = ''
  function consider(proposal: Plan, seed: HandMotion[], restored: boolean, limit: number, holdDepth?: number) {
    context.progress?.({ stage: 'clearance', iteration: ++trials })
    const fresh = seed.map(m => ({ ...m, controls: [], frames: undefined, firstFrame: undefined,
      anchors: proposal.anchors[m.side],
      clearance: m.side === side ? { start: focus.start, end: focus.end, limit } : undefined,
      tracks: m.tracks.map(track => track.map(g =>
        m.side === side && ids.has(g.note.id) && g.note.finger !== 1 ? { ...g, holdDepth } : g)),
    }))
    const candidate = run(score, settings, proposal, fresh, end, restored, during(context, pass))
    const grade = assess(candidate)
    if (!grade.possible || (originalGrade.contactPassed && !grade.contactPassed) ||
        grade.sharedShortfallMs > originalGrade.sharedShortfallMs ||
        candidate.quality.fidelityError > original.quality.fidelityError + .1 ||
        candidate.legatoPenalty > original.legatoPenalty + .01) return
    // The independent replay must preserve each physical attack and release.
    const near = (a: number, b: number, target: number) => Math.abs(a - target) <= Math.abs(b - target) + 1 / HZ
    if (score.notes.some((n, i) => {
      const hit = candidate.quality.pairs[i]!, before = original.quality.pairs[i]!
      return !near(hit.start, before.start, n.start) || !near(hit.end, before.end, n.end)
    })) return
    // Keep an extra travel margin over the release sensor throughout the hold.
    const minHeld = Math.round((OFF + .03) * 127)
    for (let frame = Math.ceil((focus.start + .05) * HZ); frame < (focus.end - .05) * HZ; frame++)
      if (focus.chord.some(n => Math.abs(candidate.depths[frame * 88 + n.pitch - 21]) < minHeld)) return
    const next = measureClearance(score.notes, fresh, focus.start, focus.end)
    if (next.rms >= clearance.rms || next.worst > focus.clearance.worst + .1) return
    candidate.search.adjusted = seed === motions && search.adjusted
    best = candidate
    clearance = next
  }
  pass = 'Air gap above the unplayed keys'
  consider(solution, motions, search.restored, -chordClearance.hold)
  if (clearance.worst <= .05) {
    best.search.fingerings = search.fingerings
    return best
  }
  // Compare gentler trajectories if the full air gap disturbs the attacks or holds.
  pass = 'Wrist positions'
  consider(solution, motions, search.restored, 3)
  consider(solution, motions, search.restored, 2.5, .65)
  for (const offset of [-12, 12]) {
    const anchors = { ...solution.anchors, [side]: solution.anchors[side].map(a =>
      Math.abs(a.time - focus.start) <= .012 ? { ...a, z: a.z + offset } : a) }
    consider({ ...solution, anchors }, motions, search.restored, 3)
  }

  pass = 'Chord fingerings'
  const fixed: PinMap = { ...pins, ...Object.fromEntries(solution.assignments.filter(n => !ids.has(n.id)).map(n =>
    [n.id, { side: n.side, finger: n.finger, substitution: n.substitution, overrideStaff: !!n.handPin }])) }
  const handSignature = (p: Plan) => p.assignments.filter(n => n.side === side && ids.has(n.id))
    .map(n => n.id + ':' + n.finger).join(',')
  const seen = new Set([handSignature(solution)])
  let newFingerings = 0
  for (const proposal of alternativePlans(score.notes, planningSettings(settings), score.pedal, 24, fixed, score.unisons)) {
    const digits = handSignature(proposal)
    if (seen.has(digits)) continue
    seen.add(digits)
    if (!evaluated.has(fingeringSignature(proposal))) newFingerings++
    const seed = sides.flatMap(hand => motionFor(proposal, hand, settings.scale, score.pedal, settings.manoLengths) ?? [])
    const restored = restoreHolds(seed, score.notes)
    consider(proposal, seed, restored, 3)
    if (seen.size >= 4) break
  }
  best.search.fingerings = search.fingerings + newFingerings
  return best
}

// Pedal edits change the sound and its assessment, not the measured key contacts.
export function pedalPlayback(score: Score, strikes: Strike[]) {
  const sounding = strikes.map(n => ({ ...n, end: ringingEnd(n, score),
    soft: Number(pedalAt(score.soft ?? [], n.start) >= 0) }))
  const matched = compare(score.notes, strikes, score)
  const quality = { ...matched, sharedShortfallMs: sharedShortfallMs(score, matched.pairs) }
  return { score, sounding, quality, pedaling: pedalTiming(score) }
}

function run(score: Score, settings: Settings, solution: Plan, motions: HandMotion[],
  end: number, restored: boolean, { progress, scoreMuscles, projections }: Evaluation, inertiaScale = 0) {
  const duration = Math.ceil((end + .18) * 10) / 10
  if (solution.assignments.some(n => n.substitution)) for (const m of motions) substituteFingers(m)
  progress?.({ detail: 'Optimizing joint trajectories' })
  optimize(motions, duration, inertiaScale, projections)
  const frames = Math.ceil(duration * HZ) + 1
  progress?.({ detail: 'Refining collision clearance and acceleration' })
  const cache = physicalCache(projections?.physical, inertiaScale, motions, frames)
  const lifts = refine(motions, frames, cache)
  const body = upperBody(motions, duration, lifts)
  // Signed, normalized key displacements: left negative and right positive.
  const depths = new Int8Array(frames * 88)
  const board = new Keyboard()
  const audit = new ContactAudit(score.notes, solution.assignments)
  const recorder = new StressRecorder(frames, HZ, settings.scale, settings.manoLengths)
  progress?.({ detail: 'Replaying physical key contacts at ' + HZ + ' Hz' })
  for (let frame = -Math.ceil(.11 * HZ); frame <= frames; frame++) {
    const t = frame / HZ
    const poses = motions.map(m => poseAt(m, t))
    if (frame < frames) {
      const memo = cache && frame >= 0 && frame < cache.clear.length ? cache : undefined
      const saved = memo?.playback.matchAndStore(frame, poses) && memo.requests[frame]
      if (memo && saved) {
        board.step([], t, 1 / HZ, [], saved)
        memo.reusedContacts++
      } else {
        board.step(poses.flatMap(padsOf), t, 1 / HZ, poses.flatMap(keyBodiesOf))
        if (memo) memo.requests[frame] = board.requestsAtPose()
      }
    }
    if (frame < frames) audit.sample(board, t)
    if (frame >= -1) recorder.sample(frame, poses, board.depths, motions.length === 2 ? bodyAt(body, t).arms : undefined)
    if (frame === frames) break
    if (frame < 0) continue
    for (let k = 0; k < 88; k++) {
      if (board.depths[k] > 0) {
        const direction = board.owners[k]?.side === 'left' ? -1 : 1
        depths[frame * 88 + k] = Math.round(board.depths[k] * 127) * direction
      }
    }
  }
  progress?.({ detail: 'Validating note accuracy, joint limits and motion' })
  const search = { fingerings: 1, restored, adjusted: false, smoothed: inertiaScale > 0, reference: false }
  const measures = recorder.data
  const strikes = board.strikes.sort((a, b) => a.start - b.start || a.pitch - b.pitch)
  const playback = pedalPlayback(score, strikes)
  const { quality } = playback
  const changesPassed = audit.verifyChanges(quality.pairs, score.notes)
  const viability = validate(measures, motions,
    quality.matched === score.notes.length && !quality.extra.length, body.summary.reachable, audit.summary, changesPassed)
  if (motions.length && scoreMuscles) progress?.({ detail: 'Evaluating passive muscle tension in MuJoCo' })
  const muscles = motions.length ? scoreMuscles?.(motions, frames) : undefined
  const scale = motions.length === 1 && scaleRun(score.notes, settings)
  const patternPenalty = scale ? scalePenalty(scale, solution.assignments) : 0
  return { ...playback, settings, duration, depths, solution, motions, search, body, measures, strikes,
    viability, muscles, patternPenalty, ...handoffs(score.notes, quality.pairs, settings.scale),
    contacts: { ...contactLoads(board, motions), issues: audit.issues } }
}

export type Result = ReturnType<typeof run>
