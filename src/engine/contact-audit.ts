import { ON, RELEASE, strokeTime, type Keyboard, type Pad } from './keyboard.ts'
import { HZ } from './motion.ts'
import { thumbCrossing } from './scale.ts'
import type { Fingering, Source } from './types.ts'

// Thumb nail outside a crossing costs a little comfort but is not a failure.
export const thumbNailPenalty = (samples: number) => Math.min(2, 5 * samples / HZ)
export const HOLD_DEPTH = .75

export type ContactIssue = {
  kind: 'unintended' | 'shallow' | 'nail' | 'unsupported'
  pitch: number
  first: number
  last: number
  peak: number
  depth: number
  owner?: Pick<Pad, 'side' | 'finger' | 'region'>
  alsoHeld?: number
}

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
  issues: ContactIssue[] = []
  private latest: Partial<Record<ContactIssue['kind'], ContactIssue>>[] = Array.from({ length: 88 }, () => ({}))
  private notes: Source[][]
  private crossing: Set<number>
  private cursor = new Uint32Array(88)

  constructor(notes: Source[], assignments: Fingering[] = []) {
    this.notes = Array.from({ length: 88 }, () => [])
    for (const note of notes) this.notes[note.pitch - 21]?.push(note)
    this.crossing = crossingThumbs(assignments)
  }

  // A single key can lose support and be loaded by the wrong surface at once.
  private flag(kind: ContactIssue['kind'], board: Keyboard, i: number, frame: number) {
    this.summary[kind]++
    const depth = board.requests[i]
    let issue = this.latest[i][kind]
    if (issue && issue.last === frame - 1) {
      issue.last = frame
      if (kind === 'shallow' ? depth >= issue.depth : depth <= issue.depth) return
    } else {
      issue = { kind, pitch: i + 21, first: frame, last: frame, peak: frame, depth }
      this.issues.push(issue)
      this.latest[i][kind] = issue
    }
    // A returning key can retain its old owner even after pressure has ceased.
    const owner = depth > 0 ? board.owners[i] : undefined
    issue.owner = owner && { side: owner.side, finger: owner.finger, region: owner.region }
    if (kind === 'unintended') {
      const held = owner?.finger ? board.owners.findIndex((other, j) => j !== i && board.requests[j] >= ON &&
        other?.side === owner.side && other.finger === owner.finger) : -1
      issue.alsoHeld = held < 0 ? undefined : held + 21
    }
    issue.peak = frame
    issue.depth = depth
  }

  sample(board: Keyboard, t: number) {
    const frame = Math.round(t * HZ)
    for (let i = 0; i < 88; i++) {
      const notes = this.notes[i]
      while (notes[this.cursor[i]]?.end + RELEASE < t) this.cursor[i]++
      const note = notes[this.cursor[i]]
      const depth = board.requests[i]
      if (!note || t < note.start - ON * strokeTime(note.velocity) - .012) {
        if (depth > 0) this.flag('unintended', board, i, frame)
        continue
      }
      if (t >= note.start + .05 && t < note.end - .05 && depth < HOLD_DEPTH) this.flag('shallow', board, i, frame)
      if (depth < ON && !(depth > 0 && t >= note.start && t < note.end)) continue
      const region = board.owners[i]?.region
      if (region === 'nail') this.flag('nail', board, i, frame)
      else if (region === 'thumb nail') this.summary[this.crossing.has(note.id) ? 'crossingNail' : 'thumbNail']++
      else if (region !== 'pad' && region !== 'thumb edge') this.flag('unsupported', board, i, frame)
    }
  }
}
