import { assess } from '../engine/assessment.ts'
import { musicalClock, quarterAt } from '../engine/grid.ts'
import { pedalAt, pedalFlags, pedalReference, pedals } from '../engine/pedal.ts'
import type { Result } from '../engine/simulate.ts'
import { clamp, type Notation } from '../engine/types.ts'
import { percent } from './score.ts'

const $ = (id: string) => document.getElementById(id)!
const ms = (s: number | null) => (s == null ? '—' : (1000 * s).toFixed(1))

export function pedalIndicators({ score }: Result, time: number) {
  for (const { name } of pedals) {
    const spans = score[name]
    if (spans?.length) $(name).classList.toggle('on', pedalAt(spans, time) >= 0)
  }
}

export function pedalSummary(result: Result) {
  for (const { name } of pedals) $(name).hidden = !result.score[name]?.length
  pedalIndicators(result, 0)
  const { events, flagged, penalty } = result.pedaling
  const label =
    'Sustain · ' +
    events.length +
    (events.length === 1 ? ' press' : ' presses') +
    (penalty ? ' · −' + penalty.toFixed(1) + ' pts' : '') +
    ' ↗'
  const button = $('pedal-report')
  button.hidden = !events.length
  button.textContent = label
  button.title = 'Inspect pedal timing · ' + flagged + ' flagged'
  button.classList.toggle('warn', !!flagged)
}

export function showPedals(result: Result, seek: (time: number) => void) {
  const dialog = $('pedal-dialog') as HTMLDialogElement
  const { events, flagged, penalty } = result.pedaling
  const grade = assess(result)
  const clock = musicalClock(result.score)
  $('pedal-total').textContent =
    flagged +
    ' of ' +
    events.length +
    ' flagged · ' +
    (grade.possible
      ? 'Hand comfort ' +
        grade.handComfort.toFixed(1) +
        ' − ' +
        penalty.toFixed(1) +
        ' pedal points = ' +
        percent(grade.comfort)
      : 'Pedal deduction ' + penalty.toFixed(1) + ' pts · Replay failed checks')
  $('pedal-rows').replaceChildren(
    ...events.map((p, i) => {
      const row = document.createElement('tr')
      const flags = pedalFlags(p)
      const values = [
        i + 1,
        clock.label(p.start),
        clock.label(p.end),
        ms(p.hold),
        p.gap === 0 ? 'Change' : ms(p.gap),
        ms(p.cycle),
        Math.round(p.severity * 100),
        flags || (p.clipped ? 'Clipped' : '—'),
      ]
      values.forEach((v, j) => {
        const cell = row.insertCell()
        cell.textContent = String(v)
        if ([false, false, false, p.short, p.quick, p.rapid, p.severity, p.severity][j]) cell.className = 'warn'
      })
      row.tabIndex = 0
      row.onclick = () => {
        dialog.close()
        seek(p.start)
      }
      row.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          row.click()
        }
      }
      return row
    }),
  )
  dialog.showModal()
  $('pedal-rows').closest('.table-wrap')!.scrollTop = 0
}

// Place each bracket on the same horizontal axis as the engraved voices.
// Include barlines as anchors for rests and the release after the final note.
export function pedalStaff(
  result: Result,
  source: Notation,
  svg: SVGSVGElement,
  points: { id: number; x: number }[],
  seek: (t: number) => void,
) {
  const staff = $('pedal-staff')
  const { events } = result.pedaling
  staff.hidden = !events.length
  staff.replaceChildren()
  if (!events.length) return
  const score = result.score
  const clock = musicalClock(score)
  const rect = svg.getBoundingClientRect()
  const firstStaff = svg.querySelector('.osmd-staffline')
  const bars = firstStaff?.querySelectorAll('.vf-stave')
  const anchors = new Map<number, number>()
  source.barQuarters.forEach((q, i) => {
    // At the start of the piece, skip the clef and key signature.
    const bar = (i === 0 && firstStaff?.querySelector('.vf-stavenote .vf-notehead')) || bars?.[i]
    const x = bar ? bar.getBoundingClientRect().left - rect.left : i === 0 ? 36 : rect.width - 9
    if (bar || i === 0 || i === source.barQuarters.length - 1) anchors.set(q, x)
  })
  const times = new Map(score.notes.map((n) => [n.id, quarterAt(score, n.start)]))
  for (const p of points) anchors.set(times.get(p.id)!, p.x)
  const ordered = [...anchors].sort(([a], [b]) => a - b)
  let index = 0,
    previous = 34
  function x(t: number) {
    const q = quarterAt(score, t)
    while (index + 1 < ordered.length && ordered[index + 1][0] <= q) index++
    const [start, left] = ordered[index],
      next = ordered[index + 1]
    const x = next ? left + ((next[1] - left) * (q - start)) / (next[0] - start) : left
    // MIDI chords can have slightly staggered attacks at one printed position.
    return (previous = clamp(x, previous, rect.width - 9))
  }
  const retake = (i: number) => i > 0 && i < events.length && events[i].gap! < pedalReference.up
  for (const [i, p] of events.entries()) {
    const el = document.createElement('button')
    const start = x(p.start),
      end = x(p.end)
    el.style.left = start + 'px'
    el.style.width = Math.max(3, end - start) + 'px'
    el.title =
      'Pedal ' +
      (i + 1) +
      ' · ' +
      clock.label(p.start) +
      ' – ' +
      clock.label(p.end) +
      (p.severity ? ' · ' + pedalFlags(p) : '')
    el.setAttribute('aria-label', el.title)
    el.classList.toggle('retake', retake(i))
    el.classList.toggle('joined', retake(i + 1))
    el.classList.toggle('flagged', !!p.severity)
    el.onclick = () => seek(p.start)
    staff.append(el)
  }
  let active = -1
  return (time: number) => {
    const index = pedalAt(events, time)
    if (index === active) return
    staff.children[active]?.classList.remove('down')
    staff.children[index]?.classList.add('down')
    active = index
  }
}
