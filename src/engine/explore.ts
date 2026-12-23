import { alternativePlans, plan, type Plan } from './planner.ts'
import { simulate, type Result } from './simulate.ts'
import { defaults, type Score, type Settings } from './types.ts'

export type Candidate = { signature: string; baseline: boolean; result: Result }

export function passage(score: Score, start: number, end: number): Score {
  const duration = Math.max(0, ...score.notes.map(n => n.end), score.pedal?.at(-1)?.end ?? 0)
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end > duration)
    throw Error('Choose a passage with 0 ≤ start < end, within the piece.')
  const notes = score.notes.filter(n => n.start < end && n.end > start).map(n => ({
    ...n, start: Math.max(n.start, start) - start, end: Math.min(n.end, end) - start,
  }))
  if (!notes.length) throw Error('This passage contains no notes. Choose another time range.')
  const pedal = score.pedal?.filter(p => p.start < end && p.end > start).map(p => ({
    start: Math.max(p.start, start) - start, end: Math.min(p.end, end) - start,
  }))
  return { name: score.name + ' · passage ' + start.toFixed(3) + '–' + end.toFixed(3) + ' s',
    bpm: score.bpm, notes, pedal }
}

export function fingeringSignature(proposal: Plan) {
  return proposal.assignments.map(n => n.id + ':' + n.side + ':' + n.finger).join(',')
}

export function* explore(score: Score, settings: Settings, beamWidth: number, excluded: string[]): Generator<Candidate> {
  const seen = new Set(excluded)
  const proposalSettings = { ...settings, scale: settings.mode === 'both' ? settings.scale : settings.scale / defaults.scale }
  const baseline = plan(score.notes, proposalSettings, score.pedal)
  const signature = fingeringSignature(baseline)
  if (!seen.has(signature)) {
    seen.add(signature)
    yield { signature, baseline: true, result: simulate(score, settings, baseline) }
  }
  let count = 0
  for (const proposal of alternativePlans(score.notes, proposalSettings, score.pedal, beamWidth)) {
    const signature = fingeringSignature(proposal)
    if (seen.has(signature)) continue
    seen.add(signature)
    yield { signature, baseline: false, result: simulate(score, settings, proposal) }
    if (++count === 3) break
  }
}

export function compareCandidates(a: Candidate, b: Candidate) {
  const values = ({ result: r }: Candidate) => [
    r.viability.passed ? 0 : 1,
    r.score.notes.length - r.quality.matched + r.quality.extra.length,
    r.viability.invalidCoordinates,
    r.viability.collisionFrames,
    r.viability.accelerationFrames + r.viability.angularViolations,
    r.quality.timing ?? Infinity,
    r.solution.effort,
  ]
  const left = values(a), right = values(b)
  for (let i = 0; i < left.length; i++) {
    if (left[i] !== right[i]) return left[i] < right[i] ? -1 : 1
  }
  return 0
}
