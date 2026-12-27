import { writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads'
import { extendedCases, scaleScore, type ScaleCase } from '../research/scale-protocol.ts'
import { simulate } from '../src/engine/simulate.ts'
import { assess } from '../src/engine/assessment.ts'
import { defaults } from '../src/engine/types.ts'

function evaluate(item: ScaleCase) {
  const score = scaleScore(item)
  const r = simulate(score, { ...defaults, mode: item.side })
  const g = assess(r)
  const assigned = new Map(r.solution.assignments.map((n) => [n.id, n.finger]))
  const sequence = score.notes.map((n) => assigned.get(n.id) ?? '-')
  return {
    ...item,
    digits: sequence.join(''),
    played: r.quality.pairs.map((h) => h?.finger ?? '-').join(''),
    repeats: sequence.filter((d, i) => d !== '-' && d === sequence[i - 1]).length,
    notes: score.notes.length,
    matched: r.quality.matched,
    extras: r.quality.extra.length,
    possible: g.possible,
    reason: g.reason,
    collisionFrames: r.viability.collisionFrames,
    accelerationFrames: r.viability.accelerationFrames,
    angularViolations: r.viability.angularViolations,
    onsetErrorMs: r.quality.timing,
    holdErrorMs: r.quality.duration,
    velocityError: r.quality.velocity,
    fidelityError: g.fidelityError,
    comfort: g.comfort,
    ...r.search,
    ...r.contacts.summary,
  }
}
type Row = ReturnType<typeof evaluate>

if (!isMainThread) {
  for (const job of workerData as { index: number; item: ScaleCase }[]) {
    parentPort!.postMessage({ index: job.index, row: evaluate(job.item) })
  }
}

export async function extendedBenchmark(keys: { key: string; tonic: number }[]) {
  const cases = extendedCases(keys)
  const results: Row[] = new Array(cases.length)
  const count = Math.min(4, availableParallelism())
  let completed = 0
  await Promise.all(
    Array.from(
      { length: count },
      (_, n) =>
        new Promise<void>((resolve, reject) => {
          const jobs = cases.flatMap((item, index) => (index % count === n ? [{ item, index }] : []))
          const worker = new Worker(new URL(import.meta.url), { workerData: jobs })
          worker.on('message', ({ index, row }) => {
            results[index] = row
            if (++completed % 12 === 0) console.log('Two octaves', completed, '/', results.length)
          })
          worker.on('error', reject)
          worker.on('exit', (code) =>
            code ? reject(Error('Scale worker exited with code ' + code)) : resolve(),
          )
        }),
    ),
  )
  if (completed !== cases.length) throw Error('Incomplete scale benchmark')
  const csv = [Object.keys(results[0]), ...results.map((r) => Object.values(r))]
    .map((row) => row.map((x) => (typeof x === 'string' ? '"' + x.replaceAll('"', '""') + '"' : x)).join(','))
    .join('\n')
  writeFileSync(new URL('../research/results/major-scales.extended.csv', import.meta.url), csv + '\n')
  const rows = [
    '## Two octaves',
    '',
    'The turnaround ascends and returns to the starting key with a single attack at the top. Each group covers 12 keys and both hands. Eighth notes retain 80% of the onset interval at every tempo. These runs test continuation without imposing one-octave fingerings. Errors are mean absolute deviations per matched note, averaged across runs. Repeats count consecutive notes assigned to the same digit on different keys.',
    '',
    '| BPM | Path | Passed | Attacks | Extras | Repeats | Hold error (ms) | Velocity error | Comfort |',
    '| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ]
  for (const bpm of [80, 120, 160])
    for (const direction of ['ascending', 'descending', 'turnaround']) {
      const group = results.filter((r) => r.bpm === bpm && r.direction === direction)
      const total = (f: (r: Row) => number) => group.reduce((v, r) => v + f(r), 0)
      const mean = (f: (r: Row) => number | null) => {
        const values = group.map(f).filter((v) => v != null)
        return values.length ? (values.reduce((v, n) => v + n, 0) / values.length).toFixed(2) : '—'
      }
      rows.push(
        '| ' +
          [
            bpm,
            direction,
            group.filter((r) => r.possible).length + '/' + group.length,
            total((r) => r.matched) + '/' + total((r) => r.notes),
            total((r) => r.extras),
            total((r) => r.repeats),
            mean((r) => r.holdErrorMs),
            mean((r) => r.velocityError),
            mean((r) => (r.possible ? r.comfort : null)),
          ].join(' | ') +
          ' |',
      )
    }
  console.log('Extended checks passed', results.filter((r) => r.possible).length, '/', results.length)
  return [
    ...rows,
    '',
    '[All extended runs and contact measurements](./major-scales.extended.csv). Comfort averages include feasible runs only.',
    '',
  ]
}
