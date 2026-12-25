import { alternativePlans, type Plan } from './planner.ts'
import { solve, planningSettings, simulate, type Result } from './simulate.ts'
import type { PinMap, Score, Settings } from './types.ts'

export type Candidate = { signature: string; baseline: boolean; result: Result }

export function passage(score: Score, start: number, end: number): Score {
  const duration = Math.max(0, ...score.notes.map(n => n.end), score.pedal?.at(-1)?.end ?? 0)
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end > duration)
    throw Error('Choose a passage with 0 ≤ start < end, within the piece.')
  // Tick accumulation and tempo integration can differ by a few ulps.
  // Never synthesize a near-zero attack on the wrong side of a barline.
  const overlaps = (n: { start: number; end: number }) => n.start < end - 1e-8 && n.end > start + 1e-8
  const notes = score.notes.filter(overlaps).map(n => ({
    ...n, start: Math.max(n.start, start) - start, end: Math.min(n.end, end) - start,
  }))
  if (!notes.length) throw Error('This passage contains no notes. Choose different bars.')
  const pedal = score.pedal?.filter(overlaps).map(p => ({
    start: Math.max(p.start, start) - start, end: Math.min(p.end, end) - start,
  }))
  const pedalCut = {
    start: !!score.pedal?.some(p => p.start < start - 1e-8 && p.end > start + 1e-8) ||
      (!!score.pedalCut?.start && score.pedal?.[0]?.start === start),
    end: !!score.pedal?.some(p => p.start < end - 1e-8 && p.end > end + 1e-8) ||
      (!!score.pedalCut?.end && score.pedal?.at(-1)?.end === end),
  }
  const shared = notes.filter(n => score.unisons?.[n.id])
  const unisons = shared.length ? Object.fromEntries(shared.map(n => [n.id, score.unisons![n.id]])) : undefined
  return { name: score.name + ' · passage ' + start.toFixed(3) + '–' + end.toFixed(3) + ' s',
    bpm: score.bpm, notes, pedal, pedalCut, unisons, tempos: score.tempos, meter: score.meter,
    meters: score.meters, barStarts: score.barStarts, barNumbers: score.barNumbers,
    timeOffset: (score.timeOffset ?? 0) + start }
}

export function fingeringSignature(proposal: Plan) {
  return proposal.assignments.map(n => n.id + ':' + n.side + ':' + n.finger).join(',')
}

// Excerpts keep source IDs, so constraints outside the excerpt are irrelevant.
export function pinsFor(score: Score, pins: PinMap): PinMap {
  const active: PinMap = {}
  for (const n of score.notes) if (pins[n.id]) active[n.id] = pins[n.id]
  return active
}

export function* explore(score: Score, settings: Settings, beamWidth: number, excluded: string[],
  fixed: PinMap = {}): Generator<Candidate> {
  const seen = new Set(excluded)
  const selected = pinsFor(score, fixed)
  const pins = Object.keys(selected).length ? selected : undefined
  const proposalSettings = planningSettings(settings)
  const baseline = solve(score, settings, pins)
  const signature = fingeringSignature(baseline.solution)
  if (!seen.has(signature)) {
    seen.add(signature)
    yield { signature, baseline: true, result: baseline }
  }
  let count = 0
  for (const proposal of alternativePlans(score.notes, proposalSettings, score.pedal, beamWidth, pins, score.unisons)) {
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
    r.quality.sharedShortfallMs,
    r.quality.fidelityError,
    r.solution.effort,
  ]
  const left = values(a), right = values(b)
  for (let i = 0; i < left.length; i++) {
    if (left[i] !== right[i]) return left[i] < right[i] ? -1 : 1
  }
  return 0
}
