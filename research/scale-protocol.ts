import { scoreFromNotes } from '../src/engine/midi.ts'
import type { Side } from '../src/engine/types.ts'

export type Pattern = 'ascending' | 'descending' | 'turnaround'
export type ScaleCase = {
  key: string
  tonic: number
  side: Side
  direction: Pattern
  bpm: number
  octaves: 1 | 2
}

export function scaleScore({ key, tonic, side, direction, bpm, octaves }: ScaleCase) {
  const intervals = [0, 2, 4, 5, 7, 9, 11]
  const root = (side === 'right' ? 60 : 48) + tonic
  const up = Array.from({ length: octaves * 7 + 1 }, (_, i) => root + intervals[i % 7] + 12 * Math.floor(i / 7))
  const pitches =
    direction === 'ascending'
      ? up
      : direction === 'descending'
        ? up.toReversed()
        : [...up, ...up.toReversed().slice(1)]
  const interval = 30 / bpm
  return scoreFromNotes(
    key + ' major ' + side + ' ' + direction,
    bpm,
    pitches.map((pitch, i) => ({
      pitch,
      start: interval * (i + 1),
      end: interval * (i + 1) + interval * 0.8,
      velocity: 70,
    })),
  )
}

export function extendedCases(keys: { key: string; tonic: number }[]) {
  const cases: ScaleCase[] = []
  for (const { key, tonic } of keys)
    for (const side of ['left', 'right'] as const)
      for (const bpm of [80, 120, 160])
        for (const direction of ['ascending', 'descending', 'turnaround'] as const)
          cases.push({ key, tonic, side, direction, bpm, octaves: 2 })
  return cases
}
