import { scaleRun, thumbCrossing } from '../engine/scale.ts'
import type { Result } from '../engine/simulate.ts'
import { pitchName } from '../engine/types.ts'

// Show the measured fingers, including misses, for the two-octave exercise.
export function scaleFingers(el: HTMLElement, result: Result, seek: (time: number, adjacent: boolean) => void) {
  const { notes } = result.score
  const run = scaleRun(notes, result.settings)
  el.replaceChildren()
  el.hidden = true
  if (!run || Math.abs(run.outer - run.inner) !== 24 || notes.length > 29 || result.motions.length !== 1) return
  el.hidden = false
  el.className = result.motions[0].side
  let active = -1
  let group: HTMLDivElement
  let direction = 0
  const buttons = notes.map((note, i) => {
    const hit = result.quality.pairs[i]
    const button = document.createElement('button')
    button.textContent = hit ? String(hit.finger) : '–'
    button.title = pitchName(note.pitch) + (hit ? ' · Finger ' + hit.finger : ' · Missed')
    const previous = result.quality.pairs[i - 1]
    if (previous && hit && thumbCrossing(previous, hit)) {
      button.className = 'crossing'
      button.title += hit.finger === 1 ? ' · Thumb under' : ' · Cross over thumb'
    }
    button.setAttribute('aria-label', button.title)
    button.onclick = () => seek(hit?.start ?? note.start, active >= 0 && Math.abs(i - active) === 1)
    const step = Math.sign(i ? note.pitch - notes[i - 1].pitch : notes[1].pitch - note.pitch)
    if (step !== direction) {
      direction = step
      group = document.createElement('div')
      const arrow = document.createElement('span')
      arrow.textContent = direction > 0 ? '↑' : '↓'
      group.append(arrow)
      el.append(group)
    }
    group.append(button)
    return button
  })
  function highlight(t: number) {
    const index = notes.findLastIndex((n, i) => (result.quality.pairs[i]?.start ?? n.start) <= t + .0005)
    if (active === index) return
    buttons[active]?.removeAttribute('aria-current')
    buttons[index]?.setAttribute('aria-current', 'step')
    active = index
  }
  highlight(0)
  return highlight
}
