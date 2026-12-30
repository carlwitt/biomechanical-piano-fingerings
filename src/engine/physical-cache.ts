import { DOF } from './hand.ts'
import type { KeyRequests } from './keyboard.ts'
import type { HandMotion } from './motion.ts'

// Never retain a view into a transferred replay. Match both hands exactly,
// including their dimensions, before reusing a geometric calculation.
class PoseRows {
  private rows: Float64Array
  private count: number
  constructor(frames: number, hands: number) {
    this.count = hands
    this.rows = new Float64Array(frames * hands * DOF)
  }
  matchAndStore(i: number, poses: { q?: Float64Array }[]) {
    let k = i * this.count * DOF
    let same = true
    for (const pose of poses) {
      const q = pose.q!
      for (let j = 0; j < DOF; j++, k++) {
        if (!Object.is(this.rows[k], q[j])) same = false
        this.rows[k] = q[j]
      }
    }
    return same
  }
}

export class PhysicalCache {
  readonly model: string
  readonly refinement: PoseRows
  readonly playback: PoseRows
  readonly clear: Uint8Array
  readonly targets: Uint32Array
  readonly requests: (KeyRequests | undefined)[] = []
  reusedChecks = 0
  reusedContacts = 0

  constructor(model: string, frames: number, hands: number) {
    this.model = model
    this.refinement = new PoseRows(frames, hands)
    this.playback = new PoseRows(frames, hands)
    this.clear = new Uint8Array(frames)
    this.targets = new Uint32Array(3 * frames)
  }

  // The clearance pass normally grants extra travel to the intended
  // keys. All 88 flags must agree, even if the pose hasn't moved.
  check(i: number, paths: { q: Float64Array }[], depths: Float32Array) {
    let same = this.refinement.matchAndStore(i, paths) && !!this.clear[i]
    for (let block = 0; block < 3; block++) {
      let bits = 0
      for (let k = block * 32; k < Math.min(88, block * 32 + 32); k++)
        if (depths[k] === 1) bits |= 1 << (k % 32)
      const j = i * 3 + block
      if (this.targets[j] !== (bits >>> 0)) same = false
      this.targets[j] = bits
    }
    if (same) this.reusedChecks++
    return same
  }
}

export function physicalCache(entries: Map<number, PhysicalCache> | undefined, strength: number,
  motions: HandMotion[], frames: number) {
  if (!entries || !motions.length) return
  const model = JSON.stringify([frames, ...motions.map(m => [m.side, m.scale, m.manoLengths])])
  let cache = entries.get(strength)
  if (cache?.model !== model) {
    // Limit each pass to roughly 32 MiB of pose rows, even on a ten-minute score.
    const count = Math.min(frames, Math.floor(32 * 1024 ** 2 / (motions.length * DOF * 16)))
    cache = new PhysicalCache(model, count, motions.length)
    entries.set(strength, cache)
  }
  return cache
}
