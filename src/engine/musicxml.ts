import { DOMParser, XMLSerializer, type Element as XmlElement } from '@xmldom/xmldom'
import { unzipSync } from 'fflate'
import { quarterAt } from './grid.ts'
export { quarterAt } from './grid.ts'
import { scoreFromNotes } from './midi.ts'
import { pedalReference, pedals, pedalsEnd } from './pedal.ts'
import {
  clamp,
  type Choice,
  type PinMap,
  type FingeringMap,
  type Notation,
  type Pedals,
  type Score,
  type Side,
  type Source,
} from './types.ts'

const limit = 8_000_000
const descendants = (e: XmlElement, tag: string) => Array.from(e.getElementsByTagNameNS('*', tag))
const children = (e: XmlElement, tag?: string) =>
  Array.from(e.childNodes).filter(
    (node): node is XmlElement => node.nodeType === 1 && (!tag || (node as XmlElement).localName === tag),
  )
const one = (e: XmlElement, tag: string) => descendants(e, tag)[0]
const value = (e: XmlElement, tag: string) => one(e, tag)?.textContent?.trim() || ''
const serialize = (e: XmlElement) => new XMLSerializer().serializeToString(e)
function parse(xml: string) {
  if (xml.length > limit || /<!ENTITY|<!DOCTYPE[^>]*\[/i.test(xml))
    throw Error('Unsupported or oversized MusicXML document.')
  try {
    const doc = new DOMParser({
      onError(level) {
        if (level !== 'warning') throw Error()
      },
    }).parseFromString(xml, 'application/xml')
    if (!doc.documentElement) throw Error()
    return doc.documentElement
  } catch {
    throw Error('Could not read MusicXML. Check that the score is valid XML.')
  }
}
function unpack(bytes: Uint8Array) {
  if (bytes.length > limit) throw Error('Choose a MusicXML file smaller than 8 MB.')
  const decode = (b: Uint8Array) => new TextDecoder().decode(b)
  if (bytes[0] !== 80 || bytes[1] !== 75) return decode(bytes)
  let size = 0
  const files = unzipSync(bytes, {
    filter(file) {
      if (!/\.(musicxml|xml)$/i.test(file.name)) return false
      size += file.originalSize
      if (size > limit) throw Error('The uncompressed MusicXML exceeds 8 MB.')
      return true
    },
  })
  const container = files['META-INF/container.xml']
  const path = container && one(parse(decode(container)), 'rootfile')?.getAttribute('full-path')
  if (!path || !files[path]) throw Error('This MXL archive has no MusicXML score.')
  return decode(files[path])
}

const steps: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const units: Record<string, number> = {
  whole: 4,
  half: 2,
  quarter: 1,
  eighth: 0.5,
  '16th': 0.25,
  '32nd': 0.125,
  '64th': 0.0625,
}
type Attack = {
  label: string
  pitch: number
  start: number
  end: number
  velocity: number
  staff?: 1 | 2
  staffHand?: Side
  choice?: Choice
  pinned?: boolean
  pinHand?: Side
  grace: boolean
}
const handComment = /^Keyform hand ([LR])( suggested| only| override)?$/

// Only the opening mark names the middle pedal. Its later marks use
// the same number and otherwise look like ordinary damper directions.
function pedalCommand(mark: XmlElement, sostenuto: Set<string>) {
  const type = mark.getAttribute('type')
  if (!type || !['start', 'stop', 'change', 'resume', 'sostenuto'].includes(type)) return
  const number = mark.getAttribute('number') ?? '1'
  if (type === 'sostenuto') sostenuto.add(number)
  const name = sostenuto.has(number) ? 'sostenuto' : 'pedal'
  if (type === 'stop') sostenuto.delete(number)
  return { name, kind: type === 'sostenuto' ? 'start' : type } as const
}

function damperNumber(part: XmlElement) {
  const used = new Set(descendants(part, 'pedal').filter(mark => mark.getAttribute('type') === 'sostenuto')
    .map(mark => mark.getAttribute('number') ?? '1'))
  let number = 1
  while (used.has(String(number))) number++
  return number
}

// Playback-only damper instructions also need a printable direction.
// Leave the original sound, tempo and dynamics intact.
function markSound(item: XmlElement, type: string, staff: number, offset: number, number: number) {
  const doc = item.ownerDocument!
  const direction = doc.createElement('direction')
  direction.setAttribute('placement', 'below')
  const group = doc.createElement('direction-type')
  const mark = doc.createElement('pedal')
  mark.setAttribute('type', type)
  mark.setAttribute('line', 'yes')
  mark.setAttribute('sign', type === 'start' ? 'yes' : 'no')
  if (number !== 1) mark.setAttribute('number', String(number))
  group.appendChild(mark)
  direction.appendChild(group)
  if (offset) {
    const position = doc.createElement('offset')
    position.textContent = String(offset)
    direction.appendChild(position)
  }
  const stave = doc.createElement('staff')
  stave.textContent = String(staff)
  direction.appendChild(stave)
  item.parentNode!.insertBefore(direction, item)
}

// Keep the original MusicXML tree for engraving and export. The noteIds
// array maps pitched elements in XML order to sorted, merged attacks.
export function readMusicXML(input: Uint8Array | string, name: string): Score {
  const root = parse(typeof input === 'string' ? input : unpack(input))
  if (root.localName !== 'score-partwise') throw Error('Choose a score-partwise MusicXML file.')
  const parts = children(root, 'part')
  if (!parts.length) throw Error('MusicXML has no parts.')
  const attacks: Attack[] = []
  const tempos = new Map<number, number>([[0, 120]])
  type Command = { quarter: number; kind: string; print?: (kind: string) => void }
  const commands: Record<keyof Pedals, Command[]> = { pedal: [], sostenuto: [], soft: [] }
  const barQuarters = [0]
  const meters: NonNullable<Score['meters']> = []
  const measures = parts.map((p) => children(p, 'measure'))
  const state = parts.map((part) => ({
    divisions: 1,
    velocity: 75,
    grandStaff:
      Number(value(part, 'staves')) === 2 ||
      descendants(part, 'staff').some((s) => s.textContent?.trim() === '2'),
    clefs: new Map<number, string>(),
    transpose: 0,
    ties: new Map<string, Attack>(),
    sostenuto: new Set<string>(),
    damper: damperNumber(part),
  }))
  const indices = new Map<XmlElement, Attack>()
  const separateStaves = parts.length === 2 && state.every((s) => !s.grandStaff)
  let barStart = 0,
    meter: Score['meter']
  for (let bar = 0; bar < Math.max(...measures.map((m) => m.length)); bar++) {
    let extent = 0
    for (const [part, bars] of measures.entries()) {
      const measure = bars[bar]
      if (!measure) continue
      const st = state[part]
      let pos = 0,
        previous = 0
      for (const item of children(measure)) {
        const tag = item.localName
        if (tag === 'attributes') {
          const div = value(item, 'divisions')
          if (div) st.divisions = Number(div)
          if (!(st.divisions > 0 && Number.isFinite(st.divisions))) throw Error('Invalid MusicXML divisions.')
          for (const clef of children(item, 'clef'))
            st.clefs.set(Number(clef.getAttribute('number')) || 1, value(clef, 'sign'))
          if (one(item, 'transpose'))
            st.transpose = Number(value(item, 'chromatic')) + 12 * Number(value(item, 'octave-change'))
          if (value(item, 'beats')) {
            const beats = value(item, 'beats')
              .split('+')
              .reduce((n, v) => n + Number(v), 0)
            const unit = Number(value(item, 'beat-type'))
            if (beats > 0 && unit > 0) {
              meter ??= [beats, unit]
              if (meters.at(-1)?.quarter !== barStart) meters.push({ quarter: barStart, beats, unit })
            }
          }
          continue
        }
        if (tag === 'direction' || tag === 'sound') {
          const at = Math.max(0, barStart + pos + Number(value(item, 'offset')) / st.divisions)
          if (!Number.isFinite(at)) throw Error('Invalid MusicXML direction offset.')
          const sound = tag === 'sound' ? item : one(item, 'sound')
          const metro = one(item, 'metronome')
          const bpm =
            Number(sound?.getAttribute('tempo')) ||
            (metro &&
              Number(value(metro, 'per-minute')) *
                (units[value(metro, 'beat-unit')] ?? 1) *
                (one(metro, 'beat-unit-dot') ? 1.5 : 1))
          if (bpm > 0 && Number.isFinite(bpm)) tempos.set(at, bpm)
          const dynamic = Number(sound?.getAttribute('dynamics'))
          if (dynamic > 0) st.velocity = clamp(Math.round(dynamic * 0.9), 1, 127)
          const marked = new Set<keyof Pedals>()
          for (const mark of descendants(item, 'pedal')) {
            const command = pedalCommand(mark, st.sostenuto)
            if (!command) continue
            marked.add(command.name)
            commands[command.name].push({ quarter: at, kind: command.kind })
          }
          for (const { name, attribute } of pedals) {
            const pedal = sound?.getAttribute(attribute)
            if (marked.has(name) || !pedal || !(['yes', 'no'].includes(pedal) || Number.isFinite(Number(pedal)))) continue
            const offset = Number(
              value(sound!, 'offset') ||
                (one(item, 'offset')?.getAttribute('sound') === 'yes' ? value(item, 'offset') : 0),
            )
            if (!Number.isFinite(offset)) throw Error('Invalid MusicXML pedal offset.')
            commands[name].push({
              quarter: Math.max(0, barStart + pos + offset / st.divisions),
              kind: pedal === 'yes' || Number(pedal) >= 50 ? 'start' : 'stop',
              print: name === 'pedal' ? (type) => markSound(item, type, st.grandStaff ? 2 : 1, offset, st.damper) : undefined,
            })
          }
          continue
        }
        const duration = Number(value(item, 'duration')) / st.divisions
        if (!Number.isFinite(duration) || duration < 0) throw Error('Invalid MusicXML duration.')
        if (tag === 'backup') {
          pos = Math.max(0, pos - duration)
          continue
        }
        if (tag === 'forward') {
          pos += duration
          extent = Math.max(extent, pos)
          continue
        }
        if (tag !== 'note') continue
        const grace = !!one(item, 'grace'),
          chord = !!one(item, 'chord')
        if (!chord) previous = pos
        const start = barStart + previous
        if (!chord && !grace) pos += duration
        extent = Math.max(extent, pos, previous + duration)
        const pitchNode = one(item, 'pitch')
        if (!pitchNode) continue
        const step = value(item, 'step'),
          octave = value(item, 'octave'),
          alter = Number(value(item, 'alter'))
        if (!octave || !(step in steps)) throw Error('A MusicXML pitch needs a step and an octave.')
        const pitch = 12 * (Number(octave) + 1) + steps[step] + alter + st.transpose
        const label = step + (['𝄫', '♭', '', '♯', '𝄪'][alter + 2] ?? '') + octave
        if (!Number.isInteger(pitch) || pitch < 0 || pitch > 127)
          throw Error('Only whole-semitone MusicXML pitches are supported.')
        if (!grace && !duration) throw Error('Each pitched MusicXML note needs a positive duration.')
        const staff = Number(value(item, 'staff')) || 1
        const clef = st.clefs.get(staff)
        const pianoStaff = separateStaves
          ? part === 0
            ? 1
            : 2
          : st.grandStaff && (staff === 1 || staff === 2)
            ? staff
            : undefined
        // A clef change on a piano staff doesn't move that staff to the other hand.
        const staffHand = pianoStaff
          ? pianoStaff === 2
            ? 'left'
            : 'right'
          : clef === 'F'
            ? 'left'
            : clef === 'G'
              ? 'right'
              : undefined
        const key = [staff, value(item, 'voice') || 1, pitch].join('/')
        const ties = [...descendants(item, 'tie'), ...descendants(item, 'tied')].map((e) =>
          e.getAttribute('type'),
        )
        const held = ties.includes('stop') && st.ties.get(key)
        const onset = start + Number(item.getAttribute('attack')) / st.divisions
        const end = start + duration + Number(item.getAttribute('release')) / st.divisions
        const dynamics = Number(item.getAttribute('dynamics'))
        if (!Number.isFinite(onset) || !Number.isFinite(end)) throw Error('Invalid MusicXML attack or release.')
        const n: Attack = held || {
          pitch,
          label,
          staff: pianoStaff,
          staffHand,
          grace,
          start: Math.max(0, onset - (grace ? 0.125 : 0)),
          end: start,
          velocity: dynamics > 0 ? clamp(Math.round(dynamics * 0.9), 1, 127) : st.velocity,
        }
        n.end = Math.max(n.start + (grace ? 0.04 : 0.000001), end)
        if (!held) attacks.push(n)
        if (ties.includes('start')) st.ties.set(key, n)
        else st.ties.delete(key)
        const markings = descendants(item, 'fingering')
        const f = markings.find(mark => mark.getAttribute('substitution') !== 'yes')
        const meta = descendants(item, 'technical')
          .flatMap((t) => Array.from(t.childNodes))
          .find((c) => c.nodeType === 8 && handComment.test(c.nodeValue ?? ''))
          ?.nodeValue?.match(handComment)
        if (meta?.[2] === ' only') n.pinHand = meta[1] === 'L' ? 'left' : 'right'
        const digit = Number(f?.textContent?.trim())
        if (!n.choice && Number.isInteger(digit) && digit >= 1 && digit <= 5) {
          const hint = meta
          const side = hint
            ? hint[1] === 'L'
              ? 'left'
              : 'right'
            : (n.staffHand ?? (pitch < 60 ? 'left' : 'right'))
          n.choice = { side, finger: digit }
          const substitute = markings.find(mark => mark.getAttribute('substitution') === 'yes')
          if (substitute) {
            const second = Number(substitute.textContent?.trim())
            if (!Number.isInteger(second) || second < 1 || second > 5 || second === digit)
              throw Error('A substitution needs two different fingers between 1 and 5.')
            n.choice.substitution = second
          }
          if (hint?.[2] === ' override') n.choice.overrideStaff = true
          n.pinned = !!hint && (!hint[2] || hint[2] === ' override')
        }
        indices.set(item, n)
        if (indices.size > 40000) throw Error('Choose a shorter MusicXML excerpt.')
      }
    }
    barStart += extent
    barQuarters.push(barStart)
  }
  const clock = [...tempos].sort(([a], [b]) => a - b)
  let time = 0
  const map = clock.map(([quarter, bpm], i) => {
    if (i) time += ((quarter - clock[i - 1][0]) * 60) / clock[i - 1][1]
    return { quarter, time, bpm }
  })
  const seconds = (q: number) => {
    const event = map.findLast((m) => m.quarter <= q) ?? map[0]
    return event.time + ((q - event.quarter) * 60) / event.bpm
  }
  // Resolve independent ties before combining coincident unisons. Both
  // written voices keep their own durations, stems and original XML nodes.
  // The keyboard needs a single contact until the last voice releases.
  const sorted: Attack[] = []
  const latest = new Map<number, Attack>()
  const shared = new Map<Attack, Attack>()
  for (const n of attacks.sort((a, b) => a.start - b.start || a.pitch - b.pitch)) {
    const first = latest.get(n.pitch)
    if (!n.grace && first && Math.abs(first.start - n.start) < 1e-8) {
      first.end = Math.max(first.end, n.end)
      first.velocity = Math.max(first.velocity, n.velocity)
      // One key shared by both staves may be struck by either hand.
      if (first.staff !== n.staff) first.staff = undefined
      if (first.staffHand !== n.staffHand) first.staffHand = undefined
      first.pinHand ??= n.pinHand
      if (n.choice && (!first.choice || (!first.pinned && n.pinned))) {
        first.choice = n.choice
        first.pinned = n.pinned
      }
      shared.set(n, first)
    } else {
      sorted.push(n)
      if (!n.grace) latest.set(n.pitch, n)
    }
  }
  const score = scoreFromNotes(
    name,
    map[0].bpm,
    sorted.map((n) => ({
      pitch: n.pitch,
      start: seconds(n.start),
      end: seconds(n.end),
      velocity: n.velocity,
    })),
  )
  const fingers: FingeringMap = {},
    pins: PinMap = {},
    staffHands: Notation['staffHands'] = {},
    ids = new Map<Attack, number>()
  sorted.forEach((n, i) => {
    ids.set(n, i)
    if (n.staff) score.notes[i].staff = n.staff
    if (n.staffHand) staffHands[i] = n.staffHand
    if (n.pinHand) pins[i] = { side: n.pinHand }
    if (n.choice) {
      fingers[i] = n.choice
      if (n.pinned) pins[i] = n.choice
    }
  })
  const unisons: Record<number, number> = {}
  for (const [other, first] of shared) {
    const id = ids.get(first)!
    ids.set(other, id)
    unisons[id] = (unisons[id] ?? 1) + 1
  }
  const noteIds = descendants(root, 'note')
    .filter((n) => one(n, 'pitch'))
    .map((n) => ids.get(indices.get(n)!) ?? -1)
  // Keep release and press at the same timestamp as two edges. A map
  // keyed just by time loses the lift on an immediate retake.
  for (const { name } of pedals) {
    let down: number | undefined
    const events = commands[name].sort((a, b) => a.quarter - b.quarter)
    const printed = new Set(events.filter((p) => !p.print).map((p) => p.quarter))
    const spans = []
    for (const [i, { quarter, kind, print }] of events.entries()) {
      const t = seconds(quarter)
      if (down != null && (kind === 'stop' || kind === 'change')) {
        if (t > down) spans.push({ start: down, end: t })
        down = undefined
        // A printed retake already covers the slightly earlier playback lift.
        const next = events[i + 1]
        const retake = next?.kind === 'change' && seconds(next.quarter) - t < pedalReference.up
        if (!printed.has(quarter) && !retake) print?.('stop')
      }
      if (down == null && ['start', 'change', 'resume'].includes(kind)) {
        down = t
        if (!printed.has(quarter)) print?.('start')
      }
    }
    if (down != null && seconds(barStart) > down) spans.push({ start: down, end: seconds(barStart) })
    score[name] = spans
  }
  if (shared.size) score.unisons = unisons
  score.notation = {
    xml: serialize(root),
    barQuarters,
    noteIds,
    fingers,
    pins,
    staffHands,
    labels: Object.fromEntries(sorted.map((n, i) => [i, n.label])),
  }
  score.tempos = map
  score.meter = meter
  score.meters = meters
  score.barNumbers = measures[0].map((m, i) => m.getAttribute('number') || String(i + 1))
  score.barStarts = barQuarters
  return score
}

export function markedXML(source: Notation, fingers: PinMap, display = false, pins: PinMap = fingers) {
  const root = parse(source.xml)
  const seen = new Set<number>()
  const notes = descendants(root, 'note').filter((n) => one(n, 'pitch'))
  const doc = root.ownerDocument!
  notes.forEach((n, index) => {
    const id = source.noteIds[index],
      f = fingers[id]
    if (id == null || id < 0) return
    if (display) {
      // A render-only color identifies each notehead including individual
      // chord tones. The overlay replaces it with the score palette.
      const color = '#' + (0x410000 + id).toString(16)
      n.setAttribute('color', color)
      one(n, 'notehead')?.setAttribute('color', color)
      return
    }
    for (const tech of descendants(n, 'technical')) {
      for (const child of Array.from(tech.childNodes)) {
        if (child.nodeName === 'fingering' || (child.nodeType === 8 && handComment.test(child.nodeValue ?? '')))
          tech.removeChild(child)
      }
    }
    if (!f || seen.has(id)) return
    seen.add(id)
    const ensure = (parent: XmlElement, tag: string) => {
      const found = children(parent, tag)[0]
      if (found) return found
      const el = doc.createElement(tag)
      parent.insertBefore(
        el,
        tag === 'notations'
          ? (children(parent).find((c) => ['lyric', 'play', 'listen'].includes(c.localName!)) ?? null)
          : null,
      )
      return el
    }
    const tech = ensure(ensure(n, 'notations'), 'technical')
    const mark = doc.createElement('fingering')
    mark.setAttribute('placement', f.side === 'left' ? 'below' : 'above')
    // Print every digit for other editors. Retain the hand and distinguish
    // suggestions from explicit constraints when the file is opened here.
    const pin = pins[id]
    const kind = !pin ? ' suggested' : !pin.finger ? ' only' : pin.overrideStaff ? ' override' : ''
    const hint = 'Keyform hand ' + (f.side === 'left' ? 'L' : 'R') + kind
    tech.appendChild(doc.createComment(hint))
    if (!f.finger) return
    mark.textContent = String(f.finger)
    tech.appendChild(mark)
    if (f.substitution) {
      const second = mark.cloneNode(false) as XmlElement
      second.setAttribute('substitution', 'yes')
      second.textContent = String(f.substitution)
      tech.appendChild(second)
    }
  })
  if (display) {
    moveToHands(root, source, pins)
    for (const tag of ['image', 'credit-image', 'link', 'print', 'fingering'])
      for (const el of descendants(root, tag)) el.parentNode?.removeChild(el)
  }
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + serialize(root)
}

export function handAssignedXML(score: Score, fingers: FingeringMap) {
  for (const n of score.notes) {
    if (!fingers[n.id])
      throw Error('Cannot split the score: a note has no computed hand assignment.')
  }
  const source = notationFor({
    ...score,
    notes: score.notes.map(n => ({ ...n, staff: undefined })),
  }, fingers)
  const root = parse(markedXML(source, fingers, false, {}))
  moveToHands(root, source, fingers)
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + serialize(root)
}

function moveToHands(root: XmlElement, source: Notation, hands: PinMap) {
  if (!Object.keys(hands).length) return
  const doc = root.ownerDocument!
  const pitched = descendants(root, 'note').filter(n => one(n, 'pitch'))
  pitched.forEach((note, index) => {
    const choice = hands[source.noteIds[index]]
    if (!choice) return
    let staff = children(note, 'staff')[0]
    if (!staff) {
      staff = doc.createElement('staff')
      note.insertBefore(staff, children(note).find(n =>
        ['beam', 'notations', 'lyric', 'play', 'listen'].includes(n.localName!)) ?? null)
    }
    staff.textContent = choice.side === 'right' ? '1' : '2'
  })
  for (const part of children(root, 'part')) {
    const measure = children(part, 'measure')[0]
    if (!measure) continue
    let attributes = children(measure, 'attributes')[0]
    if (!attributes) {
      attributes = doc.createElement('attributes')
      measure.insertBefore(attributes, measure.firstChild)
    }
    let staves = children(attributes, 'staves')[0]
    if (!staves) {
      staves = doc.createElement('staves')
      attributes.insertBefore(staves, children(attributes).find(n =>
        ['part-symbol', 'instruments', 'clef', 'staff-details', 'transpose', 'directive', 'measure-style'].includes(n.localName!)) ?? null)
    }
    staves.textContent = '2'
    for (const [number, sign, line] of [[1, 'G', 2], [2, 'F', 4]] as const) {
      const clefs = children(attributes, 'clef')
      const existing = clefs.find(c => Number(c.getAttribute('number') || 1) === number)
      if (existing) {
        existing.setAttribute('number', String(number))
        continue
      }
      const clef = doc.createElement('clef')
      clef.setAttribute('number', String(number))
      for (const [tag, value] of [['sign', sign], ['line', String(line)]]) {
        const element = doc.createElement(tag)
        element.textContent = value
        clef.appendChild(element)
      }
      attributes.insertBefore(clef, children(attributes).find(n =>
        ['staff-details', 'transpose', 'directive', 'measure-style'].includes(n.localName!)) ?? null)
    }
  }
}

// MIDI has no written staff. Reuse an existing layout when the fingering
// changes. Only fall back to pitch if the planner missed the attack.
export function midiStaff(n: Source, fingers: FingeringMap): 1 | 2 {
  if (n.staff) return n.staff
  const hand = fingers[n.id]?.side ?? (n.pitch < 60 ? 'left' : 'right')
  return hand === 'left' ? 2 : 1
}

function sustainDirections(score: Score, bars: number[], divisions: number[], staff: number, number = 1) {
  const directions = divisions.map(() => '')
  const id = number === 1 ? '' : ` number="${number}"`
  function direction(t: number, kind: 'start' | 'stop' | 'change' | 'lift') {
    const q = quarterAt(score, t)
    const bar = clamp(bars.findLastIndex(start => start <= q + 1e-8), 0, directions.length - 1)
    const offset = (Math.max(0, q - bars[bar]) * divisions[bar]).toFixed(8)
    // A retake prints once, but retains the separate playback lift.
    if (kind === 'lift') {
      directions[bar] += `<sound damper-pedal="no"><offset>${offset}</offset></sound>`
      return
    }
    directions[bar] += `<direction placement="below"><direction-type><pedal type="${kind}" line="yes" sign="${
      kind === 'start' ? 'yes' : 'no'
    }"${id}/></direction-type><offset sound="yes">${offset}</offset><staff>${staff}</staff>` +
      `<sound damper-pedal="${kind === 'stop' ? 'no' : 'yes'}"/></direction>`
  }
  const spans = score.pedal ?? []
  const retake = (i: number) =>
    i > 0 && i < spans.length && spans[i].start - spans[i - 1].end < pedalReference.up
  for (const [i, p] of spans.entries()) {
    direction(p.start, retake(i) ? 'change' : 'start')
    if (!retake(i + 1)) direction(p.end, 'stop')
    else if (spans[i + 1].start > p.end) direction(p.end, 'lift')
  }
  return directions
}

// Replace only the damper track. Keep voices, ties, dynamics, other pedals
// and the original divisions, which can change between measures.
function editedSustain(score: Score, source: Notation) {
  const root = parse(source.xml)
  const parts = children(root, 'part')
  for (const part of parts) {
    const sostenuto = new Set<string>()
    for (const mark of descendants(part, 'pedal')) {
      const number = mark.getAttribute('number') ?? '1'
      if (pedalCommand(mark, sostenuto)?.name === 'sostenuto' || sostenuto.has(number)) continue
      const group = mark.parentNode as XmlElement
      const direction = group.parentNode as XmlElement
      group.removeChild(mark)
      if (!children(group).length) direction.removeChild(group)
      if (!children(direction, 'direction-type').length) {
        for (const sound of children(direction, 'sound')) direction.parentNode!.insertBefore(sound, direction)
        direction.parentNode!.removeChild(direction)
      }
    }
    for (const sound of descendants(part, 'sound')) {
      if (!sound.hasAttribute('damper-pedal')) continue
      sound.removeAttribute('damper-pedal')
      if (!sound.attributes.length && children(sound).every(c => c.localName === 'offset'))
        sound.parentNode!.removeChild(sound)
    }
  }
  const part = parts[0]
  const bars = children(part, 'measure')
  let div = 1
  const anchors = bars.map(bar => children(bar).find(c => !['print', 'attributes'].includes(c.localName!)) ?? null)
  const divisions = bars.map((bar, i) => {
    let start = div
    for (const item of children(bar)) {
      if (item === anchors[i]) start = div
      if (item.localName === 'attributes' && value(item, 'divisions')) div = Number(value(item, 'divisions'))
    }
    return anchors[i] ? start : div
  })
  const staff = Number(value(part, 'staves')) === 2 ? 2 : 1
  const directions = sustainDirections(score, source.barQuarters, divisions, staff, damperNumber(part))
  for (const [i, xml] of directions.entries()) {
    if (!xml) continue
    for (const node of children(parse('<measure>' + xml + '</measure>')))
      bars[i].insertBefore(root.ownerDocument!.importNode(node, true), anchors[i])
  }
  return { ...source, xml: serialize(root) }
}

// Quantize only the engraved copy. The imported MIDI and its clock remain
// the source for every IK run. Split notes at bars and tie the fragments.
export function notationFor(score: Score, fingers: FingeringMap): Notation {
  if (score.notation) return score.pedalEdited ? editedSustain(score, score.notation) : score.notation
  const grid = 8
  const changes = (score.meters ?? []).map((m) => ({ ...m, tick: Math.round(m.quarter * grid) }))
  const initialMeter = changes.length ? [4, 4] : (score.meter ?? [4, 4])
  const precise = (t: number) => quarterAt(score, t) * grid
  const ticks = (t: number) => Math.round(precise(t))
  const idList: number[] = []
  const notes = score.notes.map((n) => {
    const start = ticks(n.start),
      end = Math.max(start + 1, ticks(n.end))
    const staff = midiStaff(n, fingers)
    return { id: n.id, pitch: n.pitch, start, end, staff, original: n }
  })
  // Remove short articulation gaps from the printed rhythm when the next
  // beat is close by. Do not extend through the next attack in this staff.
  const next = [Infinity, Infinity, Infinity],
    at = [Infinity, Infinity, Infinity]
  for (let i = notes.length - 1; i >= 0; i--) {
    const n = notes[i],
      s = n.staff
    if (n.start !== at[s]) {
      next[s] = at[s]
      at[s] = n.start
    }
    const length = n.end - n.start
    const beat = [4, 8, 12, 16, 24, 32].find((d) => d > length && length >= 0.86 * d)
    if (beat && n.start + beat <= next[s] && (n.start + beat) % 4 === 0) n.end = n.start + beat
  }
  const pedalEnd = precise(pedalsEnd(score))
  const lastTick = notes.reduce((end, n) => Math.max(end, n.end), pedalEnd - 1e-7)
  const boundaries = [0]
  const signatures: string[] = []
  let change = -1
  while (boundaries.at(-1)! < lastTick) {
    if (boundaries.length > 1200) throw Error('Choose a shorter excerpt to engrave.')
    const tick = boundaries.at(-1)!
    while (changes[change + 1]?.tick <= tick) change++
    const beats = changes[change]?.beats ?? initialMeter[0],
      unit = changes[change]?.unit ?? initialMeter[1]
    signatures.push('<time><beats>' + beats + '</beats><beat-type>' + unit + '</beat-type></time>')
    const next = Math.min(
      tick + Math.max(1, Math.round((beats * 4 * grid) / unit)),
      changes[change + 1]?.tick ?? Infinity,
    )
    if (!Number.isFinite(next)) throw Error('Invalid meter.')
    boundaries.push(next)
  }
  const count = signatures.length
  const barAt = (tick: number) =>
    Math.max(
      0,
      Math.min(
        count - 1,
        boundaries.findLastIndex((start) => start <= tick),
      ),
    )
  const keyAt = (tick: number) =>
    score.keys?.findLast((k) => k.quarter * grid <= tick) ?? { fifths: 0, minor: false }
  const spell = (n: (typeof notes)[number]) => {
    const names =
      keyAt(n.start).fifths < 0
        ? ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B']
        : ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
    return names[n.pitch % 12]
  }
  const labels = Object.fromEntries(notes.map((n) => [n.id, spell(n) + (Math.floor(n.pitch / 12) - 1)]))
  const amounts = [32, 24, 16, 12, 8, 6, 4, 3, 2, 1]
  function length(n: number) {
    const dotted = n === 3 || n === 6 || n === 12 || n === 24
    const type = Object.keys(units).find((k) => units[k] === n / grid / (dotted ? 1.5 : 1))
    return '<type>' + type + '</type>' + (dotted ? '<dot/>' : '')
  }
  // Keep simultaneous equal-length tones in one chord. Overlapping lines
  // with independent durations get separate MusicXML voices.
  const groups = new Map<string, typeof notes>()
  for (const n of notes) {
    const key = [n.staff, n.start, n.end].join('/')
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(n)
  }
  let xml =
    '<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">'
  const bars = Array.from({ length: count }, () => [] as (typeof notes)[])
  const directions = sustainDirections(score, boundaries.map(t => t / grid), bars.map(() => grid), 2)
  for (const { name, attribute } of pedals) {
    if (name === 'pedal') continue
    for (const p of score[name] ?? []) {
      for (const edge of ['start', 'end'] as const) {
        const tick = precise(p[edge])
        const measure = barAt(tick + 1e-8)
        const offset = Math.max(0, tick - boundaries[measure]).toFixed(8)
        directions[measure] += `<sound ${attribute}="${edge === 'start' ? 'yes' : 'no'}"><offset>${offset}</offset></sound>`
      }
    }
  }
  // Keep the voice number of a tied note stable across barlines, even
  // if another voice finishes or starts on the opposite staff.
  const lines = [[], [], []] as number[][]
  const lineOf = new Map<typeof notes, number>()
  for (const group of groups.values()) {
    const n = group[0]
    const staff = lines[n.staff]
    let line = staff.findIndex((end) => end <= n.start)
    if (line === -1) line = staff.length
    staff[line] = n.end
    lineOf.set(group, line)
    for (let i = barAt(n.start); i < count && boundaries[i] < n.end; i++) bars[i].push(group)
  }
  bars.forEach((batch, b) => {
    const from = boundaries[b],
      end = boundaries[b + 1],
      bar = end - from
    xml +=
      '<measure number="' +
      (score.barNumbers?.[b] ?? String(b + 1))
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;') +
      '">'
    const key = keyAt(from)
    const keyXML =
      '<key><fifths>' + key.fifths + '</fifths><mode>' + (key.minor ? 'minor' : 'major') + '</mode></key>'
    if (!b)
      xml +=
        '<attributes><divisions>' +
        grid +
        '</divisions>' +
        keyXML +
        signatures[b] +
        '<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes><sound tempo="' +
        (score.tempos?.[0]?.bpm ?? score.bpm) +
        '"/>'
    else {
      const previous = keyAt(boundaries[b - 1])
      const keyChange = key.fifths !== previous.fifths || key.minor !== previous.minor
      const meterChange = signatures[b] !== signatures[b - 1]
      if (keyChange || meterChange)
        xml += '<attributes>' + (keyChange ? keyXML : '') + (meterChange ? signatures[b] : '') + '</attributes>'
    }
    for (const ev of score.tempos ?? []) {
      if (ev.quarter === 0) continue
      const offset = ev.quarter * grid - from
      if (offset >= 0 && offset < bar)
        xml +=
          '<direction><direction-type><words> </words></direction-type><offset>' +
          offset.toFixed(8) +
          '</offset><sound tempo="' +
          ev.bpm +
          '"/></direction>'
    }
    xml += directions[b]
    let written = 0
    for (const staff of [1, 2]) {
      const voices = new Map<number, typeof batch>()
      for (const group of batch.filter((g) => g[0].staff === staff)) {
        const index = lineOf.get(group)!
        if (!voices.has(index)) voices.set(index, [])
        voices.get(index)!.push(group)
      }
      if (!voices.size) voices.set(0, [])
      for (const [index, line] of voices) {
        const voice = index + 1 + (staff === 2 ? Math.max(lines[1].length, 1) : 0)
        if (written++) xml += '<backup><duration>' + bar + '</duration></backup>'
        let pos = from
        const write = (until: number, group?: typeof notes) => {
          while (pos < until) {
            const d = amounts.find((k) => k <= until - pos)!
            const timing = '<duration>' + d + '</duration>'
            const detail = '<voice>' + voice + '</voice>' + length(d) + '<staff>' + staff + '</staff>'
            if (!group) xml += '<note><rest/>' + timing + detail + '</note>'
            else
              for (const [j, n] of group.entries()) {
                const step = spell(n)
                const ties = [...(n.start < pos ? ['stop'] : []), ...(n.end > pos + d ? ['start'] : [])]
                const tie = (tag: string) => ties.map((t) => '<' + tag + ' type="' + t + '"/>').join('')
                let performance = ' dynamics="' + (n.original.velocity / 0.9).toFixed(4) + '"'
                if (n.start === pos)
                  performance += ' attack="' + (precise(n.original.start) - pos).toFixed(8) + '"'
                if (n.end === pos + d)
                  performance += ' release="' + (precise(n.original.end) - n.end).toFixed(8) + '"'
                xml +=
                  '<note' +
                  performance +
                  '>' +
                  (j ? '<chord/>' : '') +
                  '<pitch><step>' +
                  step[0] +
                  '</step>' +
                  (step.length === 2 ? '<alter>' + (step[1] === '♭' ? -1 : 1) + '</alter>' : '') +
                  '<octave>' +
                  (Math.floor(n.pitch / 12) - 1) +
                  '</octave></pitch>' +
                  timing +
                  tie('tie') +
                  detail +
                  (ties.length ? '<notations>' + tie('tied') + '</notations>' : '') +
                  '</note>'
                idList.push(n.id)
              }
            pos += d
          }
        }
        for (const group of line) {
          write(Math.max(from, group[0].start))
          write(Math.min(end, group[0].end), group)
        }
        write(end)
      }
    }
    xml += '</measure>'
  })
  const staffHands = Object.fromEntries(notes.map((n) => [n.id, n.staff === 2 ? 'left' : 'right'] as const))
  const barQuarters = boundaries.map((t) => t / grid)
  return {
    xml: xml + '</part></score-partwise>',
    barQuarters,
    noteIds: idList,
    fingers: {},
    pins: {},
    staffHands,
    labels,
  }
}

// Index the written measures once. Page changes clone just the requested
// measures, carrying forward staff state without disturbing the original tree.
export function indexMeasures(source: Notation) {
  const root = parse(source.xml)
  let index = 0
  const parts = children(root, 'part').map((part) => {
    const state = new Map<string, XmlElement>()
    const sostenuto = new Set<string>()
    const bars = children(part, 'measure').map((measure) => {
      const inherited = new Map(state)
      const incoming = [...sostenuto]
      for (const mark of descendants(measure, 'pedal')) pedalCommand(mark, sostenuto)
      for (const attrs of children(measure, 'attributes')) {
        for (const node of children(attrs)) {
          if (
            ['divisions', 'key', 'time', 'staves', 'clef', 'staff-details', 'transpose'].includes(
              node.localName!,
            )
          )
            state.set(node.localName + '/' + (node.getAttribute('number') ?? '1'), node)
        }
      }
      const ids = descendants(measure, 'note')
        .filter((n) => one(n, 'pitch'))
        .map(() => source.noteIds[index++])
      return { measure, inherited, incoming, ids }
    })
    return { part, bars }
  })
  return (first: number, last: number, bpm: number, held: readonly (typeof pedals)[number][] = []): Notation => {
    const excerpt = root.cloneNode(false) as XmlElement
    const doc = root.ownerDocument!
    const noteIds: number[] = []
    for (const node of children(root)) if (node.localName !== 'part') excerpt.appendChild(node.cloneNode(true))
    for (const { part, bars } of parts) {
      const copy = part.cloneNode(false) as XmlElement
      excerpt.appendChild(copy)
      const slice = bars.slice(first, last + 1)
      for (const [i, { measure, ids, inherited, incoming }] of slice.entries()) {
        const bar = measure.cloneNode(true) as XmlElement
        copy.appendChild(bar)
        noteIds.push(...ids)
        if (i === 0 && first > 0) {
          const firstNode = children(bar).find((n) => n.localName !== 'print')
          const attrs = firstNode?.localName === 'attributes' ? firstNode : doc.createElement('attributes')
          if (attrs !== firstNode) bar.insertBefore(attrs, bar.firstChild)
          const order = [
            'divisions',
            'key',
            'time',
            'staves',
            'part-symbol',
            'instruments',
            'clef',
            'staff-details',
            'transpose',
          ]
          for (const node of inherited.values()) {
            if (
              children(attrs, node.localName!).some(
                (n) => (n.getAttribute('number') ?? '1') === (node.getAttribute('number') ?? '1'),
              )
            )
              continue
            const next = children(attrs).find(
              (n) => order.indexOf(n.localName!) > order.indexOf(node.localName!),
            )
            attrs.insertBefore(node.cloneNode(true), next ?? null)
          }
          const startPedal = (attribute: string, number?: string) => {
            const direction = doc.createElement('direction')
            const type = doc.createElement('direction-type')
            const mark = doc.createElement('pedal')
            mark.setAttribute('type', number ? 'sostenuto' : 'start')
            if (number) mark.setAttribute('number', number)
            mark.setAttribute('line', 'yes')
            type.appendChild(mark)
            direction.appendChild(type)
            const sound = doc.createElement('sound')
            sound.setAttribute(attribute, 'yes')
            direction.appendChild(sound)
            bar.insertBefore(direction, attrs.nextSibling)
          }
          const tempo = doc.createElement('sound')
          for (const { name, attribute } of held) {
            if (name === 'sostenuto' && incoming.length) {
              for (const number of incoming) startPedal(attribute, number)
            } else if (part === parts[0].part) {
              if (name === 'pedal') startPedal(attribute)
              else tempo.setAttribute(attribute, 'yes')
            }
          }
          if (part === parts[0].part) {
            tempo.setAttribute('tempo', String(bpm))
            bar.insertBefore(tempo, attrs.nextSibling)
          }
        }
      }
      // An incoming tied note becomes the opening attack of an isolated
      // passage. Keep internal ties, including those spanning multiple bars.
      const pending = new Map<string, XmlElement[]>()
      for (const note of descendants(copy, 'note')) {
        const key = ['staff', 'voice', 'step', 'alter', 'octave'].map((k) => value(note, k)).join('/')
        const ties = [...descendants(note, 'tie'), ...descendants(note, 'tied')]
        const ends = ties.filter((n) => n.getAttribute('type') === 'stop')
        if (ends.length && !pending.delete(key)) for (const tag of ends) tag.parentNode?.removeChild(tag)
        const starts = ties.filter((n) => n.getAttribute('type') === 'start')
        if (starts.length) pending.set(key, starts)
      }
      for (const tags of pending.values()) for (const tag of tags) tag.parentNode?.removeChild(tag)
    }
    const barQuarters = source.barQuarters.slice(first, last + 2).map((q) => q - source.barQuarters[first])
    const ids = new Set(noteIds)
    const subset = <T>(values: Record<number, T>) =>
      Object.fromEntries(Object.entries(values).filter(([id]) => ids.has(+id)))
    return {
      xml: serialize(excerpt),
      barQuarters,
      noteIds,
      labels: subset(source.labels),
      staffHands: subset(source.staffHands),
      fingers: subset(source.fingers),
      pins: subset(source.pins),
    }
  }
}
