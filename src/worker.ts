import { metrics } from './engine/stress.ts'
import { simulate } from './engine/simulate.ts'
import type { Score, Settings } from './engine/types.ts'

self.onmessage = ({ data }: MessageEvent<{score: Score; settings: Settings}>) => {
  try {
    const result = simulate(data.score, data.settings)
    self.postMessage({ result }, { transfer: [result.depths.buffer, result.measures.partner.buffer,
      ...metrics.map(m => result.measures[m].buffer)] })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : 'Could not simulate this file.' })
  }
}
