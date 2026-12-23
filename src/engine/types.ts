export type Side = 'left' | 'right'
export type Mode = 'both' | Side
export type Point = { x: number; y: number; z: number }
export type Wrist = { x: number; z: number }
export type Note = { pitch: number; start: number; end: number; velocity: number }
export type Source = Note & { id: number }
export type Fingering = Source & { side: Side; finger: number; target: Point }
export type Strike = Note & { side: Side; finger: number }
export type PedalSpan = { start: number; end: number }
export interface Score {
  pedal?: PedalSpan[]
  duplicates?: number
  notes: Source[]
  bpm: number
  name: string
}
export interface Settings {
  mode: Mode
  scale: number
  travelWeight: number
}
export const defaults: Settings = { mode: 'both', scale: 1, travelWeight: 1 }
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
