import { keyBodiesOf } from './collisions.ts'
import { capsuleContacts, keyFor, restingCompression, surfaceAt, surfaceHeightAt, type Key } from './keyboard.ts'
import { HZ, padsOf, poseAt, type HandMotion } from './motion.ts'
import { groupAttacks } from './transfer.ts'
import type { Side, Source } from './types.ts'

export const chordClearance = { hold: 1, brush: .5, transition: .08 }

export function clearanceChords(notes: Source[]) {
  return groupAttacks(notes).flatMap(chord => {
    if (chord.length < 3) return []
    const start = Math.max(...chord.map(n => n.start)), end = Math.min(...chord.map(n => n.end))
    return end - start >= 2 * chordClearance.transition ? [{ chord, start, end }] : []
  })
}

export function measureClearance(notes: Source[], motions: HandMotion[], start: number, end: number) {
  let worst = 0, sum = 0, samples = 0, side: Side | undefined
  const intended = new Uint8Array(88)
  let frameError = 0, target = 0, owner: Side
  function measure(key: Key, bottom: number, z: number) {
    if (intended[key.pitch - 21]) return
    const gap = key.black ? -restingCompression(key, z) : target
    const error = surfaceHeightAt(key, z) + gap - bottom
    frameError = Math.max(frameError, error)
    if (error > worst) {
      worst = error
      side = owner
    }
  }
  const firstFrame = Math.max(0, Math.ceil((start - chordClearance.transition) * HZ))
  const lastFrame = Math.ceil((end + chordClearance.transition) * HZ)
  const nearby = notes.filter(n => n.start - .05 < lastFrame / HZ && n.end + .04 >= firstFrame / HZ)
  for (let frame = firstFrame; frame < lastFrame; frame++) {
    const time = frame / HZ
    target = time >= start && time < end ? chordClearance.hold : -chordClearance.brush
    samples++
    intended.fill(0)
    for (const n of nearby)
      if (keyFor(n.pitch) && time >= n.start - .05 && time <= n.end + .04) intended[n.pitch - 21] = 1
    frameError = 0
    for (const motion of motions) {
      owner = motion.side
      const pose = poseAt(motion, time)
      for (const { point: { x, y, z }, radius } of padsOf(pose)) {
        const key = surfaceAt(x, z)
        if (key) measure(key, y - radius, z)
      }
      for (const { a, b, r } of keyBodiesOf(pose))
        capsuleContacts(a, b, r, (key, _, bottom, z) => measure(key, bottom, z), Math.max(0, target))
    }
    sum += frameError ** 2
  }
  return { worst, rms: Math.sqrt(sum / Math.max(1, samples)), side }
}
