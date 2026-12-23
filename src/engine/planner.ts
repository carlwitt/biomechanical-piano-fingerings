import { keyFor } from './keyboard.ts'
import { neutralX, postureCost, pressTarget, solveDigit } from './reach.ts'
import { clamp, sides, sign } from './types.ts'
import type { Point, Fingering, Source, Side, Settings, Wrist, PedalSpan } from './types.ts'

export interface Anchor extends Wrist { time: number }
export interface Plan {
  anchors: Record<Side, Anchor[]>
  assignments: Fingering[]
  effort: number
  travel: number
}

interface Placement {
  note: Source
  finger: number
  target?: Point // locked for an already sounding note
}
type State = {
  cost: number
  travel: number
  wrists: Partial<Record<Side, Anchor>>
  held: Fingering[]
  added: Fingering[]
  releases?: { id: number; end: number }[]
  previous?: State
  signature?: string
}
type Proposal = { anchor: Anchor; cost: number; travel: number; additions: Fingering[] }
const slotFor = (n: Fingering) => n.side === 'left' ? 5 - n.finger : 4 + n.finger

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
    const limit=Math.min(a.finger,b.finger)===1 ? 80+21*step : 24+18*step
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
    let cost = preference + .001 * (z - depth) ** 2
    const additions: Fingering[] = []
    for (const { finger, note, target } of placements) {
      const k = keyFor(note.pitch)!
      const point = target ?? pressTarget(anchor, side, finger, k, scale)
      const pose = solveDigit(anchor, side, finger, point, scale)
      const offset = (point.x - x - neutralX(side, finger, scale)) / (24 * scale)
      cost += Math.min(120, postureCost(pose, finger)) + offset ** 2 * .7
      if (best && cost >= best.cost) return
      if (!target) additions.push({ ...note, side, finger, target: point })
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

// Beam search over the onset groups. Slots are ordered from left little
// finger through right little finger. Held fingers stay on their own keys.
export function plan(notes: Source[], settings: Settings, pedal: PedalSpan[] = []): Plan {
  return searchPlans(notes, settings, pedal, 14, false)[0]
}

export function alternativePlans(notes: Source[], settings: Settings, pedal: PedalSpan[] = [], beamWidth = 28): Plan[] {
  if (!Number.isSafeInteger(beamWidth) || beamWidth < 1)
    throw Error('Search width must be a positive whole number.')
  return searchPlans(notes, settings, pedal, beamWidth, true)
}

function searchPlans(notes: Source[], settings: Settings, pedal: PedalSpan[], beamWidth: number, distinct: boolean): Plan[] {
  const groups: Source[][] = []
  for (const n of notes) {
    if (!keyFor(n.pitch)) continue
    const group = groups.at(-1)
    if (!group || n.start - group[0].start > .012) groups.push([n])
    else group.push(n)
  }
  const slots = Array.from({ length: 10 }, (_, i) => i)
    .filter(i => settings.mode === 'both' || (i < 5 ? 'left' : 'right') === settings.mode)
  let beam: State[] = [{ cost: 0, travel: 0, wrists: {}, held: [], added: [] }]
  for (const group of groups) {
    const time = group[0].start
    const next: State[] = []
    const incoming = [...new Map(group.map(n => [n.pitch, n])).values()]
      .sort((a, b) => b.velocity - a.velocity)
    const damper = pedal.find(p => p.start < time - .05 && p.end >= time)
    for (const previous of beam) {
      const ringing = previous.held.filter(n => n.end > time + .010 && !incoming.some(m => m.pitch === n.pitch))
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
        const releases = ringing.filter(n => !held.includes(n)).map(n => ({
          id: n.id, end: Math.max(n.start + .04, (damper?.start ?? 0) + .005, time - .14),
          penalty: damper && n.end <= damper.end + .002 ? 10 : 22 + Math.min(8, (n.end - time) * 5),
        }))
        const available = slots.filter(s => !held.some(h => slotFor(h) === s))
        const cache = new Map<string, Proposal>()
        let count = Math.min(available.length, incoming.length)
        const originalSize = next.length
        // If every ordering is blocked by holds, defer the quietest attack.
        while (next.length === originalSize && count >= 0) {
          const batch = incoming.slice(0, count).sort((a, b) => a.pitch - b.pitch)
          for (const choice of combinations(available, count)) {
            if (choice.some((s, i) => held.some(h => (h.pitch - batch[i].pitch) * (slotFor(h) - s) < 0))) continue
            const wrists = { ...previous.wrists }
            // Dropping an attack should cost more than releasing five
            // notes early (up to 30 each) plus moving to the new key.
            let cost = previous.cost + 200 * (incoming.length - count) + releases.reduce((sum, r) => sum + r.penalty, 0)
            let travel = previous.travel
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
                  placements.push({ note, finger })
                }
                proposal = fitHand(placements, side, wrists[side], time, settings)
                cache.set(key, proposal)
              }
              wrists[side] = proposal.anchor
              cost += proposal.cost
              travel += proposal.travel
              for (const n of proposal.additions) {
                // Give a finger room to lift, especially on legato passages.
                const repeat = previous.added.find(h => h.side === n.side && h.finger === n.finger)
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
            // For a connected melodic line a reversal of finger order
            // generally requires passing the thumb under the other fingers.
            // Reaching across with two long fingers incurs a larger cost.
            if (previous.added.length === 1 && added.length === 1) {
              const a = previous.added[0], b = added[0]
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
            const signature = distinct ? (previous.signature ?? '') + ';' +
              added.map(n => n.id + ':' + slotFor(n)).join(',') : undefined
            next.push({ wrists, cost, travel, held: [...held, ...added], added, previous, releases, signature })
          }
          count--
        }
      }
    }
    next.sort((a, b) => a.cost - b.cost)
    beam = []
    const seen = new Set<string>()
    for (const state of next) {
      const signature = distinct ? state.signature! : sides.map(side => Math.round((state.wrists[side]?.x ?? -9999) / 6)).join('/') +
        ':' + state.held.map(slotFor).join('')
      if (!seen.has(signature)) {
        seen.add(signature)
        beam.push(state)
        if (beam.length === beamWidth) break
      }
    }
  }
  return (distinct ? beam : beam.slice(0, 1)).map(reconstruct)
}

function reconstruct(best: State): Plan {
  const anchors: Record<Side, Anchor[]> = { left: [], right: [] }
  const assignments: Fingering[] = []
  const ends = new Map<number, number>()
  for (let state: State | undefined = best; state?.previous; state = state.previous) {
    for (const n of state.releases ?? []) ends.set(n.id, n.end)
    for (const n of state.added) assignments.push({ ...n, end: ends.get(n.id) ?? n.end })
    for (const side of sides) {
      const anchor = state.wrists[side]
      if (anchor && anchor !== state.previous.wrists[side]) anchors[side].push(anchor)
    }
  }
  for (const side of sides) anchors[side].reverse()
  return { assignments: assignments.sort((a, b) => a.start - b.start || a.pitch - b.pitch), anchors,
    travel: best.travel, effort: best.cost }
}
