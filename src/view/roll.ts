import { musicalGrid, type Tick } from '../engine/grid.ts'
import { colors } from './models.ts'
import { clamp, pitchName } from '../engine/types.ts'
import type { Note, Strike } from '../engine/types.ts'
import type { Result } from '../engine/simulate.ts'

export function formatTime(s: number, precision = 2) {
  const scale = 10 ** precision
  const units = Math.max(0, Math.round(s * scale))
  const seconds = Math.floor(units / scale)
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0') + '.' + String(units % scale).padStart(precision, '0')
}

export type Plot = { c: CanvasRenderingContext2D; result: Result; width: number; height: number;
  ruler: number; left: number; length: number; start: number; span: number }
export type Painter = (plot: Plot) => void

export function timeline(el: HTMLElement, seek: (time: number) => void, drag: (start: boolean) => void) {
  let paint: Painter | undefined
  let detail = false
  let ticks: Tick[] = []
  const canvas = el.querySelector('canvas')!
  const cursor = el.querySelector<HTMLElement>('#cursor')!
  const c = canvas.getContext('2d')!
  let result: Result | undefined, t = 0
  let left = 44, length = 0, start = 0, span = 0
  const px = (seconds: number) => left + length * (seconds - start) / span
  function redraw() {
    if (!result) return
    const width = canvas.clientWidth, fullHeight = canvas.clientHeight
    if (!width || !fullHeight) return
    const pedals = result.pedaling.events
    const height = fullHeight - (pedals.length ? 20 : 0)
    const ratio = window.devicePixelRatio || 1
    canvas.width = width * ratio
    canvas.height = fullHeight * ratio
    c.scale(ratio, ratio)
    c.fillStyle = '#16191f'
    c.fillRect(0, 0, width, fullHeight)
    const ruler = 25
    left = paint ? (width < 640 ? 89 : 147) : (width < 600 ? 31 : 44)
    length = width - left - 12
    const newSpan = Math.min(result.duration, detail ? 1 : Math.max(21, Math.floor(length / 42)))
    if (span !== newSpan || t < start || t > start + span) {
      span = newSpan
      start = clamp(t - span * (detail ? .5 : .15), 0, Math.max(0, result.duration - span))
    }
    const pitches = result.score.notes.map(n => n.pitch)
    const min = Math.min(...pitches) - 1
    const max = Math.max(Math.max(...pitches) + 1, min + 11)
    const row = (height - ruler - 12) / (max - min + 1)
    const y = (pitch: number) => ruler + 6 + (max - pitch + .5) * row
    function line(x1: number, y1: number, x2: number, y2: number, color: string) {
      c.beginPath()
      c.moveTo(Math.floor(x1) + .5, Math.floor(y1) + .5)
      c.lineTo(Math.floor(x2) + .5, Math.floor(y2) + .5)
      c.strokeStyle = color
      c.lineWidth = 1
      c.stroke()
    }
    c.fillStyle = '#1c2027'
    c.fillRect(0, 0, width, ruler)
    c.font = '10px Inter, sans-serif'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    if (!paint) for (let p = min; p <= max; p++) {
      if (p % 12 === 0) {
        line(left, y(p), width, y(p), '#2c313b')
        c.fillStyle = '#8992a2'
        c.fillText(pitchName(p), left / 2, y(p))
      }
    }
    if (paint) {
      const visible = ticks.filter(k => k.time >= start-1e-6 && k.time <= start+span+1e-6)
      const labels: number[] = []
      for (const k of visible) {
        const x = px(k.time)
        if (k.count === 1) {
          c.fillStyle = '#737f95'
          c.fillRect(Math.floor(x), ruler-6, 2, height-ruler+6)
        } else line(x,ruler-3,x,height,k.accent ? '#485163' : '#2c323d')
      }
      // Reserve space for bar numbers before filling in eighths or beats.
      for (const k of visible.sort((a,b) => Number(b.count===1)-Number(a.count===1) || Number(b.accent)-Number(a.accent))) {
        if (!k.bar) continue
        const x = px(k.time)
        const label = k.bar + '.' + k.count
        const w = c.measureText(label).width / 2 + 3
        if (x + w > width || labels.some(p => Math.abs(x-p) < 2*w+5)) continue
        c.fillStyle = k.count===1 ? '#ffffff' : k.accent ? '#c2cce1' : '#959fb2'
        c.font = k.count===1 ? 'bold 11px Inter, sans-serif' : '10px Inter, sans-serif'
        c.fillText(label,x,ruler/2)
        labels.push(x)
      }
    } else {
      const step = [0.1, .2, .5, 1, 2, 5, 10, 15, 30].find(s => length * s / span >= 58) ?? 60
      const first = Math.ceil(start * 4 / step)
      for (let i = first; i * step / 4 <= start + span + 1e-6; i++) {
        const time = i * step / 4, x = px(time)
        const major = i % 4 === 0
        line(x, ruler - (major ? 5 : 3), x, height, major ? '#353b45' : '#22262e')
        if (major && x < width - 14 && time > 0) {
          c.fillStyle = '#969dab'
          const label = time < 60 ? Number(time.toFixed(2)) + 's'
            : step < 1 ? formatTime(time, 1) : formatTime(time).slice(0, -3)
          c.fillText(label, x, ruler / 2)
        }
      }
    }
    line(0, ruler, width, ruler, '#30343e')
    line(left, ruler, left, height, '#343944')
    if (pedals.length) {
      c.save()
      line(0, height, width, height, '#343944')
      c.fillStyle = '#c9d2dd'
      c.font = 'italic bold 13px Georgia, serif'
      c.fillText('Ped.', left / 2, height + 10)
      c.beginPath()
      c.rect(left - 2, height, length + 4, 20)
      c.clip()
      for (const p of pedals) {
        if (p.end < start || p.start > start + span) continue
        const x = px(p.start), end = px(p.end), y = height + 14
        const ink = p.short ? '#ffa66d' : '#b5c3d6'
        line(x, y - 8, x, y, ink)
        line(x, y, end, y, ink)
        line(end, y, end, y - 8, ink)
        if (p.severity) {
          c.fillStyle = '#ffa66d'
          c.beginPath()
          c.arc(x, y - 9, 2.5, 0, 2 * Math.PI)
          c.fill()
        }
      }
      c.restore()
    }
    if (paint) {
      paint({ c, result, width, height, ruler, left, length, start, span })
      move(t)
      return
    }
    c.save()
    c.beginPath()
    c.rect(left, ruler, length, height - ruler)
    c.clip()
    const barHeight = clamp(row * 1.65, 5, 12)
    function bar(n: Note, hit?: Strike, extra = false) {
      if (n.end < start || n.start > start + span) return
      const x = px(n.start), pos = y(n.pitch)
      const w = Math.max(2, px(n.end) - x - 1.5)
      c.beginPath()
      c.roundRect(x, pos - barHeight / 2, w, barHeight, 2)
      if (hit) {
        c.fillStyle = extra ? '#ff828c' : colors[hit.side]
        c.globalAlpha = .68 + hit.velocity * .0025
        c.fill()
        c.globalAlpha = 1
        if (w >= 14 && barHeight >= 10) {
          c.fillStyle = '#101419'
          c.font = '600 9px Inter, sans-serif'
          c.fillText(String(hit.finger), x + w / 2, pos + .5)
        }
      } else {
        c.strokeStyle = '#ff828c'
        c.stroke()
      }
    }
    result.quality.pairs.forEach((hit, id) => hit ? bar(hit, hit) : bar(result!.score.notes[id]))
    result.quality.extra.forEach(hit => bar(hit, hit, true))
    c.restore()
    move(t)
  }
  function move(time: number) {
    t = time
    if (!result || !length || !canvas.clientWidth) return
    if ((t < start - 1e-6 || t > start + span + 1e-6) && !dragging && t <= result.duration) {
      redraw()
      return
    }
    cursor.style.transform = 'translateX(' + px(t) + 'px)'
    el.setAttribute('aria-valuenow', t.toFixed(paint ? 3 : 2))
    const beat = paint && ticks.findLast(k => k.time <= t+1e-6)
    el.setAttribute('aria-valuetext', beat && beat.bar ? 'Bar ' + beat.bar + ', count ' + beat.count : formatTime(t))
  }
  let dragging = false
  function scrub(e: PointerEvent) {
    if (!dragging || !result) return
    const f = (e.clientX - canvas.getBoundingClientRect().left - left) / length
    seek(clamp(start + f * span, 0, result.duration))
  }
  el.onpointerdown = e => {
    if (e.button !== 0 || !result) return
    el.setPointerCapture(e.pointerId)
    dragging = true
    drag(true)
    scrub(e)
  }
  el.onpointermove = scrub
  el.onlostpointercapture = () => { if (dragging) { dragging = false; drag(false) } }
  new ResizeObserver(redraw).observe(canvas)
  void document.fonts.ready.then(redraw)
  return {
    load(data: Result) { result = data; ticks = musicalGrid(data.score, data.duration); t = 0; el.setAttribute('aria-valuemax', String(data.duration)); redraw() },
    time: move,
    painter(next?: Painter, zoom = false) {
      paint = next
      detail = zoom
      el.setAttribute('aria-label', paint ? 'Hand stress timeline' : 'Simulation timeline')
      redraw()
    },
    redraw,
  }
}
