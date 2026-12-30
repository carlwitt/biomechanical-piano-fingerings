import { pitchName } from './types.ts'
import type { Side, Source, Strike } from './types.ts'
import { HZ, soundingError, type Result } from './simulate.ts'
import { PARTS } from './hand.ts'
import { largestPart, STRIDE } from './stress.ts'
import { pedalAt, pedalFlags } from './pedal.ts'

type Digit = { side: Side; finger: number; substitution?: number }
export const digit = (d?: Digit | null) => d ? (d.side === 'left' ? 'L' : 'R') + d.finger +
  (d.substitution ? '–' + d.substitution : '') : ''
export function peakTransfer(result: Result) {
  const { transfer } = result.measures
  const index = largestPart(transfer, 0, transfer.length)
  return { frame: Math.floor(index / STRIDE), part: index % STRIDE, value: transfer[index] }
}

// Use the measured striker and physical attack time, including unplanned hits.
function landing(result: Result, hit: Strike) {
  const frame = Math.max(0, Math.round(hit.start * HZ))
  const part = (hit.side === 'right' ? PARTS : 0) + 3 * (hit.finger - 1) + 2
  return { frame, part, value: result.measures.transfer[frame * STRIDE + part] }
}

export function rows(result: Result) {
  const planned = new Map(result.solution.assignments.map(n => [n.id, n]))
  function row(input: Source | null, hit: Strike | null) {
    const n = (input || hit)!
    const assignment = input && planned.get(input.id)
    return {
      pitch: n.pitch, name: pitchName(n.pitch), time: n.start, input, hit, assignment,
      transfer: hit && landing(result, hit),
      contact: hit && result.contacts.readings.get(hit),
      pedal: hit ? pedalAt(result.pedaling.events, hit.start) : -1,
      voices: input ? result.score.unisons?.[input.id] ?? 1 : 0,
      onset: hit && input ? (hit.start - input.start) * 1000 : null,
      sounding: hit && input ? soundingError(input, hit, result.score) : null,
      duration: hit && input ? (hit.end - hit.start - (input.end - input.start)) * 1000 : null,
    }
  }
  return [
    ...result.score.notes.map((n, i) => row(n, result.quality.pairs[i])),
    ...result.quality.extra.map(hit => row(null, hit)),
  ].sort((a, b) => a.time - b.time || a.pitch - b.pitch)
}

export function asCsv(result: Result) {
  const header = 'pitch,note,input_start_s,input_end_s,input_velocity,planned_finger,played_finger,output_start_s,output_end_s,output_velocity,onset_error_ms,duration_error_ms,sounding_error_ms,status,voices,pedal_at_strike,pedal_number,estimated_force_N,estimated_moment_Nm,edge_margin_mm,offset_loss_fraction,contact_drift_mm,transfer_0_100,min_front_margin_mm'
  const lines = rows(result).map(r => [
    r.pitch, r.name, r.input?.start.toFixed(5), r.input?.end.toFixed(5), r.input?.velocity,
    digit(r.assignment), digit(r.hit), r.hit?.start.toFixed(5), r.hit?.end.toFixed(5),
    r.hit?.velocity, r.onset?.toFixed(3), r.duration?.toFixed(3), r.sounding?.toFixed(3),
    !r.input ? 'extra' : r.hit ? 'matched' : 'missed', r.voices, r.hit ? (r.pedal < 0 ? 'up' : 'down') : '',
    r.pedal < 0 ? '' : r.pedal + 1, r.contact?.forceN.toFixed(4), r.contact?.momentNm.toFixed(5),
    r.contact?.marginMm.toFixed(3), r.contact?.lostFraction, r.contact?.driftMm.toFixed(3), r.transfer?.value,
    r.contact?.frontMarginMm.toFixed(3),
  ].join(','))
  return [header, ...lines, ''].join('\r\n')
}

export function pedalCsv(result: Result) {
  const header = 'pedal_number,down_s,up_s,hold_ms,previous_gap_ms,cycle_ms,clipped,timing_flags,severity_0_100'
  const ms = (s: number | null) => s == null ? '' : (1000 * s).toFixed(3)
  const data = result.pedaling.events.map((p, i) => [
    i + 1, p.start.toFixed(7), p.end.toFixed(7), ms(p.hold), ms(p.gap), ms(p.cycle), p.clipped,
    pedalFlags(p), Math.round(p.severity * 100),
  ].join(','))
  return [header, ...data, ''].join('\r\n')
}
