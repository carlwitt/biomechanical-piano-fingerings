export type Side = 'left' | 'right'
export type Mode = 'both' | Side
export type Point = { x: number; y: number; z: number }
export type Wrist = { x: number; z: number }
export type Note = { pitch: number; start: number; end: number; velocity: number }
export type Source = Note & { id: number; staff?: 1 | 2; handPin?: Side }
export type Fingering = Source & { side: Side; finger: number; substitution?: number; target: Point }
export type Strike = Note & { side: Side; finger: number; substitution?: number; takeover?: number }
export type PedalSpan = { start: number; end: number; pressId?: number }
export interface Pedals {
  soft?: PedalSpan[]
  sostenuto?: (PedalSpan & { captured?: number[] })[]
  pedal?: PedalSpan[]
}
export type Pin = { side: Side; finger?: number; substitution?: number; overrideStaff?: boolean }
export type PinMap = Record<number, Pin>
export type Choice = Pin & { finger: number }
export function handOnly(p?: Pin) {
  return p && (p.finger === undefined || p.overrideStaff) ? p.side : undefined
}
export function fitsPin(choice: Choice | undefined, pin: Pin) {
  return choice?.side === pin.side && (pin.finger === undefined ||
    (choice.finger === pin.finger && choice.substitution === pin.substitution))
}
export function fingeringConflict(a?: Pin | null, b?: Pin) {
  return a?.finger != null && b?.finger != null &&
    (a.side !== b.side || a.finger !== b.finger || a.substitution !== b.substitution)
}
export type FingeringMap = Record<number, Choice>
export interface Notation {
  xml: string
  barQuarters: number[]
  noteIds: number[]
  fingers: FingeringMap
  pins: PinMap
  staffHands: Partial<Record<number, Side>>
  labels: Record<number, string>
}
export interface Score extends Pedals {
  notation?: Notation
  /** Number of written voices sharing a physical attack, keyed by source note ID. */
  unisons?: Record<number, number>
  meter?: [number, number]
  meters?: { quarter: number; beats: number; unit: number }[]
  barNumbers?: string[]
  barStarts?: number[]
  timeOffset?: number
  keys?: { quarter: number; fifths: number; minor: boolean }[]
  tempos?: { time: number; quarter: number; bpm: number }[]
  pedalCut?: { start: boolean; end: boolean }
  pedalEdited?: boolean
  duplicates?: number
  notes: Source[]
  bpm: number
  name: string
}
export const solveLimits = { seconds: 600, notes: 10000 }
// Ties and shared voices can have several printed notes for one attack.
export function completeFingering(score: Score) {
  const fingers = score.notation?.fingers
  return fingers && score.notes.length && score.notes.every(n => fingers[n.id]?.finger) ? fingers : undefined
}
export interface Settings {
  mode: Mode
  scale: number
  lockStaffHands?: boolean
  armInertia?: boolean
  mujoco?: boolean
  /** Five chains of three lengths in mm, measured from the local mean hands. */
  manoLengths?: number[][]
}
export const defaults: Settings = { mode: 'both', scale: 1, lockStaffHands: true }
export function requiredHand(note: Source, settings: Settings): Side | undefined {
  if (settings.mode !== 'both') return settings.mode
  if (note.handPin) return note.handPin
  if (settings.lockStaffHands === false || !note.staff) return undefined
  return note.staff === 1 ? 'right' : 'left'
}
export const sides: Side[] = ['left', 'right']
export const sign = (side: Side) => side === 'right' ? 1 : -1
export const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))
export const mix = (a: number, b: number, f: number) => a + (b - a) * f
export function smooth(t: number) {
  t = clamp(t, 0, 1)
  return t * t * (3 - 2 * t)
}
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
export function pitchName(pitch: number) {
  return ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'][pitch % 12] + (Math.floor(pitch / 12) - 1)
}
