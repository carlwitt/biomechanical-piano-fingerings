import { pitchName } from './types.ts'
import type { Side, Source, Strike } from './types.ts'
import { soundingError, type Result } from './simulate.ts'

type Digit = { side: Side; finger: number }
export const digit = (d?: Digit | null) => d ? (d.side === 'left' ? 'L' : 'R') + d.finger : ''
export function rows(result: Result) {
  const planned = new Map(result.solution.assignments.map(n => [n.id, n]))
  function row(input: Source | null, hit: Strike | null) {
    const n = (input || hit)!
    const assignment = input && planned.get(input.id)
    return {
      pitch: n.pitch, name: pitchName(n.pitch), time: n.start, input, hit, assignment,
      onset: hit && input ? (hit.start - input.start) * 1000 : null,
      sounding: hit && input ? soundingError(input, hit, result.score.pedal) : null,
      duration: hit && input ? (hit.end - hit.start - (input.end - input.start)) * 1000 : null,
    }
  }
  return [
    ...result.score.notes.map(n => row(n, result.quality.pairs[n.id])),
    ...result.quality.extra.map(hit => row(null, hit)),
  ].sort((a, b) => a.time - b.time || a.pitch - b.pitch)
}

export function asCsv(result: Result) {
  const header = 'pitch,note,input_start_s,input_end_s,input_velocity,planned_finger,played_finger,output_start_s,output_end_s,output_velocity,onset_error_ms,duration_error_ms,sounding_error_ms,status'
  const lines = rows(result).map(r => [
    r.pitch, r.name, r.input?.start.toFixed(5), r.input?.end.toFixed(5), r.input?.velocity,
    digit(r.assignment), digit(r.hit), r.hit?.start.toFixed(5), r.hit?.end.toFixed(5),
    r.hit?.velocity, r.onset?.toFixed(3), r.duration?.toFixed(3), r.sounding?.toFixed(3),
    !r.input ? 'extra' : r.hit ? 'matched' : 'missed',
  ].join(','))
  return [header, ...lines, ''].join('\r\n')
}
