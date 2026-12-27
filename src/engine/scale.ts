import { keyFor } from './keyboard.ts'
import type { HandMotion } from './motion.ts'
import { requiredHand, sign, type Fingering, type Settings, type Source, type Strike } from './types.ts'

// Look for a single connected line that repeats the same seven steps across
// octaves. The score name, register, tempo and direction are immaterial.
export function scaleRun(notes: Source[], settings: Settings) {
  if (notes.length < 15) return
  const side = requiredHand(notes[0], settings)
  if (!side) return
  let low = Infinity, high = -Infinity, naturals = true
  const classes = new Set<number>()
  const skipped = new Set<number>()
  let direction = 0, turned = false
  for (const [i, n] of notes.entries()) {
    const key = keyFor(n.pitch)
    if (requiredHand(n, settings) !== side || !key) return
    if (key.black) naturals = false
    const prev = notes[i - 1]
    if (prev) {
      const step = n.pitch - prev.pitch
      const gap = n.start - prev.end
      if (!step || Math.abs(step) > 2 || n.start - prev.start <= .012 || gap < -.01 || gap > .2) return
      if (direction && direction !== Math.sign(step)) {
        if (turned || high - low < 24) return
        turned = true
      }
      direction = Math.sign(step)
      if (Math.abs(step) === 2) skipped.add((prev.pitch + direction) % 12)
    }
    low = Math.min(low, n.pitch)
    high = Math.max(high, n.pitch)
    classes.add(n.pitch % 12)
  }
  if (high - low < 24 || (high - low) % 12 || classes.size !== 7) return
  for (const pitch of skipped) if (classes.has(pitch)) return
  return { inner: side === 'right' ? low : high, outer: side === 'right' ? high : low, naturals }
}

type Run = NonNullable<ReturnType<typeof scaleRun>>

// Prefer adjacent fingers and a repeatable thumb crossing. A little finger
// can finish the run but would strand the hand in the middle of an octave.
// The outer endpoint may thus differ from its pitch class in other octaves.
export function scaleStep(run: Run, prev: Fingering | undefined, note: Fingering, digits: number[]) {
  const { pitch, finger, side } = note
  const black = keyFor(pitch)!.black
  let breaks = 0
  if (pitch === run.inner && !black && finger !== 1) breaks++
  if (pitch === run.outer) {
    if (!black && finger !== 5) breaks++
  } else {
    if (finger === 5 || (black && finger === 1)) breaks++
    const previous = digits[pitch % 12]
    if (previous && previous !== finger) breaks++
    digits[pitch % 12] = finger
  }
  if (prev) {
    const outward = (pitch - prev.pitch) * sign(side) > 0
    const a = outward ? prev.finger : finger, b = outward ? finger : prev.finger
    if (b !== a + 1 && !(b === 1 && (a === 3 || a === 4))) breaks++
  }
  return breaks
}

export function scalePenalty(run: Run, assignments: Fingering[]) {
  const digits: number[] = []
  let breaks = 0
  for (const [i, n] of assignments.entries()) breaks += scaleStep(run, assignments[i - 1], n, digits)
  // Give an isolated skip more weight than sub-point motion differences.
  return Math.min(8, 2 * breaks)
}

export function thumbCrossing(a: Strike, b: Strike) {
  return a.side === b.side && (a.finger === 1 || b.finger === 1) &&
    (a.pitch - b.pitch) * (a.finger - b.finger) * sign(a.side) < 0
}

// Keep the thumb inside the front lip. The crossing finger passes behind
// it. An intermediate target limits sliding on long little-finger holds.
export function naturalScaleContacts(motion: HandMotion, assignments: Fingering[]) {
  const crossing = new Set<number>()
  for (let i = 1; i < assignments.length; i++) {
    const a = assignments[i - 1], b = assignments[i]
    if (thumbCrossing(a, b)) crossing.add(a.finger === 1 ? b.id : a.id)
  }
  for (const track of motion.tracks) for (const g of track) {
    if (g.note.finger === 1) g.contactZ = -6
    else if (g.note.finger === 5) g.contactZ = -24
    else if (crossing.has(g.note.id)) g.contactZ = -37
  }
}
