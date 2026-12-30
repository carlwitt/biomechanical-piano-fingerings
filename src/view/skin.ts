import * as T from 'three'
import { anatomy } from '../engine/myohand.ts'
import type { HandPose } from '../engine/motion.ts'
import type { Side } from '../engine/types.ts'
import data from './skins/godot.json' with { type: 'json' }

export const defaultSurface = 'Godot'
export type Surface = 'Godot' | 'Capsules' | 'Skeleton' | 'MANO'

// The Godot mesh is already in the neutral MyoHand frame. Only the rig
// drives playback. No vertex or skin weight is used to calculate contacts.
export function handSkin(side: Side) {
  const geometry = new T.BufferGeometry()
  const position = new T.BufferAttribute(new Float32Array(data.points.length), 3).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('position', position)
  // The left rig reflects the right-hand mesh, reversing winding.
  geometry.setIndex(side === 'left' ? data.faces.slice().reverse() : data.faces)
  const rotations = new Float64Array(15 * 9)
  const bones = Array.from({ length: 16 }, (_, j) => {
    const finger = Math.floor((j - 1) / 3), k = (j - 1) % 3
    const base = new T.Vector3(), axis = new T.Vector3()
    if (j) {
      base.fromArray(anatomy.points[finger][k])
      axis.fromArray(anatomy.points[finger][k + 1]).sub(base)
    }
    const length = axis.length()
    return { base, axis: axis.normalize(), length, finger, k, center: new T.Vector3(), rotation: new T.Matrix3(), stretch: 0 }
  })
  const color = new T.BufferAttribute(new Float32Array(data.points.length), 3)
  const tone = new T.Color(), blush = new T.Color('#ce8065')
  // prepare_skins.py stores hundredths of a millimeter and up to four
  // influences per vertex. Renormalize after rounding the weights.
  const rest = new Float32Array(data.points).map(x => x / 100)
  const weights = new Float32Array(data.weights)
  const vertex = new T.Vector3(), local = new T.Vector3(), world = new T.Vector3()
  for (let v = 0; v < position.count; v++) {
    vertex.fromArray(rest, v * 3)
    const i = v * 4
    const total = weights[i] + weights[i + 1] + weights[i + 2] + weights[i + 3]
    let tint = 0
    for (let j = i; j < i + 4; j++) {
      weights[j] /= total
      const bone = bones[data.joints[j]]
      tint += weights[j] * (bone.k === 2 ? .5 : .35 * Math.max(0, 1 - vertex.distanceTo(bone.base) / 20))
    }
    tone.set('#e5b094').lerp(blush, tint)
    color.setXYZ(v, tone.r, tone.g, tone.b)
  }
  geometry.setAttribute('color', color)
  const mesh = new T.Mesh(geometry, new T.MeshStandardMaterial({ vertexColors: true, roughness: .66 }))
  mesh.castShadow = mesh.receiveShadow = true
  mesh.visible = false
  function update(pose: HandPose) {
    const { wrist, scale, chains } = pose
    bones[0].center.set(wrist.x, wrist.y!, wrist.z)
    bones[0].rotation.fromArray(pose.palm!).transpose()
    for (let j = 1; j < bones.length; j++) {
      const bone = bones[j], points = chains[bone.finger].points
      bone.rotation.fromArray(rotations, (j - 1) * 9).transpose()
      bone.center.copy(points[bone.k])
      bone.stretch = bone.center.distanceTo(points[bone.k + 1]) / (scale * bone.length) - 1
    }
    for (let v = 0; v < position.count; v++) {
      vertex.fromArray(rest, v * 3)
      world.setScalar(0)
      for (let i = v * 4; i < v * 4 + 4 && weights[i]; i++) {
        const { base, axis, stretch, rotation, center } = bones[data.joints[i]]
        local.subVectors(vertex, base)
        local.addScaledVector(axis, stretch * local.dot(axis))
        local.applyMatrix3(rotation).multiplyScalar(scale).add(center)
        world.addScaledVector(local, weights[i])
      }
      position.setXYZ(v, world.x, world.y, world.z)
    }
    position.needsUpdate = true
    geometry.computeVertexNormals()
    geometry.computeBoundingSphere()
  }
  return { mesh, rotations, update }
}
