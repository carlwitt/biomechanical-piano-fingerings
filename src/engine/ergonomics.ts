import type { Plan } from './planner.ts'
import { solve, simulate, type Evaluation, type Result } from './simulate.ts'
import { fitsPin, handOnly, requiredHand, sides } from './types.ts'
import type { Score, Settings, PinMap } from './types.ts'
import { assess, compareGrades } from './assessment.ts'
export { assess, choicesOf } from './assessment.ts'

// A previously exported suggestion may have been computed with a different
// hand policy. Preserve explicit pins, including any conflicts for review.
export function importedFingers(score: Score, settings: Settings): PinMap {
  const notation = score.notation
  if (!notation) return {}
  for (const n of score.notes) {
    if (handOnly(notation.pins[n.id])) return notation.pins
    const hand = requiredHand(n, settings)
    if (hand && notation.fingers[n.id] && notation.fingers[n.id].side !== hand) return notation.pins
  }
  return notation.fingers
}

// Batch exports and offline rendering use the same baseline and edit
// evaluator as the interactive worker.
export function simulateImported(score: Score, settings: Settings, context: Evaluation) {
  const automatic = simulate(score, settings, undefined, context)
  const pins = importedFingers(score, settings)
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
        !prior.every((n, i) => n.id === now[i].id && n.finger === now[i].finger)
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
