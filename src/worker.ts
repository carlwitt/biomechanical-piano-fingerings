import { metrics } from './engine/stress.ts'
import { simulate, type Result } from './engine/simulate.ts'
import { explore, passage, type Candidate } from './engine/explore.ts'
import { simulateFingering } from './engine/ergonomics.ts'
import type { PinMap, Score, Settings } from './engine/types.ts'

type Request = { score: Score; settings: Settings } & (
  { kind?: 'simulate' } |
  { kind: 'edits'; pins: PinMap } |
  { kind: 'search'; beamWidth: number; excluded: string[]; pins: PinMap } |
  { kind: 'alternatives'; start: number; end: number; beamWidth: number; excluded: string[]; pins: PinMap }
)
export type AlternativeReply = { kind: 'candidate'; candidate: Candidate } |
  { kind: 'complete' } | { error: string }

function send(result: Result, message: object) {
  for (const motion of result.motions) motion.controls = []
  self.postMessage(message, { transfer: [result.depths.buffer, result.measures.partner.buffer,
    ...metrics.map(m => result.measures[m].buffer), ...result.motions.map(m => m.frames!.buffer)] })
}

self.onmessage = ({ data }: MessageEvent<Request>) => {
  try {
    if (data.kind === 'alternatives' || data.kind === 'search') {
      const score = data.kind === 'search' ? data.score : passage(data.score, data.start, data.end)
      for (const candidate of explore(score, data.settings, data.beamWidth, data.excluded, data.pins))
        send(candidate.result, { kind: 'candidate', candidate } satisfies AlternativeReply)
      self.postMessage({ kind: 'complete' } satisfies AlternativeReply)
      return
    }
    const result = data.kind === 'edits' ? simulateFingering(data.score, data.settings, data.pins) : simulate(data.score, data.settings)
    // The full-resolution replay replaces the coarse spline in the viewer.
    send(result, { result })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : 'Could not simulate this file.' })
  }
}
