import { lengths, limits, neutral, neutralYaw, Rig, yawLimit } from './hand.ts'
import { collisions, palmPoint, PALM, PARTS, WRIST, type Forearms } from './collisions.ts'
import type { HandPose } from './motion.ts'
import { directionalSquared, TransferLoad } from './transfer.ts'
import { clamp, distance } from './types.ts'
import type { Point } from './types.ts'

export const metrics = ['stretch', 'acceleration', 'transfer', 'angle', 'rotation', 'collision'] as const
export type Metric = typeof metrics[number]
export const STRIDE = PARTS * 2
export type Overlap = { first: number; last: number; peak: number; a: number; b: number; mm: number }

// Fixed-rate simulation samples. Percent scores, tenths of degrees and
// hundredths of a millimetre use compact integer storage for long files.
export interface Measures {
  stretch: Uint8Array
  acceleration: Float32Array
  transfer: Uint8Array
  angle: Int16Array
  rotation: Uint8Array
  collision: Uint16Array
  // Forearm-to-forearm contact has no hand part to index. One depth per frame.
  armCollision: Uint16Array
  // Deepest contact for each part. -1 is clear, -2/-3 are forearms, -21 to -108 are keys.
  partner: Int8Array
  overlaps: Overlap[]
  travel: number
}
export function valueAt(data: Measures, key: Metric, frame: number, part: number) {
  const value = data[key][frame * STRIDE + part]
  return key === 'angle' ? value / 10 : key === 'collision' ? value / 100 : value
}
export function largestPart(values: ArrayLike<number>, start: number, end: number) {
  let index = start
  for (let i = start + 1; i < end; i++)
    if (Math.abs(values[i]) > Math.abs(values[index])) index = i
  return index
}

// A bend is reported in the joint's own sagittal plane. Only the base
// of each digit has a lateral degree of freedom in this model.
export function rotationScore(finger: number, yaw: number) {
  const neutral = neutralYaw(finger)
  const limit = yawLimit(finger, yaw - neutral)
  return 100 * clamp((yaw - neutral) / (limit - neutral), 0, 1) ** 2
}
function spans(points: Point[]) {
  return [distance(points[0], points[3]), distance(points[0], points[2]), distance(points[1], points[3])]
}
function reference(scale: number, manoLengths?: number[][]) {
  const wrist = { x: 0, z: 0 }
  const rig = new Rig('right', scale, manoLengths).evaluate(neutral(wrist, 'right', scale))
  return rig.points.map((points,i) => {
    const [a, b, c] = manoLengths ? manoLengths[i].map(n => n * scale) : lengths(i + 1, scale)
    return { points, relaxed: spans(points), straight: [a + b + c, a + b, b + c] }
  })
}

export function palmCenter(pose: HandPose) {
  const center = { x: 0, y: 0, z: 0 }
  palmPoint(center, pose, [10,4,-35], 0)
  return center
}

export class StressRecorder {
  data: Measures
  private ref: ReturnType<typeof reference>
  private rate: number
  private history = Array.from({ length: 3 }, () => new Float64Array(STRIDE * 3))
  private axes: (Point | undefined)[] = []
  private load: TransferLoad
  private frames: number
  constructor(frames: number, hz: number, scale: number, manoLengths?: number[][]) {
    this.frames = frames
    this.rate = hz
    this.load = new TransferLoad(hz, STRIDE)
    const size = frames * STRIDE
    this.data = { stretch: new Uint8Array(size), acceleration: new Float32Array(size), transfer: new Uint8Array(size),
      angle: new Int16Array(size), rotation: new Uint8Array(size),
      collision: new Uint16Array(size), armCollision: new Uint16Array(frames), partner: new Int8Array(size).fill(-1),
      overlaps: [], travel: 0 }
    this.ref = reference(scale, manoLengths)
  }

  // Include one actual pose before and after the replay for centered
  // second differences even at the boundary. All positions are in mm.
  sample(frame: number, poses: HandPose[], depths: Float32Array, arms?: Forearms) {
    const base = frame * STRIDE
    const now = this.history[(frame + 3) % 3]
    const prev = this.history[(frame + 2) % 3]
    const before = this.history[(frame + 1) % 3]
    const { angle, rotation, stretch, acceleration, transfer, collision, partner, overlaps } = this.data
    const measurement = frame >= 0 && frame < this.frames
    for (const pose of poses) {
      const { side, chains, wrist, q } = pose
      const offset = side === 'left' ? 0 : PARTS
      const palm = palmCenter(pose)
      now.set([palm.x, palm.y, palm.z, wrist.x, wrist.y ?? 0, wrist.z], 3 * (offset + PALM))
      if (q && measurement) {
        angle[base + offset + WRIST] = Math.round(q[5]*1800/Math.PI)
        rotation[base + offset + WRIST] = Math.round(100*(q[4]/limits[1][q[4]<0?0:1])**2)
      }
      for (let i = 0; i < 5; i++) {
        const chain = chains[i], part = offset + 3 * i
        for (let j = 0; j < 3; j++) {
          const point = chain.points[j + 1], pos = (part + j) * 3
          now[pos] = point.x
          now[pos + 1] = point.y
          now[pos + 2] = point.z
        }
        if (!measurement) continue
        const index = base + part
        angle[index] = Math.round(chain.flex * 10)
        angle[index + 1] = Math.round(chain.bend * 10)
        angle[index + 2] = Math.round(chain.distal * 10)
        rotation[index] = Math.round(rotationScore(i + 1, chain.yaw))
        const reach = spans(chain.points)
        const { relaxed, straight } = this.ref[i]
        for (let j = 0; j < 3; j++) {
          const extension = (reach[j] - relaxed[j]) / (straight[j] - relaxed[j])
          stretch[index + j] = Math.round(100 * clamp(extension, 0, 1) ** 2)
        }
        if (!i) continue
        // Adjacent fingers share web stretch. The palm reports the
        // largest spread at the ends of the first links.
        for (let j = 0; j < 3; j++) {
          const a = chain.points[j+1], b = chains[i-1].points[j+1], m = pose.palm
          // Measure spread in the moving palm frame. Turning the wrist
          // by itself should not stretch the web between two fingers.
          const gap = Math.abs(m ? m[0]*(a.x-b.x) + m[3]*(a.y-b.y) + m[6]*(a.z-b.z) : a.x-b.x)
          const normal = Math.abs(this.ref[i].points[j + 1].x - this.ref[i - 1].points[j + 1].x)
          const spread = Math.round(100 * clamp(gap / Math.max(normal, 1) - 1, 0, 1) ** 2)
          for (const id of [index + j, index + j - 3]) stretch[id] = Math.max(stretch[id], spread)
          if (j === 0) stretch[base + offset + PALM] = Math.max(stretch[base + offset + PALM], spread)
        }
      }
      if (frame > 0) {
        const w = 3 * (offset + WRIST)
        if (measurement) this.data.travel += Math.hypot(wrist.x - prev[w], (wrist.y ?? 0) - prev[w+1], wrist.z - prev[w + 2])
        const toSI = this.rate ** 2 / 1000
        for (let part = offset; part < offset + PARTS; part++) {
          const i = part * 3
          const x = (now[i] - 2 * prev[i] + before[i]) * toSI
          const y = (now[i + 1] - 2 * prev[i + 1] + before[i + 1]) * toSI
          const z = (now[i + 2] - 2 * prev[i + 2] + before[i + 2]) * toSI
          acceleration[base - STRIDE + part] = Math.sqrt(x*x + y*y + z*z)
          transfer[base - STRIDE + part] = this.load.sample(frame - 1, part, directionalSquared(x,y,z,this.axes[part]))
        }
      }
      // Use the bending axis at the center sample of the second difference.
      // Digit blocks are flexion, spread, then the two distal flexions.
      for (let j = 0; j < PARTS; j++) {
        const k = j >= PALM ? 5 : 6 + 4 * Math.floor(j/3) + (j%3 === 0 ? 0 : j%3 + 1)
        const axis = pose.axes?.[k]
        if (axis) {
          const basis = this.axes[offset+j] ??= { x: 0, y: 0, z: 0 }
          basis.x = axis.x
          basis.y = axis.y
          basis.z = axis.z
        } else this.axes[offset+j] = undefined
      }
    }
    if (!measurement) return
    let maximum = 0, first = -1, second = -1
    collisions(poses, depths, (a, b, mm) => {
      const value = Math.round(mm * 100)
      if (a < 0) this.data.armCollision[frame] = value
      else if (value > collision[base + a]) {
        collision[base + a] = value
        partner[base + a] = b
      }
      if (b >= 0 && value > collision[base + b]) {
        collision[base + b] = value
        partner[base + b] = a
      }
      if (mm > maximum) {
        maximum = mm
        first = a
        second = b
      }
    }, arms)
    if (!maximum) return
    const event = overlaps.at(-1)
    const peak = { peak: frame, a: first, b: second, mm: maximum }
    if (!event || event.last < frame - 1) overlaps.push({ first: frame, last: frame, ...peak })
    else {
      event.last = frame
      if (maximum > event.mm) Object.assign(event, peak)
    }
  }
}
