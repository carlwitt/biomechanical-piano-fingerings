import * as T from 'three'
import { bodyAt, type Body } from '../engine/upper-body.ts'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { keys, LENGTH, PIVOT, SHARP_FRONT, WIDTH } from '../engine/keyboard.ts'
import type { Key } from '../engine/keyboard.ts'
import { lengths } from '../engine/hand.ts'
import { bodiesFor, palmLines, radius } from '../engine/collisions.ts'
import type { HandPose } from '../engine/motion.ts'
import type { Point, Side } from '../engine/types.ts'
import { pitchName } from '../engine/types.ts'

export const colors = { left: '#52e4cd', right: '#ffa66d' }
const white = new T.Color('#e3e3de'), ebony = new T.Color('#191a20')
const strikes = { left: new T.Color(colors.left), right: new T.Color(colors.right) }
const sphere = new T.SphereGeometry(1, 24, 16)
const up = new T.Vector3(0, 1, 0)
function material(color: string | T.Color, roughness = .5, metalness = .03) {
  return new T.MeshStandardMaterial({ color, roughness, metalness })
}
function mesh(parent: T.Object3D, geometry: T.BufferGeometry, mat: T.Material, x = 0, y = 0, z = 0) {
  const part = new T.Mesh(geometry, mat)
  part.position.set(x, y, z)
  part.receiveShadow = true
  part.castShadow = true
  parent.add(part)
  return part
}
function box(parent: T.Object3D, mat: T.Material, size: number[], center: number[], radius = 0) {
  return mesh(parent, radius ? new RoundedBoxGeometry(size[0], size[1], size[2], 2, radius) :
    new T.BoxGeometry(...size), mat, ...center)
}

// The white key tail fits between the neighboring sharps, so that
// pressing a black key actually lowers it into a slot in the key bed.
function natural(k: Key) {
  const half = k.width / 2 - .38
  const l = k.tailLeft - k.x + .38
  const r = k.tailRight - k.x - .38
  const outline = new T.Shape()
  outline.moveTo(-half, .4)
  outline.lineTo(half, .4)
  outline.lineTo(half, -SHARP_FRONT - 1.4)
  if (half - r > .1) outline.lineTo(r, -SHARP_FRONT - 1.4)
  outline.lineTo(r, LENGTH)
  outline.lineTo(l, LENGTH)
  outline.lineTo(l, -SHARP_FRONT - 1.4)
  if (l + half > .1) outline.lineTo(-half, -SHARP_FRONT - 1.4)
  outline.closePath()
  const geo = new T.ExtrudeGeometry(outline, { depth: 15, bevelThickness: .45, bevelSize: .38, bevelSegments: 3 })
  geo.rotateX(-Math.PI / 2).translate(0, -15.45, 0)
  return geo
}

export function buildInstrument(scene: T.Scene) {
  const casing = material('#20222a', .32, .25)
  const edge = material('#353944', .37, .30)
  const black = material('#0e1016', .32)
  const felt = material('#a92a40', .95)
  const full = WIDTH * 52
  box(scene, black, [full + 5, 28, 165], [0, -39, -78], 2)
  box(scene, casing, [full + 45, 13, 184], [0, -48, -74], 3)
  box(scene, casing, [full + 5, 16, 18], [0, -34, 3], 2)
  box(scene, edge, [full + 6, 1.5, 15], [0, -26.5, 4], .7)
  box(scene, black, [full + 6, 2, 1], [0, -40, 12])
  box(scene, casing, [full + 46, 75, 38], [0, -10, -172], 2.8)
  box(scene, felt, [full, 6, 4.5], [0, 4, -149])
  box(scene, edge, [full + 43, 1, 2], [0, 21, -152.6], .4)
  box(scene, black, [full + 45, 2, 10], [0, 25, -172], 1)
  for (const dir of [-1, 1])
    box(scene, casing, [23, 55, 169], [(full / 2 + 12) * dir, -19, -73], 2)
  const sharp = new RoundedBoxGeometry(12.5, 27, LENGTH + SHARP_FRONT, 3, 1.25)
  sharp.translate(0, 12 - 13.5, (SHARP_FRONT - LENGTH) / 2)
  const parts = keys.map(k => {
    const group = new T.Group()
    group.position.set(k.x, 0, PIVOT)
    scene.add(group)
    const mat = material(k.black ? ebony : white, k.black ? .28 : .38, .02)
    const key = mesh(group, k.black ? sharp : natural(k), mat, 0, 0, -PIVOT)
    if (k.pitch % 12 === 0) {
      const canvas = document.createElement('canvas')
      canvas.width = 128
      canvas.height = 64
      const text = canvas.getContext('2d')!
      text.fillStyle = '#666b75'
      text.textAlign = 'center'
      text.textBaseline = 'middle'
      text.font = 'bold 46px sans-serif'
      text.fillText(pitchName(k.pitch), 64, 34)
      const print = new T.MeshBasicMaterial({ map: new T.CanvasTexture(canvas), transparent: true, depthWrite: false })
      const label = mesh(group, new T.PlaneGeometry(15, 8), print, 0, .04, -PIVOT - 9)
      label.rotation.x = -Math.PI / 2
      label.castShadow = false
    }
    return { group, mat, key: k }
  })
  return (depths: Int8Array, offset: number) => {
    for (let i = 0; i < parts.length; i++) {
      const { group, mat, key } = parts[i]
      const value = depths[offset + i] / 127
      group.rotation.x = Math.atan2(Math.abs(value) * key.dip, key.front - PIVOT)
      const glow = strikes[value < 0 ? 'left' : 'right']
      const strength = Math.min(1, Math.abs(value) * 1.5)
      mat.color.copy(key.black ? ebony : white).lerp(glow, strength)
      mat.emissive.copy(glow).multiplyScalar(strength * (key.black ? .35 : .13))
    }
  }
}

// Every visible surface in the solid hand view uses the dimensions
// and endpoints of the capsules tested by the contact solver.
function capsule(length: number, radius: number) {
  return new T.CapsuleGeometry(radius, length, 8, 24).translate(0, length / 2, 0)
}

function align(part: T.Mesh, a: Point, b: Point, scale: number) {
  const dir = new T.Vector3(b.x - a.x, b.y - a.y, b.z - a.z)
  part.position.set(a.x, a.y, a.z)
  part.quaternion.setFromUnitVectors(up, dir.normalize())
  part.scale.setScalar(scale)
}
function ball(part: T.Mesh, p: Point, radius: number) {
  part.position.set(p.x, p.y, p.z)
  part.scale.setScalar(radius)
}

export function buildHand(scene: T.Scene, side: Side) {
  const root = new T.Group()
  const shell = new T.Group(), bones = new T.Group()
  scene.add(root)
  root.add(shell, bones)
  const left = side === 'left'
  const main = material(left ? '#53cdbc' : '#ff9f66', .48, .11)
  const joint = material(left ? '#226563' : '#934728', .39, .24)
  const band = material('#333943', .36, .45)
  const trim = material(colors[side], .3, .25)
  const bone = material(left ? '#b1faed' : '#ffe3bd', .4)
  const palm = palmLines.map(([x, y, z, u, v, w, r]) =>
    mesh(shell, capsule(Math.hypot(u-x, v-y, w-z), r), z > 0 ? band : main))
  const digits = Array.from({ length: 5 }, (_, i) => {
    const parts = lengths(i + 1, 1).map((len, j) => ({
      shell: mesh(shell, capsule(len, radius(i, j, 1)), main),
      bone: mesh(bones, capsule(len, 2.8), bone),
    }))
    return { parts,
      joints: Array.from({ length: 4 }, () => mesh(bones, sphere, trim)),
      metacarpal: mesh(bones, new T.CylinderGeometry(3.2, 4.3, 1, 12).translate(0, .5, 0), bone) }
  })
  const carpal = mesh(bones, sphere, joint)
  return function update(pose: HandPose | undefined, skeleton: boolean) {
    root.visible = !!pose
    if (!pose) return
    const { wrist, scale, chains } = pose
    shell.visible = !skeleton
    bones.visible = skeleton
    if (!skeleton) {
      const bodies = bodiesFor(pose)
      for (let j = 0; j < palm.length; j++) {
        const { a, b } = bodies[15 + j]
        align(palm[j], a, b, scale)
      }
    }
    const center = { x: wrist.x, y: wrist.y ?? 0, z: wrist.z }
    ball(carpal, center, 13 * scale)
    carpal.scale.x *= 1.65
    for (const [i, chain] of chains.entries()) {
      const { parts, joints, metacarpal } = digits[i]
      const p = chain.points
      for (let j = 0; j < 3; j++) {
        const part = parts[j]
        align(skeleton ? part.bone : part.shell, p[j], p[j + 1], scale)
      }
      if (skeleton) {
        joints.forEach((s, j) => ball(s, p[j], (j === 3 ? 4 : 5.3) * scale))
        const base = { ...center, x: center.x + (p[0].x - center.x) * .48 }
        align(metacarpal, base, p[0], scale)
        metacarpal.scale.y = metacarpal.position.distanceTo(joints[0].position)
      }
    }
  }
}

// Arm shells are visual landmarks. The hand capsules alone drive the keys.
export function buildBody(scene: T.Scene) {
  const torso = new T.Group()
  scene.add(torso)
  const slate = material('#43546c', 0.59, 0.12)
  const graphite = material('#30394b', 0.47, 0.24)
  const steel = material('#a6bace', 0.43, 0.23)
  const shell = new T.Group()
  torso.add(shell)
  const trunk = new T.LatheGeometry(
    [
      [0, 0],
      [92, 0],
      [114, 20],
      [116, 121],
      [129, 210],
      [155, 320],
      [155, 368],
      [135, 403],
      [89, 428],
      [46, 439],
      [0, 439],
    ].map(([x, y]) => new T.Vector2(x, y)),
    48,
  )
  const chest = mesh(shell, trunk, slate, 0, 0, -13)
  chest.scale.z = 0.66
  mesh(shell, new T.CylinderGeometry(43, 53, 78, 32), graphite, 0, 450, -11)
  const head = mesh(shell, sphere, slate, 0, 545, -54)
  head.scale.set(79, 106, 94)
  head.rotation.x = -0.35

  function link(mat: T.Material, start: number, end: number) {
    const part = mesh(scene, new T.CylinderGeometry(end, start, 1, 24).translate(0, 0.5, 0), mat)
    return (a: T.Vector3, b: T.Vector3, radiusScale: number) => {
      part.visible = radiusScale > 0
      if (!part.visible) return
      align(part, a, b, radiusScale)
      part.scale.y = a.distanceTo(b)
    }
  }
  const spine = Array.from({ length: 5 }, () => link(steel, 10, 10))
  const limbs = (['left', 'right'] as const).map((side) => {
    const tint = material(colors[side], 0.43, 0.17)
    const shoulder = mesh(scene, sphere, graphite),
      elbow = mesh(scene, sphere, tint)
    const clavicle = link(steel, 10, 10),
      upper = link(slate, 44, 33),
      lower = link(graphite, 32, 18)
    const cuff = link(tint, 20, 19)
    return (pose: ReturnType<typeof bodyAt>, skeleton: boolean, full: boolean) => {
      const arm = pose.arms[side]
      shoulder.visible = elbow.visible = !!arm
      const origin = pose.base.joints[0].pivot
      const a = arm?.shoulder ?? origin,
        b = arm?.elbow ?? origin,
        c = arm?.wrist ?? origin
      const center = new T.Vector3(0, 395, 0).applyQuaternion(pose.base.rotation).add(pose.base.offset)
      clavicle(center, a, arm && full ? (skeleton ? 0.75 : 3.1) : 0)
      upper(a, b, arm ? (skeleton ? 0.18 : 1) : 0)
      lower(b, c, arm ? (skeleton ? 0.26 : 1) : 0)
      cuff(c.clone().lerp(b, 0.085), c.clone().lerp(b, 0.038), arm && !skeleton ? 1 : 0)
      ball(shoulder, a, skeleton ? 15 : 49)
      ball(elbow, b, skeleton ? 11 : 34)
    }
  })
  return (body: Body, t: number, skeleton: boolean, full: boolean) => {
    const pose = bodyAt(body, t)
    const { base } = pose
    torso.visible = full
    shell.visible = !skeleton
    torso.position.copy(base.offset)
    torso.quaternion.copy(base.rotation)
    const neck = new T.Vector3(0, 460, 0).applyQuaternion(base.rotation).add(base.offset)
    spine.forEach((draw, i) =>
      draw(base.joints[3 * i].pivot, base.joints[3 * i + 3]?.pivot ?? neck, full && skeleton ? 1 : 0),
    )
    limbs.forEach((update) => update(pose, skeleton, full))
  }
}
