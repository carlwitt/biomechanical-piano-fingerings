import { ON, RELEASE, strokeTime, type Keyboard, type Pad } from './keyboard.ts'
import { HZ } from './motion.ts'
import { thumbCrossing } from './scale.ts'
import type { Fingering, Source, Strike } from './types.ts'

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
  private changes = new Map<number, { note: Fingering; takeover?: number; failed: boolean }>()

  constructor(notes: Source[], assignments: Fingering[] = []) {
    this.notes = Array.from({ length: 88 }, () => [])
    for (const note of notes) this.notes[note.pitch - 21]?.push(note)
    this.crossing = crossingThumbs(assignments)
    for (const note of assignments) if (note.substitution)
      this.changes.set(note.id, { note, failed: false })
  }

  verifyChanges(pairs: (Strike | null)[], notes: Source[]) {
    if (!this.changes.size) return true
    let verified = 0
    for (const [i, n] of notes.entries()) {
      const change = this.changes.get(n.id), hit = pairs[i]
      if (!change || change.failed || !hit || change.takeover === undefined ||
          hit.side !== change.note.side || hit.finger !== change.note.finger ||
          change.takeover - hit.start < .04 || hit.end - change.takeover < .04 || hit.end < n.end - .04) continue
      hit.substitution = change.note.substitution
      hit.takeover = change.takeover
      verified++
    }
    return verified === this.changes.size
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
      const change = this.changes.get(note.id)
      if (change && t >= note.start + .04 && t < note.end - .04) {
        const owner = board.owners[i]
        if (depth < ON || owner?.side !== change.note.side || owner.region === 'link' ||
            (owner.finger !== change.note.finger && owner.finger !== change.note.substitution))
          change.failed = true
        else if (owner.finger === change.note.substitution) change.takeover ??= t
        else change.takeover = undefined
      }
      if (depth < ON && !(depth > 0 && t >= note.start && t < note.end)) continue
      const region = board.owners[i]?.region
      if (region === 'nail') this.flag('nail', board, i, frame)
      else if (region === 'thumb nail') this.summary[this.crossing.has(note.id) ? 'crossingNail' : 'thumbNail']++
      else if (region !== 'pad' && region !== 'thumb edge') this.flag('unsupported', board, i, frame)
    }
  }
}
