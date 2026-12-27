import { OpenSheetMusicDisplay } from 'opensheetmusicdisplay'
import { barLabel, type Book, type Range } from '../engine/book.ts'
import { markedXML } from '../engine/musicxml.ts'
import { clamp, solveLimits } from '../engine/types.ts'

const $ = (id: string) => document.getElementById(id)!
const select = (id: string) => $(id) as HTMLSelectElement
const button = (id: string) => $(id) as HTMLButtonElement
const pageSize = 12
export function passages(solve: (range?: Range) => void, back: () => void) {
  const panel = $('score-browser'),
    host = $('score-page'),
    scroll = $('score-scroll'),
    strip = $('bar-strip')
  const preset = select('bar-preset'),
    go = select('go-bar'),
    from = select('first-bar'),
    to = select('last-bar'),
    zoom = select('score-zoom')
  let presets: Range[] = []
  let book: Book,
    anchor = 0,
    focus = 0,
    page = 0,
    token = 0,
    dragging = false
  const range = () => ({ first: Math.min(anchor, focus), last: Math.max(anchor, focus) })
  const total = () => book.labels.length
  const lastOnPage = () => Math.min(total() - 1, page + pageSize - 1)
  const bars = new Map<number, HTMLButtonElement>()
  function update() {
    const { first, last } = range()
    const { labels, times, score, end } = book
    const start = times[first],
      stop = last === total() - 1 ? end : Math.min(end, times[last + 1])
    const count = score.notes.filter((n) => n.start < stop - 1e-8 && n.end > start + 1e-8).length
    preset.selectedIndex = 1 + presets.findIndex(r => r.first === first && r.last === last)
    from.selectedIndex = first
    to.selectedIndex = last
    go.selectedIndex = focus
    $('range-info').textContent =
      String(last - first + 1) +
      ' bar' +
      (first === last ? '' : 's') +
      ' · ' +
      count +
      ' notes'
    const overLimit = stop - start > solveLimits.seconds || count > solveLimits.notes
    button('solve-range').disabled = !count || overLimit
    if (overLimit) $('range-info').textContent += ' · Shorten the range'
    button('solve-range').textContent = 'Solve ' + barLabel(labels, range()).toLowerCase()
    button('prev-page').disabled = page === 0
    button('next-page').disabled = lastOnPage() === total() - 1
    $('page-label').textContent = barLabel(labels, { first: page, last: lastOnPage() }) + ' / ' + labels.at(-1)
    for (const [i, el] of bars) {
      el.setAttribute('aria-pressed', String(i >= first && i <= last))
      el.tabIndex = i === focus ? 0 : -1
    }
    strip.style.setProperty('--first', (100 * first) / total() + '%')
    strip.style.setProperty('--last', (100 * (last + 1)) / total() + '%')
  }
  function reveal() {
    const el = bars.get(focus)
    if (!el) return
    const rect = el.getBoundingClientRect(),
      view = scroll.getBoundingClientRect()
    if (
      rect.top < view.top + 12 ||
      rect.bottom > view.bottom - 12 ||
      rect.left < view.left ||
      rect.right > view.right
    )
      el.scrollIntoView({ block: 'center', inline: 'nearest' })
  }
  function choose(i: number, extend = false) {
    focus = clamp(i, 0, total() - 1)
    if (!extend) anchor = focus
    const next = Math.floor(focus / pageSize) * pageSize
    if (next !== page) {
      page = next
      void render()
    } else {
      update()
      if (!dragging) reveal()
    }
  }
  function getBar(e: PointerEvent) {
    const target = document.elementFromPoint(e.clientX, e.clientY)
    if (target === strip)
      return clamp(
        Math.floor(((e.clientX - strip.getBoundingClientRect().left) / strip.clientWidth) * total()),
        0,
        total() - 1,
      )
    const el = target?.closest<HTMLElement>('[data-bar]')
    return el && host.contains(el) ? Number(el.dataset.bar) : undefined
  }
  function begin(e: PointerEvent) {
    if (e.button !== 0) return
    const i = getBar(e)
    if (i === undefined) return
    dragging = true
    choose(i, e.shiftKey)
    panel.focus({ preventScroll: true })
  }
  host.onpointerdown = strip.onpointerdown = begin
  window.addEventListener('pointermove', (e) => {
    if (!dragging) return
    const i = getBar(e)
    if (i !== undefined && i !== focus) choose(i, true)
  })
  window.addEventListener('pointerup', () => {
    if (dragging) {
      dragging = false
      reveal()
    }
  })
  window.addEventListener('pointercancel', () => {
    dragging = false
  })
  preset.onchange = () => {
    const selected = presets[preset.selectedIndex - 1]
    anchor = selected.first
    choose(selected.last, true)
  }
  from.onchange = () => {
    anchor = Math.max(from.selectedIndex, to.selectedIndex)
    choose(from.selectedIndex, true)
  }
  to.onchange = () => {
    anchor = Math.min(from.selectedIndex, to.selectedIndex)
    choose(to.selectedIndex, true)
  }
  go.onchange = () => choose(go.selectedIndex)
  zoom.onchange = () => void render()
  function turn(direction: number, extend: boolean) {
    // Browse without losing the previous range. Shift extends it across pages.
    const dest = clamp(page + pageSize * direction, 0, Math.floor((total() - 1) / pageSize) * pageSize)
    if (extend) choose(dest, true)
    else {
      page = dest
      void render()
    }
  }
  $('prev-page').onclick = (e) => turn(-1, e.shiftKey)
  $('next-page').onclick = (e) => turn(1, e.shiftKey)
  $('solve-range').onclick = () => solve(range())
  $('solve-all').onclick = () => solve()
  $('back-replay').onclick = back
  async function render() {
    const generation = ++token
    const area = document.createElement('div')
    host.replaceChildren(area)
    bars.clear()
    scroll.scrollTop = scroll.scrollLeft = 0
    update()
    let osmd: OpenSheetMusicDisplay | undefined
    try {
      const source = book.page({ first: page, last: lastOnPage() })
      osmd = new OpenSheetMusicDisplay(area, {
        backend: 'svg',
        autoResize: false,
        disableCursor: true,
        drawingParameters: 'compacttight',
        drawTitle: false,
        drawPartNames: false,
        drawFingerings: true,
        drawMeasureNumbers: false,
        autoBeam: true,
      })
      osmd.Zoom = Number(zoom.value)
      const xml = markedXML(source, book.fingers, false, book.pins)
      // No remote images or publisher page breaks in the interactive preview.
      const doc = new DOMParser().parseFromString(xml, 'application/xml')
      doc.querySelectorAll('image,credit-image,link,print').forEach((n) => n.remove())
      await osmd.load(doc)
      if (generation !== token) return
      osmd.render()
      const origin = host.getBoundingClientRect()
      osmd.GraphicSheet.MeasureList.forEach((column, j) => {
        const boxes = column
          .map((m) => m?.getSVGGElement()?.querySelector('.vf-stave')?.getBoundingClientRect())
          .filter((b): b is DOMRect => !!b && b.width > 0)
        if (!boxes.length) return
        const i = page + j
        if (i > lastOnPage()) return
        const el = document.createElement('button')
        el.type = 'button'
        el.dataset.bar = String(i)
        el.setAttribute('aria-label', 'Bar ' + book.labels[i])
        el.dataset.label = book.labels[i]
        el.title = 'Bar ' + book.labels[i]
        const left = Math.min(...boxes.map((b) => b.left)),
          top = Math.min(...boxes.map((b) => b.top))
        el.style.left = left - origin.left + 'px'
        el.style.top = top - origin.top - 16 + 'px'
        el.style.width = Math.max(...boxes.map((b) => b.right)) - left + 'px'
        el.style.height = Math.max(...boxes.map((b) => b.bottom)) - top + 30 + 'px'
        el.onclick = (e) => {
          if (!e.detail) choose(i, e.shiftKey)
        }
        bars.set(i, el)
        host.append(el)
      })
      update()
      reveal()
    } catch {
      if (generation === token)
        area.textContent = 'This page could not be engraved. Select bars using the range fields below.'
    } finally {
      osmd?.dispose()
    }
  }
  let resize = 0,
    lastWidth = 0
  new ResizeObserver(() => {
    if (panel.hidden || lastWidth === host.clientWidth) return
    lastWidth = host.clientWidth
    clearTimeout(resize)
    resize = window.setTimeout(() => {
      if (!panel.hidden) void render()
    }, 120)
  }).observe(scroll)
  function show(next: Book, canReturn: boolean, selected?: Range, shortcuts: Range[] = []) {
    if (book !== next) {
      book = next
      presets = shortcuts
      $('preset-label').hidden = !presets.length
      const custom = new Option('Custom', '')
      custom.disabled = true
      preset.replaceChildren(custom, ...presets.map(r => new Option(barLabel(book.labels, r))))
      for (const field of [from, to, go])
        field.replaceChildren(...book.labels.map((label, i) => new Option(label, String(i))))
      anchor = focus = page = 0
    }
    if (selected) {
      anchor = selected.first
      focus = selected.last
      page = Math.floor(anchor / pageSize) * pageSize
    }
    panel.hidden = false
    document.body.classList.add('browsing')
    $('back-replay').hidden = !canReturn
    const counts = new Array(total()).fill(0),
      done = new Array(total()).fill(0)
    let i = 0
    for (const n of book.score.notes) {
      while (i + 1 < total() && n.start >= book.times[i + 1] - 1e-8) i++
      counts[i]++
      if (book.completed.has(n.id)) done[i]++
    }
    strip.style.gap = total() > 200 ? '0' : '1px'
    const peak = Math.max(1, ...counts)
    strip.replaceChildren(
      ...counts.map((count, i) => {
        const el = document.createElement('span')
        el.style.height = 20 + (80 * count) / peak + '%'
        if (count && done[i] === count) el.className = 'done'
        return el
      }),
    )
    const tooLarge = book.end > solveLimits.seconds || book.score.notes.length > solveLimits.notes
    button('solve-all').disabled = tooLarge
    button('solve-all').title = tooLarge
      ? 'Select up to 10 minutes and 10,000 notes per solve.'
      : 'Solve the entire score'
    $('piece-details').textContent =
      total() +
      ' bars · ' +
      book.score.notes.length +
      ' notes' +
      (tooLarge ? ' · Select up to 10 minutes and 10,000 notes per solve' : '') +
      (book.completed.size ? ' · ' + book.completed.size + ' fingered' : '')
    lastWidth = host.clientWidth
    panel.focus({ preventScroll: true })
    void render()
  }
  function close() {
    token++
    panel.hidden = true
    document.body.classList.remove('browsing')
    host.replaceChildren()
    bars.clear()
    dragging = false
  }
  function keydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      if (!$('back-replay').hidden) back()
      return
    }
    if (e.target instanceof HTMLSelectElement || !panel.contains(e.target as Node)) return
    const key = e.key
    if (key === 'PageUp' || key === 'PageDown') turn(key === 'PageUp' ? -1 : 1, e.shiftKey)
    else if (key === 'Home' || key === 'End') choose(key === 'Home' ? 0 : total() - 1, e.shiftKey)
    else if (key === 'ArrowLeft' || key === 'ArrowRight')
      choose(focus + (key === 'ArrowLeft' ? -1 : 1), e.shiftKey)
    else if (key === 'Enter' && e.target === panel) button('solve-range').click()
    else return
    e.preventDefault()
  }
  return { show, close, keydown, visible: () => !panel.hidden, range }
}
