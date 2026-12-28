import loadMujoco from '@mujoco/mujoco'
import handXML from './engine/myohand-muscles.xml?raw'
import { withMuscles, type MuscleScorer } from './engine/muscles.ts'
import { musicalClock } from './engine/grid.ts'
import { FingeringError } from './engine/planner.ts'
import { metrics } from './engine/stress.ts'
import { replayReference, simulate, solve, type ProgressUpdate, type Result } from './engine/simulate.ts'
import { explore, type Candidate } from './engine/explore.ts'
import { editPlan } from './engine/ergonomics.ts'
import type { PinMap, Score, Settings } from './engine/types.ts'

type Request = { score: Score; settings: Settings } & (
  { kind?: 'simulate' } |
  { kind: 'reference' } |
  { kind: 'solve'; pins: PinMap } |
  { kind: 'preview'; plan: Result['solution'] } |
  { kind: 'edits'; pins: PinMap; baseline: Result['solution'] } |
  { kind: 'search'; beamWidth: number; excluded: string[]; pins: PinMap }
)
export type AlternativeReply = { kind: 'candidate'; candidate: Candidate } |
  { kind: 'complete' } | { error: string }
export type SimulationReply = { kind: 'progress'; update: ProgressUpdate } | { result: Result } | { error: string }

function send(result: Result, message: object) {
  for (const motion of result.motions) motion.controls = []
  self.postMessage(message, { transfer: [result.depths.buffer, result.measures.partner.buffer,
    result.body.spine.buffer, ...Object.values(result.body.arms).map(q => q.buffer),
    ...metrics.map(m => result.measures[m].buffer), ...result.motions.map(m => m.frames!.buffer)] })
}

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  const progress = (update: ProgressUpdate) => {
    if (!data.kind || data.kind === 'simulate') self.postMessage({ kind: 'progress', update } satisfies SimulationReply)
  }
  function evaluate(scoreMuscles?: MuscleScorer) {
    const context = { progress, scoreMuscles }
    if (data.kind === 'search') {
      for (const candidate of explore(data.score, data.settings, data.beamWidth, data.excluded, data.pins, context)) {
        send(candidate.result, { kind: 'candidate', candidate } satisfies AlternativeReply)
      }
      self.postMessage({ kind: 'complete' } satisfies AlternativeReply)
      return
    }
    const result = data.kind === 'reference' ? replayReference(data.score, data.settings, context) :
      data.kind === 'solve' ? solve(data.score, data.settings, data.pins, context) :
      data.kind === 'edits' ? editPlan(data.score, data.settings, data.pins, data.baseline, undefined, context) :
      simulate(data.score, data.settings, data.kind === 'preview' ? data.plan : undefined, context)
    // The full-resolution replay replaces the coarse spline in the viewer.
    send(result, { result })
  }
  try {
    if (data.settings.mujoco === false) evaluate()
    else {
      progress({ stage: 'load' })
      withMuscles(await loadMujoco(), handXML, evaluate)
    }
  } catch (e) {
    const error = e instanceof FingeringError ? musicalClock(data.score).label(e.time) + ' · ' + e.message
      : e instanceof Error ? e.message : String(e)
    self.postMessage({ error })
  }
}
