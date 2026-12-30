import { keyFor, ON, strokeTime } from './keyboard.ts'
import { fingerChanges, clearanceTime, groupAttacks, legatoCost, spanLimit, transferCost } from './transfer.ts'
import { scaleRun, scaleStep } from './scale.ts'
import { neutralX, postureCost, pressTarget, solveDigit } from './reach.ts'
import { clamp, pitchName, handOnly, requiredHand, sides, sign } from './types.ts'
import type { Point, Choice, PinMap, Fingering, FingeringMap, Source, Side, Settings, Wrist, PedalSpan } from './types.ts'

export interface Anchor extends Wrist { time: number }
export interface Plan {
  anchors: Record<Side, Anchor[]>
  assignments: Fingering[]
  effort: number
  travel: number
}

export function fingeringSignature(proposal: Plan) {
  return proposal.assignments.map(n => n.id + ':' + n.side + ':' + n.finger +
    (n.substitution ? '-' + n.substitution : '')).join(',')
}

function supportAt(n: Fingering, time: number) {
  return n.substitution && n.finger !== n.substitution && time >= (n.start + n.end) / 2
    ? { ...n, finger: n.substitution } : n
}

interface Placement {
  note: Source
  finger: number
  substitution?: number
  target?: Point // locked for an already sounding note
}
type State = {
  time: number
  cost: number
  transfer: number
  travel: number
  wrists: Partial<Record<Side, Anchor>>
  held: Fingering[]
  added: Fingering[]
  contacts: (Fingering | undefined)[]
  line: Partial<Record<Side, Fingering[]>>
  scaleDigits?: number[]
  releases?: { id: number; end: number }[]
  previous?: State
  signature?: string
}
type Proposal = { anchor: Anchor; cost: number; travel: number; additions: Fingering[] }
const slotFor = (n: Pick<Fingering,'side'|'finger'>) => n.side === 'left' ? 5 - n.finger : 4 + n.finger

// Choose a small set of possible wrist positions, then actually solve
// the joints at each one. Commit the pad locations for the entire hold.
function fitHand(placements: Placement[], side: Side, previous: Anchor | undefined,
  time: number, settings: Settings): Proposal {
  const scale = settings.scale
  let center = 0, sharps = 0, blackThumb = false, preference = 0
  for (const { note, finger } of placements) {
    const k = keyFor(note.pitch)!
    center += k.x - neutralX(side, finger, scale)
    if (k.black) {
      sharps++
      if (finger === 1) blackThumb = true
    }
    const register = Math.max(0, -sign(side) * (note.pitch - 60) - 2)
    preference += .009 * register * register + (k.black && (finger === 1 || finger === 5) ? .85 : 0)
    preference += [0, .1, 0, .03, .12, .17][finger]
  }
  // A pair of long fingers cannot fan out like an opposed thumb.
  for (const [i,a] of placements.entries()) for (let j=i+1;j<placements.length;j++) {
    const b=placements[j]
    const span=Math.abs(keyFor(a.note.pitch)!.x-keyFor(b.note.pitch)!.x)/scale
    const step=Math.abs(a.finger-b.finger)
    const limit=spanLimit(a.finger,b.finger)
    preference+=Math.min(70, Math.max(0,span-limit)**2/18)
    if(Math.min(a.finger,b.finger)>1) {
      const bothSharp=keyFor(a.note.pitch)!.black && keyFor(b.note.pitch)!.black
      const spread=step===3 ? 91 : step===2 ? 68 : 43
      preference+=Math.min(160,Math.max(0,span-spread)**2/(bothSharp?3:7))
    }
  }
  center /= placements.length
  const depth = blackThumb ? -35 : 15 - 33 * sharps / placements.length
  const z = depth + 42 * (scale - 1)
  let best: Proposal | undefined
  function evaluate(x: number, z: number) {
    const anchor = { x, z, time }
    const travel = previous ? Math.hypot(previous.x - x, previous.z - z) : 0
    // Penalize quick wrist jumps more strongly than the same change
    // of position across a rest. Actual accelerations are checked in replay.
    const available = previous ? Math.min(time - previous.time, 1.4) : 1.4
    const transition = travel ** 2 / (28 + 56 * available) ** 2
    let cost = preference + transition + .001 * (z - depth) ** 2
    const additions: Fingering[] = []
    for (const { finger, note, target, substitution } of placements) {
      const k = keyFor(note.pitch)!
      const point = target ?? pressTarget(anchor, side, finger, k, scale, settings.manoLengths)
      const pose = solveDigit(anchor, side, finger, point, scale, settings.manoLengths)
      const offset = (point.x - x - neutralX(side, finger, scale)) / (24 * scale)
      cost += Math.min(120, postureCost(pose, finger)) + offset ** 2 * .7
      if (best && cost >= best.cost) return
      if (!target) additions.push({ ...note, side, finger, target: point, ...(substitution && { substitution }) })
    }
    best = { anchor, cost, travel, additions }
  }
  evaluate(center, z)
  if (previous) {
    evaluate(previous.x, previous.z)
    evaluate((previous.x + center * 2) / 3, z)
  }
  if (placements.length > 1 || best!.cost > 1.2) {
    for (const shift of [-12, -6, 0, 6, 12]) {
      evaluate(center + shift, z - 11)
      if (placements.length > 1) evaluate(center + shift, z - 22)
      if (shift) evaluate(center + shift, z)
    }
  }
  // For an impossible chord, still look for a wrist that can sound
  // a subset of the notes, even if it is far from the chord centroid.
  if (best!.cost >= 120 && placements.length > 1) {
    for (const { note, finger } of placements) {
      const k = keyFor(note.pitch)!
      evaluate(k.x - neutralX(side, finger, scale), k.black ? -20 : 15)
    }
  }
  return best!
}

const choices = new Map<string, number[][]>()
function combinations(slots: number[], count: number) {
  const key = slots.join('') + '-' + count
  if (choices.has(key)) return choices.get(key)!
  const result: number[][] = []
  function add(sequence: number[], start: number) {
    if (sequence.length === count) result.push(sequence)
    else for (let i = start; i <= slots.length - count + sequence.length; i++) {
      add([...sequence, slots[i]], i + 1)
    }
  }
  add([], 0)
  choices.set(key, result)
  return result
}

type Review = (proposal: Plan, reference: Plan, first: number, last: number) => boolean
export class FingeringError extends Error {
  time: number
  constructor(message: string, time: number) {
    super(message)
    this.time = time
  }
}
class NoPath extends FingeringError {}

// Fit wrist anchors to the supplied digits in one pass. Keep the written
// holds for the motion model, including notes that span a later chord.
export function referencePlan(notes: Source[], settings: Settings, fingers: FingeringMap): Plan {
  const anchors: Plan['anchors'] = { left: [], right: [] }
  const assignments: Fingering[] = []
  let held: Fingering[] = []
  let travel = 0, effort = 0
  for (const n of notes) {
    if (!keyFor(n.pitch)) throw new FingeringError('Note outside the 88 keys.', n.start)
  }
  for (const group of groupAttacks(notes)) {
    const time = group[0].start
    const slots = new Set(group.map(n => slotFor(fingers[n.id])))
    if (slots.size !== group.length) throw new FingeringError('Two notes need the same finger.', time)
    held = held.map(h => supportAt(h, time))
      .filter(h => h.end > time + .010 && !slots.has(slotFor(h)) && !group.some(n => n.pitch === h.pitch))
    for (const side of sides) {
      const incoming = group.filter(n => fingers[n.id].side === side)
      if (!incoming.length) continue
      const placements: Placement[] = held.filter(h => h.side === side)
        .map(h => ({ note: h, target: h.target, finger: h.finger }))
      for (const n of incoming) {
        const { finger, substitution, overrideStaff } = fingers[n.id]
        const hand = requiredHand(n, settings)
        const note = overrideStaff || (hand && hand !== side) ? { ...n, handPin: side } : n
        placements.push({ note, finger, substitution })
      }
      const fit = fitHand(placements, side, anchors[side].at(-1), time, settings)
      anchors[side].push(fit.anchor)
      assignments.push(...fit.additions)
      held.push(...fit.additions)
      travel += fit.travel
      effort += fit.cost
    }
  }
  assignments.sort((a, b) => a.start - b.start || a.pitch - b.pitch)
  return { assignments, anchors, travel, effort }
}

// A key that releases at an onset still occupies space during the next
// downstroke. Price the time the hand would have to release it early.
function releaseCost(from: Fingering, incoming: Fingering[]) {
  let lost = 0
  for (const to of incoming) {
    if (from.side !== to.side) continue
    const lead = clearanceTime(from, to)
    if (lead) lost = Math.max(lost, from.end - (to.start - ON * strokeTime(to.velocity) - lead))
  }
  return Math.min(80, lost * 500)
}

// Beam search over the onset groups. Slots are ordered from left little
// finger through right little finger. Held fingers stay on their own keys.
export function plan(notes: Source[], settings: Settings, pedal: PedalSpan[] = [], review?: Review,
  pins?: PinMap, unisons?: Record<number, number>): Plan {
  let path: State[]
  try {
    path = searchPlans(notes, settings, pedal, 14, false, pins, true, unisons)[0]
  } catch (e) {
    // Either beam can prune all continuations of a later pin.
    if (!(e instanceof NoPath) || !review) throw e
    return reconstruct(searchPlans(notes, settings, pedal, 14, false, pins, false)[0])
  }
  const proposal = reconstruct(path)
  if (!review || notes.every(n => pins?.[n.id]?.finger)) return proposal

  // The cheap reach estimate can simply move a burst to a different
  // finger. Replay the changed passages against the original beam.
  let prior: State[]
  try {
    prior = searchPlans(notes, settings, pedal, 14, false, pins, false)[0]
  } catch (e) {
    if (!(e instanceof NoPath)) throw e
    return proposal
  }
  const reference = reconstruct(prior)
  if (proposal.assignments.length !== reference.assignments.length)
    return proposal.assignments.length > reference.assignments.length ? proposal : reference
  if (proposal.assignments.length !== notes.length) return proposal

  const blocks: { begin: number; end: number }[] = []
  const key = (s: State) => JSON.stringify([s.wrists, s.held, s.releases])
  for (let i = 0; i < path.length; i++) {
    if (key(path[i]) === key(prior[i])) continue
    const last = blocks.at(-1)
    // Keep nearby changes, and all changes to the same hold, together.
    if (!last || (last.end < i && path[i].time - path[last.end - 1].time > 1.2))
      blocks.push({ begin: i, end: i + 1 })
    else last.end = i + 1
  }
  for (const { begin, end } of blocks) {
    if (!review(proposal, reference, path[begin].time, path[end - 1].time))
      for (let i = begin; i < end; i++) path[i] = prior[i]
  }
  return blocks.length ? reconstruct(path) : proposal
}

export function alternativePlans(notes: Source[], settings: Settings, pedal: PedalSpan[] = [], beamWidth = 28,
  pins?: PinMap, unisons?: Record<number, number>): Plan[] {
  if (!Number.isSafeInteger(beamWidth) || beamWidth < 1)
    throw Error('Search width must be a positive whole number.')
  try {
    return searchPlans(notes, settings, pedal, beamWidth, true, pins, true, unisons).map(reconstruct)
  } catch (e) {
    // A pin can be reachable in the ordinary beam but pruned in this one.
    if (e instanceof NoPath) return []
    throw e
  }
}

export function pinnedPlan(notes: Source[], settings: Settings, pedal: PedalSpan[], pins: PinMap) {
  return plan(notes, settings, pedal, undefined, pins)
}

function validatePins(notes: Source[], settings: Settings, pins: PinMap) {
  for (const n of notes) {
    const f = pins[n.id]
    if (!f) continue
    if (!['left','right'].includes(f.side) || (f.finger !== undefined && (!Number.isInteger(f.finger) || f.finger < 1 || f.finger > 5)))
      throw Error('Use a hand and a finger between 1 and 5.')
    if (f.substitution !== undefined && (!f.finger || !Number.isInteger(f.substitution) ||
        f.substitution < 1 || f.substitution > 5 || f.substitution === f.finger))
      throw new FingeringError('A substitution needs two different fingers between 1 and 5.', n.start)
    if (settings.mode !== 'both' && f.side !== settings.mode)
      throw Error('This fingering uses a hand excluded by Model settings.')
    const side = requiredHand(n, settings)
    if (side && side !== f.side)
      throw new FingeringError(pitchName(n.pitch) + ' requires the ' + side +
        ' hand. Unpin the note or turn off the staff lock.', n.start)
    if (!keyFor(n.pitch)) throw Error('A pinned note falls outside the 88 keys.')
  }
}

function searchPlans(notes: Source[], settings: Settings, pedal: PedalSpan[], beamWidth: number, distinct: boolean,
  pins?: PinMap, predict = true, unisons?: Record<number, number>): State[][] {
  if (pins) {
    // Hand pins can cross a staff without unlocking any other notes.
    notes = notes.map(n => {
      const handPin = handOnly(pins[n.id])
      return handPin ? { ...n, handPin } : n
    })
    validatePins(notes, settings, pins)
  }
  const run = scaleRun(notes, settings)
  const groups = groupAttacks(notes)
  const slots = Array.from({ length: 10 }, (_, i) => i)
    .filter(i => settings.mode === 'both' || (i < 5 ? 'left' : 'right') === settings.mode)
  let beam: State[] = [{ time: 0, cost: 0, transfer: 0, travel: 0, wrists: {}, held: [], added: [], contacts: [], line: {} }]
  // Keep more approach paths available where one key must cover more
  // than one voice. The ordinary beam remains the replay reference.
  const shared = unisons ? notes.filter(n => unisons[n.id]) : []
  // With the hands fixed, a shared voice cannot be handed across the
  // keyboard. Include the other tones of that chord in the release check.
  const lock = settings.mode === 'both' && settings.lockStaffHands !== false
  const sharedChords = lock && shared.length
    ? new Set(groups.filter(g => g.some(n => unisons![n.id])).flatMap(g => g.map(n => n.id))) : undefined
  let at = 0
  for (const group of groups) {
    const time = group[0].start
    while (at < shared.length && shared[at].end + .35 < time) at++
    const width = !distinct && at < shared.length && shared[at].start - time <= 1 ? Math.max(96, beamWidth) : beamWidth
    const byStaff = settings.mode === 'both' && group.every(n => requiredHand(n, settings))
    const next: State[] = []
    if (pins) {
      const voices = group.flatMap(n => pins[n.id]?.finger ? [slotFor(pins[n.id] as Choice)] : [])
      if (new Set(voices).size !== voices.length)
        throw new FingeringError('Two notes need the same finger.', time)
    }
    const incoming = [...new Map(group.map(n => [n.pitch, n])).values()]
      .sort((a, b) => b.velocity - a.velocity)
    const damper = pedal.find(p => p.start < time - .05 && p.end >= time)
    for (const [prefix, previous] of beam.entries()) {
      const ending = sharedChords && previous.held.filter(n => sharedChords.has(n.id) &&
        n.end <= time + .010 && n.end > time - .12 && (!damper || n.end > damper.end))
      const ringing = previous.held.filter(n => n.end > time + .010 && !incoming.some(m => m.pitch === n.pitch))
        .map(n => supportAt(n, time))
      // If the pedal will sustain these notes to their intended ends,
      // also evaluate releasing them to free the wrist for the next attack.
      const options = [ringing]
      if (damper) {
        const required = ringing.filter(n => n.end > damper.end + .002 || time - n.start < .1)
        if (required.length < ringing.length) options.push(required)
      }
      // When a held chord would make incoming notes impossible, allow
      // shortening it at a substantially higher cost than a pedaled lift.
      if (ringing.length && ringing.every(n => time - n.start > .09)) {
        if (sides.every(side => ringing.some(n => n.side === side))) {
          for (const side of sides) {
            const keep = ringing.filter(n => n.side === side)
            if (!options.some(o => o.length === keep.length && keep.every(n => o.includes(n))))
              options.push(keep)
          }
        }
        if (!options.some(o => !o.length)) options.push([])
      }
      for (const held of options) {
        if (ringing.some(n => n.substitution && !held.includes(n))) continue
        const releases = ringing.filter(n => !held.includes(n)).map(n => ({
          id: n.id, end: Math.max(n.start + .04, (damper?.start ?? 0) + .005, time - .14),
          penalty: damper && n.end <= damper.end + .002 ? 10 : 22 + Math.min(8, (n.end - time) * 5),
        }))
        const available = slots.filter(s => !held.some(h => slotFor(h) === s))
        const cache = new Map<string, Proposal>()
        let count = Math.min(available.length, incoming.length)
        const originalSize = next.length
        // If every ordering is blocked by holds, defer the quietest attack.
        while (next.length === originalSize && count >= (pins ? group.length : 0)) {
          // Keep finger order within each hand. A lower-staff note may
          // be pitched above an upper-staff note in a crossing passage.
          const batch = incoming.slice(0, count).sort((a, b) =>
            (byStaff ? Number(requiredHand(a, settings) === 'right') - Number(requiredHand(b, settings) === 'right') : 0) || a.pitch - b.pitch)
          for (const choice of combinations(available, count)) {
            if (pins && choice.some((slot,i) => pins[batch[i].id]?.finger && slotFor(pins[batch[i].id] as Choice) !== slot)) continue
            if (choice.some((slot, i) => {
              const hand = requiredHand(batch[i], settings)
              return hand && hand !== (slot < 5 ? 'left' : 'right')
            })) continue
            if (choice.some((s, i) => held.some(h =>
              !(byStaff && h.side !== requiredHand(batch[i], settings)) &&
              (h.pitch - batch[i].pitch) * (slotFor(h) - s) < 0))) continue
            const wrists = { ...previous.wrists }
            const line = { ...previous.line }
            // Dropping an attack should cost more than releasing five
            // notes early (up to 30 each) plus moving to the new key.
            let cost = previous.cost + 200 * (incoming.length - count) + releases.reduce((sum, r) => sum + r.penalty, 0)
            let travel = previous.travel, transfer = 0
            const added: Fingering[] = []
            for (const side of sides) {
              const hand = choice.map((s, i) => ({ slot: s, note: batch[i] }))
                .filter(p => (p.slot < 5 ? 'left' : 'right') === side)
              if (!hand.length) continue
              const key = hand.map(p => p.slot + '.' + p.note.id).join('-')
              let proposal = cache.get(key)
              if (!proposal) {
                const placements: Placement[] = held.filter(h => h.side === side)
                  .map(h => ({ note: h, target: h.target, finger: h.finger }))
                for (const { slot, note } of hand) {
                  const finger = slot < 5 ? 5 - slot : slot - 4
                  placements.push({ note, finger, substitution: pins?.[note.id]?.substitution })
                }
                proposal = fitHand(placements, side, wrists[side], time, settings)
                cache.set(key, proposal)
              }
              wrists[side] = proposal.anchor
              cost += proposal.cost
              travel += proposal.travel
              const prior = previous.line[side]?.map(n => supportAt(n, time))
              const chord = proposal.additions
              if (prior) {
                if (prior.length === 1 && chord.length === 1) cost += legatoCost(prior[0], chord[0])
                cost += 2.4 * fingerChanges(prior, chord, settings.scale)
              }
              line[side] = chord
              for (const n of proposal.additions) {
                const from = previous.contacts[slotFor(n)]
                if (predict && from) transfer += transferCost(from, n, distinct)
                // Give a finger room to lift, especially on legato passages.
                const repeat = previous.added.find(h => h.side === n.side && supportAt(h, time).finger === n.finger)
                if (repeat && repeat.pitch !== n.pitch) {
                  cost += 2.4 * clamp(1 - (time - repeat.end) / .16, 0, 1)
                  if (time - repeat.start < .085) cost += 18
                  const shift=Math.abs(n.target.x-repeat.target.x)
                  const needed=.09+Math.sqrt(shift*.00018)
                  cost+=Math.min(80,Math.max(0,needed-(time-repeat.start))**2*5500)
                }
                for(const prev of previous.added) {
                  if(prev.side===n.side && time-prev.start<.088 &&
                    (n.pitch-prev.pitch)*(n.finger-prev.finger)*sign(n.side)<0)cost+=42
                }
                added.push(n)
              }
            }
            if (ending) for (const from of ending) cost += releaseCost(from, added)
            // For a connected melodic line a reversal of finger order
            // generally requires passing the thumb under the other fingers.
            // Reaching across with two long fingers incurs a larger cost.
            if (previous.added.length === 1 && added.length === 1) {
              const a = supportAt(previous.added[0], time), b = added[0]
              const connected = clamp(1 - (b.start - a.end) / .2, 0, 1)
              if (a.side !== b.side) {
                if (Math.abs(b.pitch - a.pitch) < 6) cost += 1.1 * connected
              } else if ((b.pitch - a.pitch) * (b.finger - a.finger) * sign(b.side) < 0) {
                const thumb = Math.min(a.finger, b.finger) === 1
                const over = Math.max(a.finger, b.finger)
                cost += (thumb ? .22 + .8 * (over - 3) ** 2 : 4) * connected
              }
              // Prefer a continuous, direction-matched scale hand: ascending
              // passages use ascending finger numbers on the right (and the
              // mirror-image order on the left). This avoids implausible
              // direction reversals between adjacent scale tones.
              if (a.side === b.side) {
                const pitchDirection = Math.sign(b.pitch - a.pitch)
                const fingerDirection = Math.sign(b.finger - a.finger)
                const localDirection = pitchDirection * sign(b.side) * fingerDirection
                if (pitchDirection && localDirection < 0) {
                  cost += 1.2 * connected
                }
              }
            }
            if (wrists.left && wrists.right) {
              const gap = (wrists.right.x - wrists.left.x) / settings.scale
              cost += Math.max(0, 94 - gap) ** 2 / 82
              // An idle hand can move aside. Two hands holding keys need
              // clearance for their opposed thumbs at the same time.
              if (gap < 140 && sides.every(side => added.some(n => n.side === side) ||
                held.some(n => n.side === side) || previous.added.some(n => n.side === side && n.end > time - .1))) {
                cost += (140 - gap) ** 2 / 160
              }
            }
            // Each retained prefix is already unique. Its index identifies
            // the complete path without copying an ever-growing string.
            const signature = distinct ? prefix + ';' +
              added.map(n => n.id + ':' + slotFor(n)).join(',') : undefined
            const scaleDigits = run ? previous.scaleDigits?.slice() ?? [] : undefined
            if (run && scaleDigits && added.length)
              cost += 4 * scaleStep(run, previous.added[0], added[0], scaleDigits)
            const contacts = previous.contacts.slice()
            for (const n of added) contacts[slotFor(n)] = n
            next.push({ time, wrists, cost: cost + transfer, transfer, travel, held: [...held, ...added],
              added, previous, releases, signature, contacts, line, scaleDigits })
          }
          count--
        }
      }
    }
    if (!next.length) throw new NoPath('No compatible finger order or release.', time)
    next.sort((a, b) => a.cost - b.cost)
    beam = []
    const seen = new Set<string>()
    for (const state of next) {
      const signature = distinct ? state.signature! : sides.map(side => Math.round((state.wrists[side]?.x ?? -9999) / 6)).join('/') +
        ':' + state.held.map(slotFor).join('')
      if (!seen.has(signature)) {
        seen.add(signature)
        beam.push(state)
        if (beam.length === width) break
      }
    }
  }
  return (distinct ? beam : beam.slice(0, 1)).map(best => {
    const path: State[] = []
    for (let state: State | undefined = best; state?.previous; state = state.previous) path.push(state)
    return path.reverse()
  })
}

function reconstruct(path: State[]): Plan {
  const anchors: Record<Side, Anchor[]> = { left: [], right: [] }
  const assignments: Fingering[] = []
  const ends = new Map<number, number>()
  let effort = 0, travel = 0
  for (let i = path.length - 1; i >= 0; i--) {
    const state = path[i], prev = state.previous!
    effort += state.cost - prev.cost - state.transfer
    travel += state.travel - prev.travel
    for (const n of state.releases ?? []) ends.set(n.id, n.end)
    for (const n of state.added) assignments.push({ ...n, end: ends.get(n.id) ?? n.end })
    for (const side of sides) {
      const anchor = state.wrists[side]
      if (anchor && anchor !== prev.wrists[side]) anchors[side].push(anchor)
    }
  }
  for (const side of sides) anchors[side].reverse()
  assignments.sort((a, b) => a.start - b.start || a.pitch - b.pitch)
  // Reprice the selected reaches across any joins between the two paths.
  const contacts: Fingering[] = []
  for (const n of assignments) {
    const slot = slotFor(n), from = contacts[slot]
    if (from) effort += transferCost(from, n)
    contacts[slot] = n
  }
  return { assignments, anchors, travel, effort }
}
