import { padRadius } from './hand.ts'

// MANO orders its three-joint chains index, middle, little, ring, thumb.
export const manoRoots = [13, 1, 4, 10, 7]
export const vertices = 778
export interface ManoHand {
  joints: Float32Array
  template: Float32Array
  weights: Float32Array
  correctives: Float32Array
  faces: Uint16Array
  tips: number[]
}

export function readMano(buffer: ArrayBuffer) {
  const floats = 16 * 3 + vertices * (3 + 16 + 3 * 135)
  const indices = 1538 * 3
  const invalid = () => { throw Error('Expected hands.mano from scripts/prepare_mano.py.') }
  if (buffer.byteLength !== 8 + 2 * (floats * 4 + indices * 2) ||
      new TextDecoder().decode(new Uint8Array(buffer, 0, 8)) !== 'MANO1.2\0') invalid()
  let offset = 8
  function array(n: number) {
    const data = new Float32Array(buffer, offset, n)
    offset += n * 4
    if (!data.every(Number.isFinite)) invalid()
    return data
  }
  function hand(): ManoHand {
    const joints = array(48), template = array(vertices * 3), weights = array(vertices * 16)
    const correctives = array(vertices * 3 * 135)
    const faces = new Uint16Array(buffer, offset, indices)
    offset += indices * 2
    if (faces.some(i => i >= vertices)) invalid()
    for (let i = 0; i < vertices; i++) {
      let sum = 0
      for (let j = 0; j < 16; j++) sum += weights[16 * i + j]
      if (Math.abs(sum - 1) > .001) invalid()
    }
    const tips = manoRoots.map(first => {
      const j = first + 2
      let tip = -1, reach = 0
      for (let v = 0; v < vertices; v++) {
        if (weights[v * 16 + j] <= .5) continue
        const d = distance(joints, j, template, v)
        if (d > reach) { tip = v; reach = d }
      }
      if (tip < 0) invalid()
      return tip
    })
    return { joints, template, weights, correctives, faces, tips }
  }
  const left = hand(), right = hand()
  // The two mean shapes are mirrors. The simulator uses a common profile.
  const a = fingerLengths(left), b = fingerLengths(right)
  const lengths = a.map((links, i) => links.map((x, j) => {
    const y = b[i][j]
    if (x < 8 || x > 60 || Math.abs(x - y) > .1) invalid()
    return (x + y) / 2
  }))
  return { left, right, lengths }
}
export type Mano = ReturnType<typeof readMano>

// The final simulator landmark is the pad center, whereas MANO ends at
// the last joint. Measure the skin extremity of that joint's own vertices.
function fingerLengths({ joints, template, tips }: ManoHand) {
  return manoRoots.map((root, i) => [
    distance(joints, root, joints, root + 1),
    distance(joints, root + 1, joints, root + 2),
    distance(joints, root + 2, template, tips[i]) - padRadius(i + 1, 1),
  ])
}

function distance(a: Float32Array, i: number, b: Float32Array, j: number) {
  return Math.hypot(...[0, 1, 2].map(k => a[3 * i + k] - b[3 * j + k]))
}
