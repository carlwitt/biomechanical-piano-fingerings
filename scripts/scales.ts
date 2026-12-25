import { writeFileSync } from 'node:fs'
import { scoreFromNotes } from '../src/engine/midi.ts'
import { simulate } from '../src/engine/simulate.ts'
import { defaults, type Side } from '../src/engine/types.ts'

const sources = [
  'https://www.pianoscales.org/major.html',
  'https://learnpianogame.com/guides/piano-scale-fingering-chart/',
  'https://www.masterpiano.com/piano-scales/b-flat-major',
]
const scales = [
  { key: 'C', tonic: 0, right: '12312345', left: '54321321' },
  { key: 'Db/C#', tonic: 1, right: '23123412', left: '32143213' },
  { key: 'D', tonic: 2, right: '12312345', left: '54321321' },
  { key: 'Eb', tonic: 3, right: '31234123', left: '32143213' },
  { key: 'E', tonic: 4, right: '12312345', left: '54321321' },
  { key: 'F', tonic: 5, right: '12341234', left: '54321321' },
  { key: 'F#/Gb', tonic: 6, right: '23412312', left: '43213214' },
  { key: 'G', tonic: 7, right: '12312345', left: '54321321' },
  { key: 'Ab', tonic: 8, right: '34123123', left: '32143213' },
  { key: 'A', tonic: 9, right: '12312345', left: '54321321' },
  { key: 'Bb', tonic: 10, right: '21231234', left: '32143213' },
  { key: 'B', tonic: 11, right: '12312345', left: '43214321' },
]
const intervals = [0, 2, 4, 5, 7, 9, 11, 12]
const results = []
for (const scale of scales) {
  for (const side of ['right', 'left'] as const) {
    for (const direction of ['ascending', 'descending'] as const) {
      const ascending = intervals.map(step => (side === 'right' ? 60 : 48) + scale.tonic + step)
      const pitches = direction === 'ascending' ? ascending : ascending.toReversed()
      const orient = (digits: string) => direction === 'ascending' ? digits : [...digits].reverse().join('')
      const reference = [...orient(scale[side])].map(Number)
      // Both starting fingers occur in published one-octave Bb RH charts.
      const alternatives = scale.key === 'Bb' && side === 'right' ? [orient('41231234')] : []
      const score = scoreFromNotes(scale.key + ' major ' + side + ' ' + direction, 120,
        pitches.map((pitch, i) => ({ pitch, start: .25 + i * .25, end: .45 + i * .25, velocity: 70 })))
      const r = simulate(score, { ...defaults, mode: side })
      const assignments = new Map(r.solution.assignments.map(n => [n.id, n]))
      const planned = score.notes.map(n => assignments.get(n.id)?.finger ?? null)
      const played = r.quality.pairs.map(n => n?.finger ?? null)
      const sequence = planned.map(n => n ?? '-').join('')
      const agreement = planned.filter((finger, i) => finger === reference[i]).length
      const mismatches = score.notes.flatMap((note, i) => planned[i] === reference[i] ? [] : [{
        degree: direction === 'ascending' ? i + 1 : 8 - i, pitch: note.pitch,
        reference: reference[i], planned: planned[i], played: played[i],
      }])
      const row = {
        key: scale.key, side: side as Side, direction, pitches, reference, alternatives, planned, played,
        agreement, exact: agreement === 8, acceptedVariant: alternatives.includes(sequence),
        matched: r.quality.matched, extra: r.quality.extra.length,
        onsetErrorMs: r.quality.timing, holdErrorMs: r.quality.duration,
        overlaps: r.measures.overlaps.length, maxCollisionMm: r.viability.maxCollision,
        motionPassed: r.viability.motionPassed, replayPassed: r.viability.passed,
        accelerationFrames: r.viability.accelerationFrames, angularViolations: r.viability.angularViolations,
        invalidCoordinates: r.viability.invalidCoordinates, peaks: r.viability.peaks, mismatches,
      }
      results.push(row)
      console.log([scale.key, side, direction, reference.join(''), sequence,
        agreement + '/8', r.quality.matched + '/8 attacks', r.quality.extra.length + ' extras'].join(' | '))
    }
  }
}
const summary = {
  cases: results.length,
  notes: results.length * 8,
  agreeingNotes: results.reduce((sum, r) => sum + r.agreement, 0),
  exactSequences: results.filter(r => r.exact).length,
  exactOrAcceptedVariant: results.filter(r => r.exact || r.acceptedVariant).length,
  matchedAttacks: results.reduce((sum, r) => sum + r.matched, 0),
  extras: results.reduce((sum, r) => sum + r.extra, 0),
  replayPassed: results.filter(r => r.replayPassed).length,
}
const metadata = {
  generatedAt: new Date().toISOString(), sources, settings: defaults,
  protocol: '12 distinct major-key pitch classes; one octave, hands separately; ascending and descending independently. RH tonics C4-B4, LH C3-B3. 120 BPM eighth notes, 250 ms onsets, 200 ms holds, velocity 70, no pedal. Default simulate() including local replay review; references never supplied to planner.',
  caveats: 'These are published pedagogical conventions, not unique correct fingerings or a professional performance dataset. Bb RH starting finger 2 is primary; 4 is an accepted sourced alternative. Descending references reverse the ascending sequence. Replay diagnostics evaluate the computed fingering, not the reference fingering.',
}
const base = new URL('../examples/major-scales.comparison', import.meta.url)
writeFileSync(new URL(base.href + '.json'), JSON.stringify({ ...metadata, summary, results }, null, 2) + '\n')
const headers = ['key', 'side', 'direction', 'reference', 'planned', 'played', 'agreement', 'exact',
  'acceptedVariant', 'matched', 'extra', 'maxCollisionMm', 'motionPassed', 'replayPassed']
const csv = results.map(r => [r.key, r.side, r.direction, r.reference.join(''),
  r.planned.map(n => n ?? '-').join(''), r.played.map(n => n ?? '-').join(''),
  r.agreement, r.exact, r.acceptedVariant, r.matched, r.extra, r.maxCollisionMm, r.motionPassed, r.replayPassed])
writeFileSync(new URL(base.href + '.csv'), [headers, ...csv].map(row => row.join(',')).join('\n') + '\n')
const report = [
  '# All major scales: computed vs published fingering',
  '', metadata.protocol, '', metadata.caveats, '',
  '## Sources', '', ...sources.map(source => '- ' + source), '',
  '## Summary', '',
  `- Exact primary-reference sequences: ${summary.exactSequences}/${summary.cases}.`,
  `- Exact sequences including the sourced Bb variant: ${summary.exactOrAcceptedVariant}/${summary.cases}.`,
  `- Individual finger agreement: ${summary.agreeingNotes}/${summary.notes} (${(100 * summary.agreeingNotes / summary.notes).toFixed(1)}%).`,
  `- Matched replay attacks: ${summary.matchedAttacks}/${summary.notes}; extra strikes: ${summary.extras}.`,
  `- Full sampled replay checks passed: ${summary.replayPassed}/${summary.cases}.`,
  '', '## Results', '',
  'Sequences list fingers in playback order; "-" means unassigned/missed. Agreement compares planned fingers, not only successful strikes. A mismatch is not proof of unplayability.',
  '', '| Key | Hand | Direction | Reference | Computed | Played | Agreement | Attacks | Extras | Max overlap mm | Replay checks |',
  '| --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- |',
  ...results.map(r => `| ${r.key} | ${r.side === 'right' ? 'RH' : 'LH'} | ${r.direction} | ${r.reference.join('')} | ${r.planned.map(n => n ?? '-').join('')} | ${r.played.map(n => n ?? '-').join('')} | ${r.agreement}/8 | ${r.matched}/8 | ${r.extra} | ${r.maxCollisionMm.toFixed(2)} | ${r.replayPassed ? 'Passed' : 'Failed'} |`),
  '', '## Reproduce', '', 'Run `npm run compare:scales` from the workspace root.',
  'Detailed per-note differences and motion peaks are in [JSON](./major-scales.comparison.json); [CSV](./major-scales.comparison.csv) provides the summary rows.',
]
writeFileSync(new URL(base.href + '.md'), report.join('\n') + '\n')
console.log('SUMMARY', JSON.stringify(summary))
