import { ON, RELEASE, strokeTime, type Keyboard } from './keyboard.ts'
import { HZ } from './motion.ts'
import { thumbCrossing } from './scale.ts'
import type { Fingering, Source } from './types.ts'

// Thumb nail outside a crossing costs a little comfort but is not a failure.
export const thumbNailPenalty = (samples: number) => Math.min(2, 5 * samples / HZ)

// Thumb notes that pass under, or under which a finger passes.
export function crossingThumbs(assignments: Fingering[]) {
  const thumbs = new Set<number>()
  for (const side of ['left', 'right']) {
    const line = assignments.filter(n => n.side === side)
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i]
      if (thumbCrossing(a, b)) thumbs.add(a.finger === 1 ? a.id : b.id)
    }
  }
  return thumbs
}

// Inspect actual displacement requests, including sub-threshold touches.
// Free key return after release is not a new press.
export class ContactAudit {
  summary = { unintended: 0, unsupported: 0, shallow: 0, nail: 0, thumbNail: 0, crossingNail: 0 }
  private notes: Source[][]
  private crossing: Set<number>
  private cursor = new Uint32Array(88)

  constructor(notes: Source[], assignments: Fingering[] = []) {
    this.notes = Array.from({ length: 88 }, () => [])
    for (const note of notes) this.notes[note.pitch - 21]?.push(note)
    this.crossing = crossingThumbs(assignments)
  }

  sample(board: Keyboard, t: number) {
    for (let i = 0; i < 88; i++) {
      const notes = this.notes[i]
      while (notes[this.cursor[i]]?.end + RELEASE < t) this.cursor[i]++
      const note = notes[this.cursor[i]]
      const depth = board.requests[i]
      if (!note || t < note.start - ON * strokeTime(note.velocity) - .012) {
        if (depth > 0) this.summary.unintended++
        continue
      }
      if (t >= note.start + .05 && t < note.end - .05 && depth < .75) this.summary.shallow++
      if (depth < ON && !(depth > 0 && t >= note.start && t < note.end)) continue
      const region = board.owners[i]?.region
      if (region === 'nail') this.summary.nail++
      else if (region === 'thumb nail') this.summary[this.crossing.has(note.id) ? 'crossingNail' : 'thumbNail']++
      else if (region !== 'pad' && region !== 'thumb edge') this.summary.unsupported++
    }
  }
}
