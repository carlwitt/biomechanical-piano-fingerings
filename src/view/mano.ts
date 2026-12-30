import * as T from 'three'
import { manoRoots, vertices, type ManoHand } from '../engine/mano.ts'
import { anatomy } from '../engine/myohand.ts'
import { padRadius } from '../engine/hand.ts'
import type { HandPose } from '../engine/motion.ts'
import { sign, smooth, type Side } from '../engine/types.ts'

// Retarget the mean MANO shape to the solver's joint centers. MANO's
// left template is already reflected. Map both into right palm coordinates
// before applying the rig's own handedness in its world transforms.
export function manoSkin(model: ManoHand, side: Side) {
  const { joints, template, weights, correctives, faces } = model
  const palm = new T.Matrix3().set(0, 0, -1, 0, 1, 0, sign(side), 0, 0)
  const basis = new T.Matrix4().makeRotationFromEuler(new T.Euler(.15, -.11, 0))
  palm.premultiply(new T.Matrix3().setFromMatrix4(basis))
  const rest = Array.from({ length: 16 }, (_, j) => new T.Vector3().fromArray(joints, j * 3))
  const links = manoRoots.flatMap((first, i) => {
    const points = anatomy.points[i].map(p => new T.Vector3().fromArray(p))
    return [0, 1, 2].map(k => {
      const j = first + k
      const end = k < 2 ? rest[j + 1] : new T.Vector3().fromArray(template, 3 * model.tips[i])
      const axis = new T.Vector3().subVectors(end, rest[j])
      const length = axis.length() - (k === 2 ? padRadius(i + 1, 1) : 0)
      axis.normalize()
      const target = points[k + 1].clone().sub(points[k]).normalize()
      const rotation = new T.Quaternion().setFromUnitVectors(axis.clone().applyMatrix3(palm), target)
      const bind = new T.Matrix3().setFromMatrix4(new T.Matrix4().makeRotationFromQuaternion(rotation)).multiply(palm)
      return { j, i, k, parent: k ? j - 1 : 0, bind, axis, length }
    })
  })
  const geometry = new T.BufferGeometry()
  const position = new T.BufferAttribute(new Float32Array(3 * vertices), 3).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('position', position)
  geometry.setIndex(new T.BufferAttribute(faces, 1))
  // A subtle flush over the knuckles and pads makes the bends legible.
  const color = new T.BufferAttribute(new Float32Array(3 * vertices), 3)
  const tone = new T.Color(), blush = new T.Color('#ce8065')
  for (let v = 0; v < vertices; v++) {
    let tint = 0
    const point = new T.Vector3().fromArray(template, 3 * v)
    for (const { j, k } of links) {
      const proximity = 1 - smooth((point.distanceTo(rest[j]) - 7) / 12)
      tint += weights[v * 16 + j] * (k === 2 ? .4 : .32 * proximity)
    }
    tone.set('#e5b094').lerp(blush, tint)
    color.setXYZ(v, tone.r, tone.g, tone.b)
  }
  geometry.setAttribute('color', color)
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: .66 })
  const mesh = new T.Mesh(geometry, material)
  mesh.castShadow = mesh.receiveShadow = true
  mesh.visible = false
  const rotations = new Float64Array(15 * 9)
  const bones = rest.map(() => ({
    rotation: new T.Matrix3(), center: new T.Vector3(), stretch: 0, axis: new T.Vector3(),
  }))
  const relative = new T.Matrix3(), features = new Float32Array(135)
  const vertex = new T.Vector3(), local = new T.Vector3(), world = new T.Vector3()
  function update(pose: HandPose) {
    const { wrist, scale, chains } = pose
    bones[0].center.set(wrist.x, wrist.y!, wrist.z)
    bones[0].rotation.fromArray(pose.palm!).transpose().multiply(palm)
    for (const [index, { j, i, k, bind, axis, length, parent }] of links.entries()) {
      const bone = bones[j], points = chains[i].points
      bone.rotation.fromArray(rotations, index * 9).transpose().multiply(bind)
      bone.center.copy(points[k])
      bone.axis.copy(axis)
      bone.stretch = bone.center.distanceTo(points[k + 1]) / (scale * length) - 1
      // Pose blend shapes use row-major entries of the 15 local R - I.
      relative.copy(bones[parent].rotation).transpose().multiply(bone.rotation).transpose()
      for (let n = 0; n < 9; n++)
        features[(j - 1) * 9 + n] = relative.elements[n] - Number(n % 4 === 0)
    }
    for (let v = 0; v < vertices; v++) {
      for (let c = 3 * v; c < 3 * v + 3; c++) {
        let value = template[c]
        for (let f = 0; f < 135; f++) value += correctives[135 * c + f] * features[f]
        vertex.setComponent(c % 3, value)
      }
      world.setScalar(0)
      for (let j = 0; j < 16; j++) {
        const weight = weights[v * 16 + j]
        if (!weight) continue
        const { axis, stretch, rotation, center } = bones[j]
        local.subVectors(vertex, rest[j])
        // Adjust length along the bone only, retaining the skin's width.
        if (j) local.addScaledVector(axis, stretch * local.dot(axis))
        else {
          // Fit the shorter, narrower MyoHand palm and taper the open
          // MANO wrist into the sleeve instead of leaving a cut edge.
          const cuff = smooth((sign(side) * local.x + 17) / 32)
          local.x *= .86
          local.y = (local.y - 6 * cuff) * (1 - .32 * cuff)
          local.z *= .8 - .28 * cuff
        }
        local.applyMatrix3(rotation).multiplyScalar(scale).add(center)
        world.addScaledVector(local, weight)
      }
      position.setXYZ(v, world.x, world.y, world.z)
    }
    position.needsUpdate = true
    geometry.computeVertexNormals()
    geometry.computeBoundingSphere()
  }
  return { mesh, rotations, update }
}
