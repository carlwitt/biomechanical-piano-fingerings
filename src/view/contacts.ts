import { HOLD_DEPTH, type ContactIssue } from '../engine/contact-audit.ts'
import { ON } from '../engine/keyboard.ts'
import { digit } from '../engine/report.ts'
import { HZ, type Result } from '../engine/simulate.ts'
import { pitchName } from '../engine/types.ts'
import { formatTime } from './roll.ts'

function describe(kind: ContactIssue['kind'], events: ContactIssue[]) {
  switch (kind) {
    case 'unintended': {
      const deepest = events.reduce((a, b) => a.depth >= b.depth ? a : b)
      const threshold = Math.round(100 * ON) + '% strike threshold'
      return 'Keys moved when the score did not call for them. The deepest press reached ' +
        (100 * deepest.depth).toFixed(1) + '% of travel on ' + pitchName(deepest.pitch) +
        (deepest.depth < ON ? ', below the ' : ', at or above the ') + threshold + '.'
    }
    case 'shallow': return 'Finger pressure supported less than ' + Math.round(100 * HOLD_DEPTH) + '% of key travel during a hold.'
    case 'nail': return 'A nail supported the key instead of the playing surface.'
    case 'unsupported': return 'The key was supported outside the finger pad or thumb edge.'
  }
}

function contactLabel({ pitch, owner, alsoHeld }: ContactIssue) {
  const key = pitchName(pitch)
  if (!owner) return key + ' · No pressure'
  if (!owner.finger) return key + (owner.side === 'left' ? ' · L' : ' · R') + ' palm/wrist'
  if (alsoHeld != null) return digit(owner) + ' on ' + pitchName(alsoHeld) + ' also pressed ' + key
  const surface = owner.region === 'link' ? 'finger segment' : owner.region
  return key + ' · ' + digit(owner) + (surface ? ' ' + surface : '')
}

export function showContactIssues(result: Result, label: (time: number) => string, inspect: (time: number) => void) {
  const panel = document.getElementById('contact-issues')!
  panel.replaceChildren()
  panel.hidden = result.viability.contactPassed
  const names = { unintended: 'unintended key contact', shallow: 'shallow hold', nail: 'nail contact', unsupported: 'off-pad contact' }
  for (const kind of ['unintended', 'shallow', 'nail', 'unsupported'] as const) {
    const samples = result.viability.contact[kind]
    if (!samples) continue
    const events = result.contacts.issues.filter(e => e.kind === kind)
    const heading = document.createElement('strong')
    heading.className = 'bad'
    heading.textContent = events.length + ' ' + names[kind] + (events.length === 1 ? '' : 's')
    const summary = document.createElement('p')
    summary.append(heading, ` · ${samples} sample${samples === 1 ? '' : 's'} at ${HZ} Hz. `, describe(kind, events))
    const list = document.createElement('div')
    list.className = 'contact-list'
    for (const event of events) {
      const button = document.createElement('button')
      const duration = Math.round(1000 * (event.last - event.first + 1) / HZ)
      const time = event.peak / HZ
      const location = document.createElement('strong')
      location.textContent = contactLabel(event)
      const jump = document.createElement('span')
      jump.textContent = time < 0 ? 'Before playback · Go to start ↗' : label(time) + ' · ' + formatTime(time, 3) + ' ↗'
      button.append(location, (100 * event.depth).toFixed(1) + '% of travel · ' + duration + ' ms', jump)
      button.onclick = () => inspect(Math.max(0, time))
      list.append(button)
    }
    panel.append(summary, list)
  }
}
