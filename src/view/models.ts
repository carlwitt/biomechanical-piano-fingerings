import * as T from 'three'
import { bodyAt, type Body } from '../engine/upper-body.ts'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { keys, LENGTH, PIVOT, SHARP_FRONT, sharpProfile, SHARP_LEAN, SHARP_WIDTH, WIDTH } from '../engine/keyboard.ts'
import type { Key } from '../engine/keyboard.ts'
import { lengths } from '../engine/hand.ts'
import { armRadius, bodiesFor, palmLines, radius, nailRatio, shaftRatio } from '../engine/collisions.ts'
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

// The top plate of a white key: 1.5 mm thick, overhanging the key front by 1 mm,
// with a 1 mm radius on its left and right top edges and front corners and a
// 0.4 mm radius on the front top edge. It sits 0.02 mm proud of the body and
// 0.02 mm narrower, to avoid coplanar faces. The bottom and back are hidden.
function lip(wallHalf: number) {
  const overhang = 1, thickness = 1.5, round = 1, nose = .4, top = .02
  const bottom = top - thickness, front = overhang - .02, back = -3.8
  const arcSteps = 12, cornerSteps = 6
  const rings = [{ z: back, inset: 0, drop: 0 }]
  for (let i = 0; i <= arcSteps; i++) {
    const a = Math.PI / 2 * i / arcSteps
    const dz = round * (1 - Math.sin(a))
    rings.push({ z: front - dz, inset: round * (1 - Math.cos(a)),
      drop: dz < nose ? nose - Math.sqrt(nose * nose - (nose - dz) ** 2) : 0 })
  }
  const outline = (inset: number, drop: number) => {
    const w = wallHalf - inset, h = top - drop
    const points = [[-w, bottom]]
    for (const [sign, from] of [[-1, Math.PI], [1, Math.PI / 2]])
      for (let k = 0; k <= cornerSteps; k++) {
        const a = from - Math.PI / 2 * k / cornerSteps
        points.push([sign * (w - round) + round * Math.cos(a), h - round + round * Math.sin(a)])
      }
    points.push([w, bottom])
    return points
  }
  const n = outline(0, 0).length
  const position: number[] = [], index: number[] = []
  for (const { z, inset, drop } of rings)
    for (const [x, y] of outline(inset, drop)) position.push(x, y, z)
  for (let m = 0; m < rings.length - 1; m++)
    for (let j = 0; j < n - 1; j++) {
      const a = m * n + j, b = a + 1, d = a + n, c = d + 1
      index.push(a, d, b, b, d, c)
    }
  const skin = new T.BufferGeometry()
  skin.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  skin.setIndex(index)
  skin.computeVertexNormals()
  const last = rings[rings.length - 1]
  const cap = new T.BufferGeometry()
  cap.setAttribute('position', new T.Float32BufferAttribute(
    outline(last.inset, last.drop).flatMap(([x, y]) => [x, y, last.z]), 3))
  cap.setAttribute('normal', new T.Float32BufferAttribute(Array.from({ length: n }, () => [0, 0, 1]).flat(), 3))
  cap.setIndex(Array.from({ length: n - 2 }, (_, j) => [0, j + 2, j + 1]).flat())
  return mergeGeometries([skin.toNonIndexed(), cap.toNonIndexed()])
}

// The white key tail fits between the neighboring sharps, so that
// pressing a black key actually lowers it into a slot in the key bed.
// The extrusion bevel gives the top edges a 1 mm radius and grows the outline
// by 1 mm, which the outline compensates for. The contact model ignores the
// bevel and the lip.
function natural(k: Key) {
  const round = 1, thickness = 15.9
  const half = k.width / 2 - round
  const l = k.tailLeft - k.x + round
  const r = k.tailRight - k.x - round
  const front = .02 + round, shoulder = -SHARP_FRONT - 1.02 - round, back = LENGTH + .38 - round
  const outline = new T.Shape()
  outline.moveTo(-half, front)
  outline.lineTo(half, front)
  outline.lineTo(half, shoulder)
  if (half - r > .1) outline.lineTo(r, shoulder)
  outline.lineTo(r, back)
  outline.lineTo(l, back)
  outline.lineTo(l, shoulder)
  if (l + half > .1) outline.lineTo(-half, shoulder)
  outline.closePath()
  const depth = thickness - 2 * round
  const body = new T.ExtrudeGeometry(outline, { depth, bevelThickness: round, bevelSize: round, bevelSegments: 8 })
  body.rotateX(-Math.PI / 2).translate(0, -depth - round, 0)
  body.deleteAttribute('uv')
  return mergeGeometries([toCreasedNormals(body, Math.PI / 4), lip(k.width / 2 - .02)])
}

// A black key has rounded top edges, flanks leaning in by 4 degrees (a 9.8 mm
// wide top on 11.5 mm at the white key surface) and a beveled front.
function sharpKey(top: number) {
  const half = SHARP_WIDTH / 2, round = 1.25, bottom = top - 27, lean = SHARP_LEAN
  const cornerSteps = 4
  // Cross section as x, y and outward normal. The flanks are SHARP_WIDTH apart at
  // y=0. Each rounded top edge is an arc tangent to its flank and to the top.
  const side = (y: number) => half - y * Math.tan(lean)
  const outline = (h: number) => {
    const inset = (Math.sin(lean) * (h - round) + round) / Math.cos(lean)
    const points = [[-side(bottom), bottom, -Math.cos(lean), Math.sin(lean)]]
    for (const [sign, from, to] of [[-1, Math.PI - lean, Math.PI / 2], [1, Math.PI / 2, lean]])
      for (let k = 0; k <= cornerSteps; k++) {
        const w = from + (to - from) * k / cornerSteps
        points.push([sign * (half - inset) + round * Math.cos(w), h - round + round * Math.sin(w), Math.cos(w), Math.sin(w)])
      }
    points.push([side(bottom), bottom, Math.cos(lean), Math.sin(lean)])
    return points
  }
  const position: number[] = [], normal: number[] = [], index: number[] = []
  const n = outline(0).length
  for (const { z, h, ny, nz } of sharpProfile)
    for (const [x, y, cx, cy] of outline(h)) {
      position.push(x, y, z)
      normal.push(cx, cy * ny, cy * nz)
    }
  for (let m = 0; m < sharpProfile.length - 1; m++)
    for (let j = 0; j < n - 1; j++) {
      const a = m * n + j, b = a + 1, d = a + n, c = d + 1
      index.push(a, d, b, b, d, c)
    }
  const cap = position.length / 3
  for (const [x, y] of outline(0)) {
    position.push(x, y, SHARP_FRONT)
    normal.push(0, 0, 1)
  }
  for (let j = 1; j < n - 1; j++) index.push(cap, cap + j + 1, cap + j)
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normal, 3))
  geometry.setIndex(index)
  return geometry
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
  const sharp = sharpKey(keys.find(k => k.black)!.top)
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
      len, shell: mesh(shell, capsule(len, radius(i, j, 1) * (j === 2 ? shaftRatio : 1)), main),
      bone: mesh(bones, capsule(len, 2.8), bone),
    }))
    return { parts, pad: mesh(shell, sphere, main), nail: mesh(shell, sphere, trim),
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
        const link = skeleton ? part.bone : part.shell
        align(link, p[j], p[j + 1], scale)
        // Keep spherical end caps at the contact radius when switching
        // between the source dimensions and a MANO length profile.
        const len = link.position.distanceTo(p[j + 1]) / scale
        if (Math.abs(part.len - len) > 1e-5) {
          part.len = len
          for (const object of [part.bone, part.shell]) {
            const old = object.geometry as T.CapsuleGeometry
            object.geometry = capsule(len, old.parameters.radius)
            old.dispose()
          }
        }
      }
      if (!skeleton) {
        const r = radius(i, 2, scale)
        ball(digits[i].pad, p[3], r)
        const nail = pose.native?.[15 + i]
        digits[i].nail.visible = !!nail
        if (nail) ball(digits[i].nail, nail.a, r * nailRatio)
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
      lower = link(graphite, armRadius.forearm, armRadius.wrist)
    const cuff = link(tint, armRadius.cuff, 19)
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
      ball(elbow, b, skeleton ? 11 : armRadius.elbow)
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
