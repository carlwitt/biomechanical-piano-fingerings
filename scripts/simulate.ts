import { passageArgs, selectBars } from './passage.ts'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { basename, dirname, extname, join, resolve } from 'node:path'
import loadMujoco from '@mujoco/mujoco'
import { readMidi, writeMidi } from '../src/engine/midi.ts'
import { readMusicXML, markedXML, notationFor } from '../src/engine/musicxml.ts'
import { assess, simulateImported, choicesOf } from '../src/engine/ergonomics.ts'
import { withMuscles } from '../src/engine/muscles.ts'
import { asCsv, peakTransfer, pedalCsv } from '../src/engine/report.ts'
import { action } from '../src/engine/contact.ts'
import { pedalReference } from '../src/engine/pedal.ts'
import { TRANSFER_REFERENCE, TRANSFER_WINDOW } from '../src/engine/transfer.ts'
import { HZ } from '../src/engine/simulate.ts'
import { defaults } from '../src/engine/types.ts'

async function run() {
  const { positional: args, bars } = passageArgs(process.argv.slice(2))
  const lockStaffHands = !args.includes('--no-staff-lock')
  const [file, output, mode = 'both'] = args.filter(arg => arg !== '--no-staff-lock')
  if (!file || !['left', 'right', 'both'].includes(mode)) {
    throw Error('Usage: npm run simulate -- input.mid|input.musicxml|input.mxl [output.mid] [both|left|right] [--no-staff-lock] [--bars 29-30]')
  }
  const xml = /\.(musicxml|xml|mxl)$/i.test(file)
  const base = file.replace(/\.(midi?|musicxml|mxl|xml)$/i, '')
  const input = await readFile(file)
  const source = (xml ? readMusicXML : readMidi)(input, basename(file))
  const score = selectBars(source, bars)
  const sibling = xml && ['.mid', '.midi'].some(ext => existsSync(base + ext))
  const name = basename(base) + (sibling ? '.score' : '') + (bars ? '.bars-' + bars : '')
  const dest = output ?? join('output', name + '.simulated.mid')
  if (!/^\.midi?$/i.test(extname(dest))) throw Error('The output must end in .mid or .midi')
  if (resolve(file) === resolve(dest)) throw Error('Choose a different output file.')
  const csv = dest.replace(/\.midi?$/i, '.csv')
  const settings = { ...defaults, mode: mode as typeof defaults.mode, lockStaffHands }
  const handXML = await readFile(new URL('../src/engine/myohand-muscles.xml', import.meta.url), 'utf8')
  const { automatic, result } = withMuscles(await loadMujoco(), handXML,
    scoreMuscles => simulateImported(score, settings, { scoreMuscles }))
  const evaluation = assess(result)
  const reference = assess(automatic)
  console.log(evaluation.possible ? 'Possible · ergonomics ' + evaluation.comfort + '/100' :
    'Impossible in model · ' + evaluation.reason)
  if (result.search.reference) console.log('Using the complete MusicXML reference fingering')
  else console.log(reference.possible ? 'Automatic fingering ' + reference.comfort + '/100' : 'Automatic fingering failed')
  const { quality, measures, viability } = result
  const report = dest.replace(/\.midi?$/i, '.checks.json')
  const peaks = Object.fromEntries(Object.entries(viability.peaks).map(([name, p]) =>
    [name, { ...p, seconds: p.frame / HZ }]))
  const { pairs, extra, ...errors } = quality
  const transfer = peakTransfer(result)
  await mkdir(dirname(dest), { recursive: true })
  await writeFile(report, JSON.stringify({
    piece: score.name, bars, settings: result.settings, samplesPerSecond: HZ,
    evaluation, automatic: result.search.reference ? undefined : reference, search: result.search,
    muscles: result.muscles, patternPenalty: result.patternPenalty, legatoPenalty: result.legatoPenalty,
    contact: { action, ...result.contacts.summary },
    unisons: score.unisons ?? {},
    pedal: { referenceSeconds: pedalReference, ...result.pedaling },
    transfer: { windowSeconds: TRANSFER_WINDOW, referenceMps2: TRANSFER_REFERENCE,
      peak: { ...transfer, seconds: transfer.frame / HZ } },
    handModel: 'MyoSim 0.2.5 / MyoHand (kinematics and passive muscle tension)',
    motion: { ...viability, upperBody: result.body.summary, peaks, overlaps: measures.overlaps },
    midi: { ...errors, inputs: score.notes.length, extra, missed: score.notes.filter((_,i)=>!pairs[i]) },
  }, null, 2) + '\n')
  await writeFile(dest, writeMidi(result.strikes, score))
  await writeFile(csv, asCsv(result))
  if (result.pedaling.events.length) {
    const pedalPath = dest.replace(/\.midi?$/i, '.pedal.csv')
    await writeFile(pedalPath, pedalCsv(result))
    console.log(result.pedaling.events.length + ' pedal presses · ' + result.pedaling.flagged +
      ' flagged · ' + result.pedaling.penalty.toFixed(1) + ' points deducted')
    console.log(pedalPath)
  }
  if (score.unisons) console.log('Shared attacks across voices · ' + Object.keys(score.unisons).length)
  const notated = dest.replace(/\.midi?$/i, '.musicxml')
  if (resolve(notated) !== resolve(file)) {
    const fingers = choicesOf(result)
    await writeFile(notated, markedXML(notationFor(score, fingers), fingers, false, score.notation?.pins ?? {}))
    console.log(notated)
  }
  if (score.duplicates) console.log('Skipped ' + score.duplicates + ' duplicate zero-length note events')
  console.log(quality.matched + '/' + score.notes.length + ' attacks matched, ' + quality.extra.length + ' extra')
  if (quality.matched) console.log('Mean absolute errors in ms — onset ' +
    quality.timing!.toFixed(3) + ', duration ' + quality.duration!.toFixed(3) + ', velocity ' + quality.velocity!.toFixed(3) + ' MIDI units')
  console.log(result.search.fingerings + ' distinct fingerings · MIDI error ' + quality.fidelityError.toFixed(4) +
    ' · contact deduction ' + evaluation.contactPenalty.toFixed(2) + ' pts')
  console.log('Wrist travel at ' + HZ + ' Hz · ' + (measures.travel / 1000).toFixed(3) + ' m')
  const peak = measures.overlaps.reduce((max, o) => Math.max(max, o.mm), 0)
  console.log(measures.overlaps.length + ' overlap intervals, maximum penetration ' + peak.toFixed(2) + ' mm')
  if (quality.sounding != null) console.log('Mean sounding length error with pedal ' + quality.sounding.toFixed(3) + ' ms')
  const template = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8').catch(() => null)
  if (template) {
    const html = dest.replace(/\.midi?$/i, '.html')
    const tag = '<meta name="keyform-midi" data-format="' + (xml ? 'xml' : 'midi') + '" data-title="' + encodeURIComponent(source.name) +
      (bars ? '" data-bars="' + bars : '') +
      '" data-mode="' + mode + '" data-staff-lock="' + lockStaffHands + '" content="' + input.toString('base64') + '">'
    await writeFile(html, template.replace('</head>', tag + '</head>'))
    console.log(html)
  }
  const arm = result.body.summary
  console.log('Arm model at 60 Hz · wrist travel ' + arm.travelMm.toFixed(1) + ' mm, reversal travel ' +
    arm.reversalMm.toFixed(1) + ' mm, RMS ' + arm.rmsWrist.toFixed(2) + ' m/s², peak reach error ' +
    arm.maxResidualMm.toFixed(2) + ' mm, arm deduction ' + arm.penalty.toFixed(2))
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
