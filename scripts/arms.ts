import { readFileSync } from 'node:fs'
import { assess } from '../src/engine/assessment.ts'
import { examples } from '../src/engine/examples.ts'
import { readMusicXML } from '../src/engine/musicxml.ts'
import { simulate } from '../src/engine/simulate.ts'
import { defaults } from '../src/engine/types.ts'

// Hold the chosen assignments, anchors and release plan fixed. Both paths
// have identical arm IK and reach checks. Only the extra smoothing trial differs.
const excerpt = readMusicXML(
  readFileSync(new URL('../examples/clair-de-lune-bars-29-30.musicxml', import.meta.url)),
  'Clair de lune 29–30',
)
for (const score of [excerpt, examples[0], examples[1], examples[2]]) {
  const settings = { ...defaults, mode: score === examples[1] ? ('right' as const) : ('both' as const) }
  const baseline = simulate(score, { ...settings, armInertia: false })
  const chosen = simulate(score, settings, baseline.solution)
  console.log(score.name)
  console.table(
    [baseline, chosen].map((r) => {
      const { travelMm, reversalMm, rmsWrist, maxResidualMm } = r.body.summary
      return {
        smoothing: r.search.smoothed ? 'selected' : r === baseline ? 'off' : 'retained original',
        possible: assess(r).possible,
        hits: r.quality.matched,
        extras: r.quality.extra.length,
        error: r.quality.fidelityError,
        travelMm: travelMm.toFixed(1),
        reversalMm: reversalMm.toFixed(1),
        rmsWrist: rmsWrist.toFixed(2),
        gapMm: maxResidualMm.toFixed(3),
      }
    }),
  )
}
