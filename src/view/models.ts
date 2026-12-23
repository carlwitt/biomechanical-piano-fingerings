import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { keys, LENGTH, PIVOT, SHARP_FRONT, WIDTH } from '../engine/keyboard.ts'
import type { Key } from '../engine/keyboard.ts'
import { lengths, padRadius } from '../engine/hand.ts'
import type { HandPose } from '../engine/motion.ts'
import type { Point, Side } from '../engine/types.ts'
import { sign, pitchName } from '../engine/types.ts'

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

// Rounded cross-sections lofted from the knuckle arch to the wrist. The
// finger axes are animated separately with the actual solved joint positions.
type Ring = [z: number, x: number, y: number, width: number, height: number]
function loft(rings: Ring[], exponent = .74) {
  const vertices: number[] = [], indices: number[] = []
  const count = 48
  const pow = (n: number) => Math.sign(n) * Math.pow(Math.abs(n), exponent)
  for (const [j, [z, x, y, w, h]] of rings.entries()) {
    for (let i = 0; i < count; i++) {
      const theta = 2 * Math.PI * i / count
      vertices.push(x + w * pow(Math.cos(theta)), y + h * pow(Math.sin(theta)), z)
      if (!j) continue
      const a = i + count * (j - 1), b = (i + 1) % count + count * (j - 1)
      indices.push(a, b, a + count, a + count, b, b + count)
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

function segment(len: number, r1: number, r2: number, tip: boolean) {
  const path = [
    new T.Vector2(.01, 1), new T.Vector2(r1 * .69, 1.4),
    new T.Vector2(r1 * .94, 2.3), new T.Vector2(r1, 3.8),
    new T.Vector2(.48 * (r1 + r2), len * .51),
    new T.Vector2(r2, len - 3.6), new T.Vector2(r2 * .96, len - 2.5),
  ]
  if (tip) {
    for (let i = 0; i <= 8; ++i) {
      const a = i * Math.PI / 16
      path.push(new T.Vector2(r2 * Math.cos(a), len + r2 * Math.sin(a)))
    }
  } else path.push(new T.Vector2(r2 * .83, len - 1.4), new T.Vector2(.01, len - .9))
  return new T.LatheGeometry(path, 32)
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
  const shell = new T.Group(), bones = new T.Group(), palm = new T.Group()
  scene.add(root)
  root.add(shell, bones)
  shell.add(palm)
  const left = side === 'left'
  const main = material(left ? '#53cdbc' : '#ff9f66', .48, .11)
  const joint = material(left ? '#226563' : '#934728', .39, .24)
  const band = material('#333943', .36, .45)
  const trim = material(colors[side], .3, .25)
  const bone = material(left ? '#b1faed' : '#ffe3bd', .4)
  mesh(palm, loft([
    [-6, -7, 48, .1, .1], [-4, -7, 48, 14, 6], [0, -4, 48, 26, 8],
    [6, 0, 47, 33, 10.1], [13, 1, 46, 37.5, 12], [21, 0, 45, 39, 14],
    [36, -.7, 44, 37, 17], [49, -1.5, 43, 35, 18],
    [64, -1, 43, 32, 17], [75, 0, 43, 29, 16.8], [81, 0, 43, 27, 16],
    [85, 0, 43, 22, 14], [87, 0, 43, .1, .1],
  ]), main)
  // The dorsal knuckle ridges converge toward the carpus.
  for (const [i, x] of [-28, -8, 12, 30].entries()) {
    const z = [2, -2, 1, 10][i]
    const ridge = mesh(palm, sphere, main, x * .87, [49, 51, 49.5, 45][i], 17 + z)
    ridge.scale.set([10.4, 11.6, 10.2, 8.6][i], [10, 11, 10.5, 9.5][i], 24)
    ridge.rotation.y = -x * .009
  }
  const mound = mesh(palm, sphere, main, -22, 36, 42)
  mound.scale.set(15, 15, 24)
  mound.rotation.x = -.3
  mesh(palm, loft([
    [78, 0, 43, 26, 15.5], [79, 0, 43, 29, 18], [81, 0, 43, 30, 19],
    [95, 1, 43, 30, 19], [97, 1, 43, 29.5, 18.5],
    [99, 1, 43, 25, 16], [100, 1, 43, .1, .1],
  ]), band)
  mesh(palm, loft([[83, 0, 43, 30.4, 19.3], [85, 0, 43, 30.4, 19.3]]), trim)
  const digits = Array.from({ length: 5 }, (_, i) => {
    const r = padRadius(i + 1, 1)
    const radii = [r * 1.27, r * 1.14, r * 1.01, r]
    const links = lengths(i + 1, 1)
    const parts = links.map((len, j) => ({
      shell: mesh(shell, segment(len, radii[j], radii[j + 1], j === 2), main),
      base: mesh(shell, sphere, j === 0 ? main : joint),
      bone: mesh(bones, segment(len, 3.1, 2.5, false), bone),
    }))
    return { parts, radii,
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
    palm.position.set(wrist.x, 0, wrist.z)
    palm.scale.set(scale * sign(side), scale, scale)
    const center = { x: wrist.x, y: 43 * scale, z: wrist.z + 78 * scale }
    ball(carpal, center, 13 * scale)
    carpal.scale.x *= 1.65
    for (const [i, chain] of chains.entries()) {
      const { parts, radii, joints, metacarpal } = digits[i]
      const p = chain.points
      for (let j = 0; j < 3; j++) {
        const part = parts[j]
        if (skeleton) align(part.bone, p[j], p[j + 1], scale)
        else {
          align(part.shell, p[j], p[j + 1], scale)
          ball(part.base, p[j], radii[j] * (j === 0 ? 1.04 : .88) * scale)
        }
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
