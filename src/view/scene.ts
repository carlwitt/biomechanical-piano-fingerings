import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { poseAt } from '../engine/motion.ts'
import { HZ } from '../engine/simulate.ts'
import type { Result } from '../engine/simulate.ts'
import { sides } from '../engine/types.ts'
import type { Point } from '../engine/types.ts'
import { defaultSurface, handSkin, type Surface } from './skin.ts'
import { manoSkin } from './mano.ts'
import type { Mano } from '../engine/mano.ts'
import { buildBody, buildHand, buildInstrument } from './models.ts'

export type CameraView = 'Perspective' | 'Overhead' | 'Side' | 'Keyboard' | 'Pianist'

export function createScene(container: HTMLElement) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFSoftShadowMap
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(27, 1, 3, 5000)
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.minDistance = 150
  controls.maxDistance = 3800
  controls.maxPolarAngle = Math.PI * .505
  controls.screenSpacePanning = true
  controls.zoomToCursor = true
  controls.zoomSpeed = .8
  controls.rotateSpeed = .55
  const labels = document.createElement('div')
  labels.className = 'labels'
  labels.ariaHidden = 'true'
  renderer.domElement.setAttribute('aria-label', 'Interactive 3D hand and piano simulation')
  container.append(renderer.domElement, labels)

  const hemi = new T.HemisphereLight(0xfffaff, 0x777e97, 1.1)
  const light = new T.DirectionalLight(0xfff9f2, 1.62)
  light.position.set(-320, 700, -130)
  light.target.position.set(0, 0, -40)
  light.castShadow = true
  light.shadow.mapSize.set(2048, 1024)
  Object.assign(light.shadow.camera, { left: -675, right: 675, top: 375, bottom: -375, near: 10, far: 1670 })
  light.shadow.normalBias = .5
  light.shadow.bias = -.00012
  const fill = new T.DirectionalLight(0xe4efff, .86)
  fill.position.set(0, 160, 340)
  const rim = new T.DirectionalLight(0xc3e0ff, 1.2)
  rim.position.set(440, 220, -410)
  scene.add(light, light.target, hemi, fill, rim)

  const floor = new T.Mesh(new T.PlaneGeometry(6000, 6000), new T.ShadowMaterial({ opacity: .31 }))
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -75
  floor.receiveShadow = true
  const grid = new T.GridHelper(4000, 100, 0x707687, 0x656e80)
  grid.position.y = -75
  grid.material.transparent = true
  grid.material.opacity = .14
  grid.material.depthWrite = false
  scene.add(floor, grid)
  const instrument = buildInstrument(scene)
  const body = buildBody(scene)
  const hands = { left: buildHand(scene, 'left'), right: buildHand(scene, 'right') }
  function tag(className: string, value: string) {
    const el = document.createElement('span')
    el.className = className
    el.textContent = value
    labels.append(el)
    return el
  }
  const numbers = sides.map(side => Array.from({ length: 5 }, (_, i) => tag('finger ' + side, String(i + 1))))
  let result: Result | undefined, t = 0, w = 0, h = 0
  let preview = 0
  let showNumbers = true, skeleton = false
  type Pair = Record<'left' | 'right', ReturnType<typeof handSkin>>
  const surfaces: Partial<Record<Surface, Pair>> = {}
  let skins: Pair | undefined
  function surface(name: Surface, model?: Mano) {
    if (skins) scene.remove(skins.left.mesh, skins.right.mesh)
    skeleton = name === 'Skeleton'
    if (name === 'MANO' && model)
      surfaces.MANO ??= { left: manoSkin(model.left, 'left'), right: manoSkin(model.right, 'right') }
    if (name === 'Godot')
      surfaces.Godot ??= { left: handSkin('left'), right: handSkin('right') }
    skins = surfaces[name]
    if (skins) scene.add(skins.left.mesh, skins.right.mesh)
    draw()
  }
  let preset: CameraView = 'Perspective'
  let manual = false
  const v = new T.Vector3()
  function project(p: Point) {
    v.set(p.x, p.y, p.z).project(camera)
    return { x: (v.x + 1) * w / 2, y: (1 - v.y) * h / 2, visible: v.z < 1 && v.z > -1 }
  }
  function draw() {
    if (!result || !w || !h) return
    const index = Math.round(t * HZ) * 88
    instrument(result.depths, index)
    body(result.body, t, skeleton, preset === 'Pianist')
    camera.updateMatrixWorld()
    const size = camera.position.distanceTo(controls.target) / h
    const occupied: { x: number; y: number }[] = []
    for (const [i, side] of sides.entries()) {
      const motion = result.motions.find(m => m.side === side)
      const hand = skins?.[side]
      const pose = motion && poseAt(motion, t, hand?.rotations)
      if (hand) {
        hand.mesh.visible = !!pose
        if (pose) hand.update(pose)
      }
      hands[side](hand ? undefined : pose, skeleton)
      for (const [j, number] of numbers[i].entries()) {
        number.hidden = !pose || !showNumbers
        if (!pose || !showNumbers) continue
        const tip = pose.chains[j].points[3]
        const pos = project(tip)
        if (!pos.visible) { number.hidden = true; continue }
        // Separate overlapping labels in foreshortened views.
        const x = pos.x
        let y = pos.y - Math.max(26, Math.min(37, 34 / size))
        while (occupied.some(p => (p.x - x) ** 2 + (p.y - y) ** 2 < 24 ** 2)) y -= 24
        occupied.push({ x, y })
        number.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)'
        number.style.setProperty('--leader', Math.max(0, pos.y - y - 15) + 'px')
        number.classList.toggle('active', result.strikes.some(n =>
          n.side === side && (n.takeover !== undefined && t >= n.takeover ? n.substitution : n.finger) === j + 1 &&
          n.start - .002 <= t && n.end > t))
      }
    }
    renderer.render(scene, camera)
  }
  function fit(view: CameraView = preset) {
    if (!result || !w || !h) return
    manual = false
    preset = view
    const anchors = result.motions.flatMap(m => m.anchors.map(a => a.x))
    let min = Math.min(...anchors), max = Math.max(...anchors)
    if (!anchors.length || view === 'Keyboard') { min = -530; max = 530 }
    const mid = (max + min) / 2
    const pianist = view === 'Pianist'
    const side = view === 'Side'
    const top = view === 'Overhead' || view === 'Keyboard'
    const span = (max - min + 220 * result.settings.scale) * (side ? .68 : 1)
    const field = pianist ? Math.max(1080, 1620 / camera.aspect) : Math.max(top ? 378 : side ? 390 : 312, span / camera.aspect)
    const dist = field / (2 * Math.tan(camera.fov * Math.PI / 360))
    controls.maxDistance = Math.max(3600, dist * 1.4)
    if (pianist) controls.target.set(0, 117, 140)
    else controls.target.set(mid, 13, view !== 'Keyboard' ? 0 : -43)
    camera.position.copy(controls.target).addScaledVector(
      (pianist ? new T.Vector3(.74, .59, -1) : side ? new T.Vector3(.88, .43, .46) : top ? new T.Vector3(0, 1, .0001) :
        new T.Vector3(.054, .84, .54)).normalize(), dist)
    controls.update()
    draw()
  }
  function resize() {
    w = container.clientWidth
    h = container.clientHeight
    camera.aspect = w / Math.max(h, 1)
    camera.updateProjectionMatrix()
    renderer.setSize(w, h)
    if (manual) draw()
    else fit()
  }
  controls.addEventListener('change', draw)
  controls.addEventListener('start', () => { manual = true })
  new ResizeObserver(resize).observe(container)
  resize()
  surface(defaultSurface)
  return {
    load(data: Result, keepView = false) {
      cancelAnimationFrame(preview)
      result = data
      t = 0
      if (!keepView || !manual) fit()
    },
    time(time: number, adjacent = false) {
      cancelAnimationFrame(preview)
      if (!adjacent || time === t) {
        t = time
        draw()
        return
      }
      // Traverse the solved motion in either direction. On a second step,
      // start at the last displayed pose, even midway through the first.
      const from = t, start = performance.now()
      function frame(now: number) {
        const fraction = Math.max(0, (now - start) / 1000)
        t = fraction >= 1 ? time : from + (time - from) * fraction
        draw()
        if (fraction < 1) preview = requestAnimationFrame(frame)
      }
      preview = requestAnimationFrame(frame)
    },
    numbers(value: boolean) { showNumbers = value; draw() },
    surface,
    fit,
  }
}
