import { readFileSync, writeFileSync } from 'node:fs'
import { compareTransfers, sample, twoTouches } from '../research/transfers.ts'
import { HZ, simulate, type Result } from '../src/engine/simulate.ts'
import { plan, type Plan } from '../src/engine/planner.ts'
import { readMidi } from '../src/engine/midi.ts'
import { defaults } from '../src/engine/types.ts'
import { PARTS } from '../src/engine/hand.ts'
import { assess } from '../src/engine/ergonomics.ts'
import { rows, digit } from '../src/engine/report.ts'

import { motionLoad } from '../src/engine/assessment.ts'

const round = (v: number) => Math.round(v * 100) / 100
const first = compareTransfers()
function passageData({ before, after, ids }: ReturnType<typeof compareTransfers>) {
  const notes = ids.map((id) => before.score.notes[id])
  const begin = Math.round((notes[0].start - 0.1) * HZ),
    end = Math.round((notes[2].end + 0.075) * HZ)
  const times = Array.from({ length: end - begin + 1 }, (_, i) => (i + begin) / HZ)
  function take(r: Result) {
    const keys = ids.map((id) => r.quality.pairs[id]!)
    const from = Math.round(notes[0].start * HZ),
      to = Math.round(notes[2].end * HZ)
    const left = { ...r, motions: r.motions.filter((m) => m.side === 'left') }
    const trace = (finger: number) =>
      times.map((_, i) =>
        Object.fromEntries(Object.entries(sample(r, i + begin, finger)).map(([key, v]) => [key, round(v)])),
      )
    const tip = trace(3),
      index = trace(2)
    const peaks: Record<string, number> = {}
    for (const key of ['transfer', 'stretch', 'rotation', 'acceleration'] as const) {
      let v = 0
      for (let i = from; i < to; i++)
        v = Math.max(v, ...r.measures[key].subarray(i * 2 * PARTS, i * 2 * PARTS + PARTS))
      peaks[key] = round(v)
    }
    const data = {
      digits: keys.map(digit).join(' → '),
      hold: Math.round((keys[0].end - keys[0].start) * 1000),
      crossing: round(100 * motionLoad(left, from, Math.round(notes[1].start * HZ))),
      comfort: round(100 * (1 - motionLoad(r))),
      load: round(100 * motionLoad(left, from, to)),
      peaks,
    }
    console.log(data)
    return { ...data, tip, index }
  }
  const labels = notes.map((n) => [n.start, before.score.notation!.labels[n.id]])
  const original = take(before)
  const peak = original.tip.findIndex(
    (v, i) => times[i] >= notes[0].start && v.hand === original.peaks.transfer,
  )
  return {
    before: original,
    after: take(after),
    times: times.map((t) => +t.toFixed(5)),
    labels,
    peak,
    finish: notes[2].end,
  }
}
const probes = [
  [0.182, false],
  [0.5, false],
  [0.182, true],
] as const
const controls = probes.map(([interval, same]) => {
  const { fixed, free } = twoTouches(interval, same)
  if (!assess(fixed).possible || !assess(free).possible) throw Error('A transfer control failed.')
  return {
    interval: Math.round(interval * 1000),
    same,
    fixed: rows(fixed)[1].transfer!.value,
    free: rows(free)[1].transfer!.value,
    digits: rows(free)
      .map((n) => digit(n.hit))
      .join(' → '),
  }
})
const data = { passages: [passageData(first), passageData(compareTransfers(2, first.before))], controls }
console.table(controls)
const template = readFileSync(new URL('../research/transfer-template.html', import.meta.url), 'utf8')
writeFileSync(
  new URL('../examples/clair-de-lune-bars-29-30.score.transfer.html', import.meta.url),
  template.replace('<!-- DATA -->', JSON.stringify(data)),
)

if (process.argv.includes('--full')) {
  const file = new URL('../examples/clair-de-lune-claude-debussy.mid', import.meta.url)
  const score = readMidi(readFileSync(file), 'Clair de lune')
  const prior = plan(score.notes, defaults, score.pedal, () => false)
  const forecast = plan(score.notes, defaults, score.pedal)
  const original = new Map(prior.assignments.map((n) => [n.id, digit(n)]))
  function summarize(run: string, proposal?: Plan) {
    const r = simulate(score, defaults, proposal)
    const { possible, handComfort: comfort } = assess(r)
    const { transfer } = r.measures
    let fourth = 0,
      high = 0
    for (let i = 0; i < transfer.length; i += PARTS) {
      let peak = 0
      for (let j = i; j < i + PARTS; j++) peak = Math.max(peak, transfer[j])
      fourth += peak ** 4
      if (peak >= 70) high++
    }
    return {
      run,
      possible,
      comfort,
      changed: r.solution.assignments.filter((n) => original.get(n.id) !== digit(n)).length,
      fourthPowerMean: round(((fourth * PARTS) / transfer.length) ** 0.25),
      handSecondsAtLeast70: round(high / HZ),
    }
  }
  console.table([
    summarize('Original', prior),
    summarize('Forecast only', forecast),
    summarize('With local replay'),
  ])
}
