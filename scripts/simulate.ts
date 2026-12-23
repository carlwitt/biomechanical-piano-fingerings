import { readFile, writeFile } from 'node:fs/promises'
import { basename, extname, resolve } from 'node:path'
import { readMidi, writeMidi } from '../src/engine/midi.ts'
import { asCsv } from '../src/engine/report.ts'
import { HZ, simulate } from '../src/engine/simulate.ts'
import { defaults } from '../src/engine/types.ts'

async function run() {
  const [file, output, mode = 'both'] = process.argv.slice(2)
  if (!file || !['left', 'right', 'both'].includes(mode)) {
    throw Error('Usage: npm run simulate -- input.mid [output.mid] [both|left|right]')
  }
  const dest = output ?? file.replace(/\.midi?$/i, '') + '.simulated.mid'
  if (!/^\.midi?$/i.test(extname(dest))) throw Error('The output must end in .mid or .midi')
  if (resolve(file) === resolve(dest)) throw Error('Choose a different output file.')
  const csv = dest.replace(/\.midi?$/i, '.csv')
  const input = await readFile(file)
  const score = readMidi(input, basename(file))
  const result = simulate(score, { ...defaults, mode: mode as typeof defaults.mode })
  const { quality, measures, viability } = result
  const report = dest.replace(/\.midi?$/i, '.checks.json')
  const peaks = Object.fromEntries(Object.entries(viability.peaks).map(([name, p]) =>
    [name, { ...p, seconds: p.frame / HZ }]))
  const { pairs, extra, ...errors } = quality
  await writeFile(report, JSON.stringify({
    piece: score.name, settings: result.settings, samplesPerSecond: HZ,
    handModel: 'MyoSim 0.2.5 / MyoHand (kinematics)',
    motion: { ...viability, peaks, overlaps: measures.overlaps },
    midi: { ...errors, inputs: score.notes.length, extra, missed: score.notes.filter((_,i)=>!pairs[i]) },
  }, null, 2) + '\n')
  await writeFile(dest, writeMidi(result.strikes, score.pedal))
  await writeFile(csv, asCsv(result))
  if (score.duplicates) console.log('Skipped ' + score.duplicates + ' duplicate zero-length note events')
  console.log(quality.matched + '/' + score.notes.length + ' attacks matched, ' + quality.extra.length + ' extra')
  if (quality.matched) console.log('Mean absolute errors in ms — onset ' +
    quality.timing!.toFixed(3) + ', duration ' + quality.duration!.toFixed(3))
  console.log('Wrist travel ' + (measures.travel / 1000).toFixed(3) + ' m')
  const peak = measures.overlaps.reduce((max, o) => Math.max(max, o.mm), 0)
  console.log(measures.overlaps.length + ' overlap intervals, maximum penetration ' + peak.toFixed(2) + ' mm')
  if (quality.sounding != null) console.log('Mean sounding length error with pedal ' + quality.sounding.toFixed(3) + ' ms')
  const template = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8').catch(() => null)
  if (template) {
    const html = dest.replace(/\.midi?$/i, '.html')
    const tag = '<meta name="keyform-midi" data-title="' + encodeURIComponent(score.name) +
      '" data-mode="' + mode + '" content="' + input.toString('base64') + '">'
    await writeFile(html, template.replace('</head>', tag + '</head>'))
    console.log(html)
  }
  console.log('Motion checks ' + (viability.motionPassed ? 'passed' : 'failed') +
    ', ' + viability.accelerationFrames + ' frames over linear limits, ' +
    viability.angularViolations + ' angular violations')
  for (const [part, p] of Object.entries(viability.peaks)) {
    console.log(part + ' peak ' + p.value.toFixed(2) + ' m/s² at ' + (p.frame/HZ).toFixed(3) + ' s')
  }
  console.log(dest + '\n' + csv + '\n' + report)
}

run().catch(e => {
  console.error(e instanceof Error ? e.message : e)
  process.exitCode = 1
})
