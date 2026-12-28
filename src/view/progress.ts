import { stages, type ProgressUpdate, type Stage } from '../engine/simulate.ts'
import type { Settings } from '../engine/types.ts'

// List the nominal solver stages up front and update them in place.
export function solverStages(list: HTMLElement, status: HTMLElement, settings: Settings) {
  const shown = (Object.keys(stages) as Stage[]).filter(stage =>
    (stage !== 'load' || settings.mujoco !== false) && (stage !== 'inertia' || settings.armInertia !== false))
  const rows = shown.map(stage => {
    const row = document.createElement('li')
    const label = document.createElement('span'), count = document.createElement('span'), detail = document.createElement('span')
    label.textContent = stages[stage].label
    count.className = 'iteration'
    detail.className = 'detail'
    row.dataset.stage = stage
    row.dataset.state = 'pending'
    row.append(label, count, detail)
    return { row, count, detail }
  })
  list.replaceChildren(...rows.map(r => r.row))
  status.textContent = ''
  let active = -1
  return (update: ProgressUpdate) => {
    if ('detail' in update) {
      if (active >= 0) rows[active].detail.textContent = update.detail
      return
    }
    const index = shown.indexOf(update.stage)
    if (index < 0 || index < active) return
    for (let i = Math.max(active, 0); i < index; i++) {
      rows[i].row.dataset.state = i === active ? 'done' : 'skipped'
      rows[i].row.removeAttribute('aria-current')
      rows[i].detail.textContent = ''
    }
    const { row, count, detail } = rows[index]
    const unit = stages[update.stage].unit
    row.dataset.state = 'active'
    row.setAttribute('aria-current', 'step')
    count.textContent = unit && update.iteration ? unit + ' ' + update.iteration : ''
    detail.textContent = ''
    active = index
    status.textContent = stages[update.stage].label + (count.textContent ? ', ' + count.textContent : '')
  }
}
