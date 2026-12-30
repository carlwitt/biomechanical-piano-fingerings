import { alternativePlans, FingeringError, plan, type Plan } from './planner.ts'
import { planningSettings, replayReference, solve, simulate, type Evaluation, type Result } from './simulate.ts'
import { completeFingering, fitsPin, handOnly, requiredHand, sides } from './types.ts'
import { fingeringSignature } from './explore.ts'
import type { Score, Settings, PinMap } from './types.ts'
import { assess, compareGrades } from './assessment.ts'
export { assess, choicesOf } from './assessment.ts'

// Batch exports and offline rendering use the same baseline and edit
// evaluator as the interactive worker.
export function simulateImported(score: Score, settings: Settings, context: Evaluation) {
  if (completeFingering(score)) {
    const result = replayReference(score, settings, context)
    return { automatic: result, result }
  }
  const automatic = simulate(score, settings, undefined, context)
  const pins = score.notation?.pins ?? {}
  const result = Object.keys(pins).length ? simulateFingering(score, settings, pins, automatic, context) : automatic
  return { automatic, result }
}

export function simulateFingering(score: Score, settings: Settings, pins: PinMap, automatic?: Result, context?: Evaluation) {
  // A constrained beam can pick different early releases even when all
  // digits agree. Keep the original trajectory if it satisfies every pin.
  if (
    automatic &&
    (automatic.score !== score ||
      automatic.settings.mode !== settings.mode ||
      automatic.settings.armInertia !== settings.armInertia ||
      !!automatic.muscles !== !!context?.scoreMuscles ||
      automatic.settings.scale !== settings.scale ||
      automatic.settings.manoLengths !== settings.manoLengths ||
      automatic.settings.lockStaffHands !== settings.lockStaffHands)
  )
    automatic = undefined
  automatic ??= simulate(score, settings, undefined, context)
  return editPlan(score, settings, pins, automatic.solution, automatic, context)
}

// A browser worker can reuse just the automatic plan. Transferring all the
// poses back would duplicate both hands' 360 Hz trajectories on every edit.
export function editPlan(score: Score, settings: Settings, pins: PinMap, baseline: Plan, automatic?: Result, context?: Evaluation) {
  const matches =
    baseline.assignments.length === score.notes.length &&
    baseline.assignments.every((n) => {
      const f = pins[n.id]
      return !f || fitsPin(n, f)
    })
  if (matches) return automatic ?? simulate(score, settings, baseline, context)
  const trial = solve(score, settings, pins, context)
  const next = trial.solution
  // Scoring a full edit should keep the untouched hand's releases and
  // wrist path. A new beam can shorten unrelated holds even with all
  // fingers fixed. Replay both hands together to verify the combined path.
  if (score.notes.every((n) => pins[n.id]?.finger)) {
    for (const side of sides) {
      const prior = baseline.assignments.filter((n) => n.side === side)
      const now = next.assignments.filter((n) => n.side === side)
      if (
        !prior.length ||
        prior.length !== now.length ||
        !prior.every((n, i) => n.id === now[i].id && n.finger === now[i].finger && n.substitution === now[i].substitution)
      )
        continue
      const combined = {
        ...next,
        anchors: { ...next.anchors, [side]: baseline.anchors[side] },
        assignments: [...prior, ...next.assignments.filter((n) => n.side !== side)].sort(
          (a, b) => a.start - b.start || a.pitch - b.pitch,
        ),
      }
      const kept = simulate(score, settings, combined, context)
      const grade = assess(kept)
      if (grade.possible && compareGrades(grade, assess(trial)) <= 0) return kept
    }
  }
  return trial
}

// A pin edit keeps the displayed digits as temporary constraints. Release
// only the two surrounding attacks on either side for local suggestions.
function editPins(score: Score, settings: Settings, pins: PinMap, current: PinMap, neighbors: boolean, conflict?: number) {
  const fixed: PinMap = {}
  const centers = new Set<number>()
  for (const n of score.notes) {
    const pin = pins[n.id], prior = current[n.id]
    const side = pin?.side ?? requiredHand(n, settings) ?? prior?.side
    if (pin?.finger) fixed[n.id] = pin
    else if (side && prior?.finger && prior.side === side)
      fixed[n.id] = { side, finger: prior.finger, overrideStaff: !!handOnly(pin) }
    else if (pin) fixed[n.id] = pin
    if (n.start === conflict || !prior || side !== prior.side ||
        (pin?.finger && (prior.finger !== pin.finger || prior.substitution !== pin.substitution)))
      centers.add(n.id)
  }
  if (!neighbors) return fixed
  for (const side of sides) {
    const line = score.notes.filter(n => fixed[n.id]?.side === side || current[n.id]?.side === side)
    const times = [...new Set(line.map(n => n.start))].sort((a, b) => a - b)
    const nearby = new Set<number>()
    for (const n of line) if (centers.has(n.id)) {
      const i = times.indexOf(n.start)
      for (const t of times.slice(Math.max(0, i - 2), i + 3)) nearby.add(t)
    }
    for (const n of line) if (nearby.has(n.start)) {
      if (pins[n.id]) fixed[n.id] = pins[n.id]
      else delete fixed[n.id]
    }
  }
  return fixed
}

export function solveEdit(score: Score, settings: Settings, pins: PinMap, current: PinMap, context: Evaluation = {}) {
  const forecast = planningSettings(settings)
  const draft = editPins(score, settings, pins, current, false)
  let proposal: Plan
  try {
    proposal = plan(score.notes, forecast, score.pedal, undefined, draft, score.unisons)
  } catch (error) {
    // A newly pinned chord tone may occupy a free neighbor's finger.
    if (!(error instanceof FingeringError)) throw error
    proposal = plan(score.notes, forecast, score.pedal, undefined,
      editPins(score, settings, pins, current, true, error.time), score.unisons)
  }
  return simulate(score, settings, proposal, context)
}

export function* neighboringEdits(score: Score, settings: Settings, pins: PinMap, current: PinMap,
  excluded: string[], context: Evaluation = {}) {
  const fixed = editPins(score, settings, pins, current, true)
  if (score.notes.every(n => fixed[n.id]?.finger)) return
  const plans = alternativePlans(score.notes, planningSettings(settings), score.pedal, 8, fixed, score.unisons)
  const seen = new Set(excluded)
  let tested = 0
  for (const proposal of plans) {
    const signature = fingeringSignature(proposal)
    if (seen.has(signature)) continue
    seen.add(signature)
    yield simulate(score, settings, proposal, context)
    if (++tested === 2) return
  }
}
