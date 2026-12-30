import { HZ } from '../engine/simulate.ts'
import type { Result } from '../engine/simulate.ts'
import { LEFT_FOREARM, PALM, PARTS, RIGHT_FOREARM, WRIST } from '../engine/collisions.ts'
import { STRIDE, largestPart, metrics, valueAt } from '../engine/stress.ts'
import type { Measures, Metric } from '../engine/stress.ts'
import { clamp, pitchName, sides } from '../engine/types.ts'
import { colors } from './models.ts'
import { formatTime, type Plot, type timeline } from './roll.ts'

const names = { stretch: 'Stretch', acceleration: 'Acceleration', transfer: 'Transfer', angle: 'Bend angle', rotation: 'Rotation', collision: 'Collision' }
const digits = ['Thumb', 'Index', 'Middle', 'Ring', 'Little']
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
export function partName(part: number) {
  if (part === LEFT_FOREARM) return 'L Forearm'
  if (part === RIGHT_FOREARM) return 'R Forearm'
  if (part < 0) return 'Key ' + pitchName(-part)
  const side = part < PARTS ? 'L' : 'R'
  const id = part % PARTS
  const joint = (id < 3 ? ['CMC', 'MCP', 'IP'] : ['MCP', 'PIP', 'DIP'])[id % 3]
  const label = id === PALM ? 'Palm' : id === WRIST ? 'Wrist' : digits[Math.floor(id / 3)] + ' · ' + joint
  return side + ' ' + label
}

const ramp = [[57, 75, 96], [56, 156, 196], [86, 215, 187], [255, 207, 100], [255, 137, 77], [249, 73, 91]]
const palette = Array.from({ length: 101 }, (_, i) => {
  const x = i / 20
  const j = Math.min(4, Math.floor(x))
  return 'rgb(' + ramp[j].map((v, k) => Math.round(v + (ramp[j+1][k] - v) * (x - j))).join(',') + ')'
})
function heat(metric: Metric, value: number) {
  if (metric === 'angle' && value < 0) {
    const f = clamp(-value / 75, 0, 1)
    return 'rgb(' + [57 + f * 127, 75 + f * 55, 96 + f * 158].join(',') + ')'
  }
  const normalized = metric === 'angle' ? value / 90 : metric === 'acceleration' ? Math.log1p(value) / Math.log(81)
    : metric === 'collision' ? (value ? .55 + .45 * value / 10 : 0) : value / 100
  return palette[clamp(Math.round(normalized * 100), 0, 100)]
}
function number(metric: Metric, value: number) {
  switch (metric) {
    case 'acceleration': return value.toFixed(value < 100 ? 1 : 0) + ' m/s²'
    case 'angle': return (value > 0 ? '+' : '') + value.toFixed(1) + '°'
    case 'collision': return value.toFixed(2) + ' mm'
    default: return value + ' / 100'
  }
}

// A fixed dorsal schematic keeps each joint at the same pointer location
// as the hands travel. Each cell represents the link driven by that joint.
function schematic(side: number) {
  const id = (local: number) => ' data-part="' + (side * PARTS + local) + '"'
  const fingers = [
    // base x/y, angle from vertical, width and link lengths
    [76, 100, 46, 16, 23, 18, 15],
    [75, 63, 7, 15.8, 24, 17, 15],
    [55, 60, 0, 16.4, 27, 18, 16],
    [35, 63, -7, 15.5, 24, 17, 15],
    [16, 72, -14, 14, 20, 14, 13],
  ]
  let svg = '<g transform="' + (side ? 'translate(255 3) scale(-1 1)' : 'translate(5 3)') + '">'
  svg += '<path' + id(PALM) + ' d="M10 73 Q11 70 17 70 L26 70 L30 63 Q31 60 39 61 L47 61 Q52 56 63 60 L73 63 Q83 63 83 73 L80 90 Q75 96 81 104 L73 121 Q52 125 23 121 Q11 107 10 73Z"/>'
  svg += '<path' + id(WRIST) + ' d="M23 124 Q48 128 73 124 L73 135 Q73 139 68 139 L28 139 Q23 139 23 135Z"/>'
  for (const [i, [x, y, angle, width, ...lengths]] of fingers.entries()) {
    svg += '<g transform="translate(' + x + ' ' + y + ') rotate(' + angle + ')">'
    let top = 0
    for (let j = 0; j < 3; j++) {
      const w = width - j * .9, h = lengths[j]
      top -= h
      const r = j === 2 ? w / 2 : 3.2
      svg += '<path' + id(i * 3 + j) + ' transform="translate(' + (-w/2) + ' ' + top + ')" d="M0 ' + r +
        ' Q0 0 ' + r + ' 0 H' + (w - r) + ' Q' + w + ' 0 ' + w + ' ' + r + ' V' + (h-4) +
        ' q0 3 -3 3 H3 q-3 0 -3 -3Z"/>'
    }
    svg += '</g>'
  }
  svg += '<text transform="translate(48 135) scale(' + (side ? -1 : 1) + ' 1)">' + (side ? 'R' : 'L') + '</text>'
  return svg + '</g>'
}

const legend = { stretch: '0–100', acceleration: 'log m/s²', transfer: '0–100', angle: '−75…90°', rotation: '0–100', collision: '0–21 mm' }
export function paintTraces(plot: Plot, selected = -1) {
  const { c, width, height, ruler, start, length, span, left, result } = plot
  const data = result.measures
  const traces = metrics.filter(m => m !== 'collision')
  const lane = (height - ruler) / traces.length
  const compact = width < 640
  const lastFrame = data.angle.length / STRIDE - 1
  const from = Math.round(start * HZ), to = Math.min(Math.round((start + span) * HZ), lastFrame)
  const active = result.motions.map(m => sides.indexOf(m.side)).filter(s => selected < 0 || Math.floor(selected / PARTS) === s)
  c.save()
  c.textAlign = 'left'
  c.font = '500 10px Inter, sans-serif'
  active.forEach((s, i) => {
    const x = (compact ? 8 : 13) + i * (compact ? 34 : 60)
    c.fillStyle = colors[sides[s]]
    c.fillRect(x, 12, 12, 2)
    c.fillText((compact ? ['L','R'] : ['Left', 'Right'])[s], x + 17, 13)
  })
  for (const [i, key] of traces.entries()) {
    const top = ruler + lane * i
    const label = compact && key === 'acceleration' ? 'Accel.' : names[key]
    c.fillStyle = '#c1c9d6'
    c.fillText(label, compact ? 8 : 13, top + lane * .52)
    if (!compact) {
      c.textAlign = 'right'
      c.fillStyle = '#8b94a6'
      c.font = '9px Inter, sans-serif'
      c.fillText(legend[key], left - 9, top + lane * .52)
      c.textAlign = 'left'
      c.font = '500 10px Inter, sans-serif'
    }
    c.fillStyle = '#2c313a'
    c.fillRect(0, Math.round(top), width, 1)
    const y = (v: number) => {
      const ratio = key === 'angle' ? (v + 75) / 165 : key === 'acceleration' ? Math.log1p(v) / Math.log(151)
        : v / 100
      return top + lane - 4 - clamp(ratio, 0, 1) * (lane - 8)
    }
    c.fillStyle = '#3e4655'
    c.fillRect(left, Math.round(y(0)), length, 1)
    for (const side of active) {
      const channel = data[key]
      const a = selected < 0 ? PARTS * side : selected
      const b = selected < 0 ? a + PARTS : a + 1
      c.beginPath()
      // Preserve very short peaks even when many samples share one pixel.
      const bins = Math.max(1, Math.min(to - from + 1, Math.round(length * 1.5)))
      for (let j = 0; j < bins; j++) {
        const first = from + Math.floor(j * (to - from + 1) / bins)
        const end = from + Math.floor((j + 1) * (to - from + 1) / bins)
        let low = Infinity, high = -Infinity, firstHigh = false
        for (let f = first; f < end; f++) {
          const index = selected < 0 ? largestPart(channel, f*STRIDE + a, f*STRIDE + b) % STRIDE : selected
          const v = valueAt(data, key, f, index)
          if (v > high) { high = v; firstHigh = false }
          if (v < low) { low = v; firstHigh = true }
        }
        const x = left + j * length / Math.max(bins - 1, 1)
        c.lineTo(x, y(firstHigh ? high : low))
        if (high !== low) c.lineTo(x, y(firstHigh ? low : high))
      }
      c.strokeStyle = colors[sides[side]]
      c.globalAlpha = .85
      c.lineWidth = 1.3
      c.lineJoin = 'round'
      c.stroke()
      c.globalAlpha = 1
    }
  }
  c.restore()
}

export function contactName(data: Measures, frame: number, part = -1) {
  const start = frame * STRIDE
  const a = part >= 0 ? part : largestPart(data.collision, start, start + STRIDE) - start
  if (part < 0 && data.armCollision[frame] > data.collision[start + a])
    return partName(LEFT_FOREARM) + ' ↔ ' + partName(RIGHT_FOREARM)
  const b = data.partner[start + a]
  return b === -1 ? '' : partName(a) + ' ↔ ' + partName(b)
}

export function heatmaps(maps: HTMLElement) {
  const diagram = schematic(0) + schematic(1)
  maps.innerHTML = metrics.map(key => '<div class="measure" data-metric="' + key + '">' +
    '<div class="measure-line"><span>' + names[key] + '</span><output></output></div>' +
    '<svg viewBox="0 0 260 145" aria-label="' + names[key] + ' on both hands">' + diagram + '</svg></div>').join('')
  const cells = metrics.map((key, i) => {
    const root = maps.children[i]
    const zones = Array.from(root.querySelectorAll<SVGPathElement>('[data-part]'),
      path => ({ path, id: Number(path.dataset.part) }))
    return { key, out: root.querySelector('output')!, zones }
  })
  return (result: Result, frame: number, target = -1) => {
    const active = sides.map(side => result.motions.some(m => m.side === side))
    const start = frame * STRIDE
    const data = result.measures
    for (const { key, out, zones } of cells) {
      const id = target < 0 ? largestPart(data[key], start + (active[0] ? 0 : PARTS),
        start + (active[1] ? STRIDE : PARTS)) - start : target
      const armPeak = key === 'collision' && target < 0 && data.armCollision[frame] > data.collision[start + id]
      const value = armPeak ? data.armCollision[frame] / 100 : valueAt(data, key, frame, id)
      out.textContent = result.motions.length ? number(key, value) : '—'
      out.title = !result.motions.length ? '' : armPeak ? contactName(data, frame) :
        target < 0 ? 'Peak at ' + partName(id) : partName(id)
      out.classList.toggle('bad', key === 'collision' && value > 0)
      for (const { path, id: n } of zones) {
        const v = valueAt(data, key, frame, n)
        const color = active[Math.floor(n / PARTS)] ? heat(key, v) : '#262c36'
        if (path.getAttribute('fill') !== color) path.setAttribute('fill', color)
        path.classList.toggle('chosen', n === target)
        path.classList.toggle('colliding', key === 'collision' && v > 0)
      }
    }
  }
}

export function measurements(roll: ReturnType<typeof timeline>, seek: (time: number) => void, pause: () => void) {
  const part = $<HTMLSelectElement>('part')
  const maps = $('maps')
  const hint = $('part-hint')
  const pair = $('overlap-pair')
  const paintMaps = heatmaps(maps)
  let result: Result | undefined, t = 0, visible = false, focus = -1, hover = -1, detail = false
  const active = [false, false]
  const buttons = [$<HTMLButtonElement>('overlap-back'), $<HTMLButtonElement>('overlap-next')]
  const select = (id: number) => {
    focus = id
    part.value = String(focus)
    refresh()
    roll.redraw()
  }
  function refresh() {
    if (!result || !visible) return
    const frame = Math.round(t * HZ)
    const target = hover >= 0 ? hover : focus
    paintMaps(result, frame, target)
    const contact = contactName(result.measures, frame, target)
    const description = contact || (target < 0 ? 'Select a segment to follow it over time' : 'No overlap for ' + partName(target))
    if (pair.textContent !== description) {
      pair.textContent = pair.title = description
      pair.classList.toggle('contact', !!contact)
    }
    if (hover >= 0) hint.textContent = partName(hover)
  }
  function time(time: number) {
    t = time
    if (visible) $('sample-time').textContent = formatTime(Math.round(time * HZ) / HZ, 3)
    refresh()
  }
  function updateWindow() {
    $('measure-zoom').setAttribute('aria-pressed', String(detail))
    $('measure-zoom').title = detail ? 'Restore timeline overview' : 'Inspect one second around the playhead'
    if (result) $('position').hidden = result.duration <= (visible && detail ? 1 : 21)
    roll.painter(visible ? plot => paintTraces(plot, focus) : undefined, visible && detail)
  }
  function show(on: boolean) {
    document.body.classList.remove('notating')
    $('sheet').hidden = true
    $('show-sheet').setAttribute('aria-pressed','false')
    visible = on
    $('stress').hidden = !on
    document.body.classList.toggle('measuring', on)
    $('show-roll').setAttribute('aria-pressed', String(!on))
    $('show-stress').setAttribute('aria-pressed', String(on))
    updateWindow()
    time(t)
  }
  $('measure-zoom').onclick = () => { detail = !detail; updateWindow() }
  $('show-stress').onclick = () => show(true)
  $('show-roll').onclick = () => show(false)
  $('measure-help').onclick = () => { pause(); $<HTMLDialogElement>('measure-dialog').showModal() }
  part.onchange = () => select(Number(part.value))
  function zone(e: MouseEvent) {
    const hit = (e.target as Element).closest<SVGPathElement>('[data-part]')
    const n = hit ? Number(hit.dataset.part) : -1
    return n >= 0 && active[Math.floor(n / PARTS)] ? n : -1
  }
  function clearHover() {
    hover = -1
    hint.hidden = true
    refresh()
  }
  maps.onpointermove = e => {
    if (e.pointerType === 'touch') return
    const n = zone(e)
    if (n < 0) { if (hover >= 0) clearHover(); return }
    if (n !== hover) { hover = n; refresh() }
    hint.hidden = false
    hint.style.left = clamp(e.clientX, 75, innerWidth - 75) + 'px'
    hint.style.top = (e.clientY - 38) + 'px'
  }
  maps.onpointerleave = clearHover
  maps.onclick = e => {
    const n = zone(e)
    if (n >= 0) { clearHover(); select(n === focus ? -1 : n) }
  }
  buttons.forEach((button, i) => button.onclick = () => {
    if (!result?.measures.overlaps.length) return
    pause()
    const frame = Math.round(t * HZ)
    const events = result.measures.overlaps
    const next = i === 1 ? events.find(o => o.peak > frame) ?? events[0] :
      events.findLast(o => o.peak < frame) ?? events.at(-1)!
    select(-1)
    seek(next.peak / HZ)
  })
  return {
    load(data: Result) {
      result = data
      hover = focus = -1
      hint.hidden = true
      part.replaceChildren(new Option('All parts · peaks', '-1'))
      sides.forEach((side, i) => {
        active[i] = data.motions.some(m => m.side === side)
        if (!active[i]) return
        const group = document.createElement('optgroup')
        group.label = i ? 'Right hand' : 'Left hand'
        for (let j = 0; j < PARTS; j++) {
          const n = i * PARTS + j
          group.append(new Option(partName(n), String(n)))
        }
        part.append(group)
      })
      const count = data.measures.overlaps.length
      $('overlap-count').textContent = count + (count === 1 ? ' overlap' : ' overlaps')
      $('overlap-count').classList.toggle('clear', !count)
      buttons.forEach(b => b.disabled = !count)
      $('position').hidden = data.duration <= (visible && detail ? 1 : 21)
      time(0)
    },
    inspect(id: number, frame: number) {
      pause()
      detail = true
      clearHover()
      select(id)
      show(true)
      seek(frame / HZ)
    },
    time,
    show,
    toggle() { show(!visible) },
  }
}
