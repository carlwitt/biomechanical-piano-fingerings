// Run after compare:scales. Keep this historical control set out of the optimizer.
import { readFileSync, writeFileSync } from 'node:fs'
import { assess } from '../src/engine/assessment.ts'
import { plan } from '../src/engine/planner.ts'
import { planningSettings, simulate } from '../src/engine/simulate.ts'
import { defaults } from '../src/engine/types.ts'
import { scaleScore } from './scale-protocol.ts'

const controls = [
  ['Db/C#', 'descending', '54321321'],
  ['Eb', 'ascending', '23123455'],
  ['Eb', 'descending', '55432132'],
  ['F#/Gb', 'ascending', '12312345'],
  ['Ab', 'ascending', '23123455'],
  ['Ab', 'descending', '54321321'],
  ['Bb', 'descending', '55432132'],
] as const
const base = new URL('../examples/major-scales.comparison.json', import.meta.url)
const cases: {
  key: string
  direction: string
  side: string
  pitches: number[]
  reference: number[]
  planned: number[]
}[] = JSON.parse(readFileSync(base, 'utf8')).results
const settings = { ...defaults, mode: 'right' as const }
const results = []
for (const [key, direction, prior] of controls) {
  const c = cases.find((r) => r.key === key && r.direction === direction && r.side === 'right')!
  const tonic = Math.min(...c.pitches) - 60
  for (const velocity of [45, 70, 100]) {
    const score = scaleScore({ key, tonic, direction, side: 'right', octaves: 1, bpm: 120 })
    for (const n of score.notes) n.velocity = velocity
    const index = direction === 'ascending' ? 7 : 0
    for (const [which, digits] of [
      ['previous', prior],
      ['chart', c.reference.join('')],
      ['current', c.planned.join('')],
    ]) {
      const pins = Object.fromEntries(
        [...digits].map((f, i) => [i, { side: settings.mode, finger: Number(f) }]),
      )
      const s = simulate(score, settings, plan(score.notes, planningSettings(settings), [], undefined, pins))
      const g = assess(s)
      const hit = s.quality.pairs[index]
      const contact = hit ? s.contacts.readings.get(hit) : undefined
      results.push({
        key,
        direction,
        velocity,
        which,
        digits,
        possible: g.possible,
        fidelityError: g.fidelityError,
        comfort: g.comfort,
        highFinger: hit?.finger,
        highVelocity: hit?.velocity,
        forceN: contact?.forceN,
        momentNm: contact?.momentNm,
        marginMm: contact?.marginMm,
        lostFraction: contact?.lostFraction,
        driftMm: contact?.driftMm,
        penalty: g.contactPenalty,
      })
    }
  }
}
writeFileSync(
  new URL('major-scales.contacts.csv', base),
  [Object.keys(results[0]), ...results.map((r) => Object.values(r))].map((row) => row.join(',')).join('\n') +
    '\n',
)
console.log('Passed', results.filter((r) => r.possible).length, '/', results.length)
