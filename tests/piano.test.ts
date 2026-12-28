import assert from 'node:assert/strict'
import test from 'node:test'
import { assess } from '../src/engine/assessment.ts'
import { collisions, keyBodiesOf } from '../src/engine/collisions.ts'
import { examples, pedalStudy } from '../src/engine/examples.ts'
import { capsuleContacts, keyFor, keys, Keyboard, SHARP_FLAT_FRONT, SHARP_FRONT, surfaceHeightAt, travelAt, type ContactRegion } from '../src/engine/keyboard.ts'
import { ContactAudit } from '../src/engine/contact-audit.ts'
import { contactLoads } from '../src/engine/contact.ts'
import { limits, rad, Rig } from '../src/engine/hand.ts'
import { validate } from '../src/engine/validation.ts'
import { contactRegion, padsOf, poseAt } from '../src/engine/motion.ts'
import { scoreFromNotes } from '../src/engine/midi.ts'
import { defaults, smooth, type Fingering } from '../src/engine/types.ts'
import { HZ, simulate, solve } from '../src/engine/simulate.ts'

test('every natural and sharp strikes once from pad travel, then releases', () => {
  const board = new Keyboard()
  for (let frame = 0; frame <= HZ; frame++) {
    const t = frame / HZ
    const depth = Math.max(0, Math.min(.98, (t - .1) / .04, (.5 - t) / .024))
    board.step(keys.map(k => {
      const z = k.front - 15
      return { side: 'right', finger: 2, radius: 8, point: { x: k.x, y: k.top + 8 - depth * travelAt(k, z), z } }
    }), t, 1 / HZ)
  }
  assert.deepEqual(board.strikes.map(h => h.pitch), keys.map(k => k.pitch))
  assert.ok(board.strikes.every(h => h.start < h.end && h.finger === 2))
  assert.ok(board.depths.every(v => v === 0))
})

test('gentle pad and link contacts leave keys at rest until the load overcomes resistance', () => {
  for (const pitch of [53, 54]) for (const link of [false, true]) {
    const key = keyFor(pitch)!
    const board = new Keyboard()
    const z = key.front - 20
    const point = { x: key.x, y: key.top + 5 - .5, z }
    const pad = { point, radius: 5, side: 'left', finger: 2 } as const
    const body = { ...pad, a: point, b: point, r: pad.radius }
    const step = (frame: number) => board.step(link ? [] : [pad], frame / HZ, 1 / HZ, link ? [body] : [])
    for (let frame = 0; frame < 10; frame++) step(frame)
    const i = pitch - 21
    assert.equal(board.depths[i], 0)
    assert.equal(board.owners.at(i), undefined)
    point.y -= .2
    step(10)
    assert.ok(board.depths[i] > 0)
    assert.equal(board.owners[i]?.finger, 2)
    point.y += .2
    step(11)
    assert.equal(board.depths[i], 0)
    assert.equal(board.strikes.length, 0)
  }
})

test('a sharp bevel clears a hovering finger and still responds on the inclined face', () => {
  const key = keyFor(54)!
  const board = new Keyboard()
  const hovering = { x: key.x, y: 13, z: key.front + 5 }
  const body = { a: hovering, b: hovering, r: 6, side: 'left', finger: 2 } as const
  const pad = { point: { x: key.x, y: 10, z: key.front - 1 }, radius: 3, side: 'left', finger: 2 } as const
  board.step([pad], 0, 1 / HZ, [body])
  assert.equal(board.depths[key.pitch - 21], 0)

  const z = key.front - 3
  const sphere = { x: key.x, y: surfaceHeightAt(key, z) + 2.5, z }
  const contacts: number[] = []
  capsuleContacts(sphere, sphere, 2, (hit, _, bottom, contactZ) => {
    if (hit !== key) return
    assert.ok(contactZ < z)
    contacts.push(surfaceHeightAt(key, contactZ) - bottom)
  })
  assert.equal(contacts.length, 1)
  assert.ok(contacts[0] > 0)
})

test('a light brush along a tapered flank does not drive the sharp down', () => {
  const sharp = keyFor(68)!
  const board = new Keyboard()
  const p = { x: sharp.tailLeft - 6.8, y: 1, z: -90 }
  const link = { a: p, b: p, r: 7, side: 'right', finger: 3 } as const
  board.step([], 0, 1 / HZ, [link])
  assert.equal(board.depths[68 - 21], 0)
  // Moving across the top still actuates the sharp.
  p.x = sharp.x
  p.y = sharp.top + link.r - travelAt(sharp, p.z)
  board.step([], 1 / HZ, 1 / HZ, [link])
  assert.ok(board.strikes.some(hit => hit.pitch === sharp.pitch))
})

function chordScore(pitches: number[]) {
  return scoreFromNotes('Mixed chord', 120, pitches.map(pitch => ({ pitch, start: .3, end: .75, velocity: 70 })))
}

test('the solver centers G between the sharps throughout the hold on either hand', () => {
  const score = chordScore([63, 67, 70])
  const g = keyFor(67)!
  for (const mode of ['right', 'left'] as const) {
    const r = simulate(score, { ...defaults, mode })
    assert.ok(assess(r).possible, assess(r).reason)
    assert.equal(r.quality.fidelityError, 0)
    const finger = r.quality.pairs[1]!.finger
    for (let frame = .3 * HZ; frame <= .75 * HZ; frame++) {
      const tip = poseAt(r.motions[0], frame / HZ).chains[finger - 1].points[3]
      assert.ok(tip.z < SHARP_FLAT_FRONT)
      assert.ok(Math.abs(tip.x - (g.tailLeft + g.tailRight) / 2) < 1)
      for (const pitch of [66, 68]) assert.equal(r.depths[frame * 88 + pitch - 21], 0)
    }
  }
})

test('left 5-2-1 slides a held C3-G3-C4 to the lip and back between the sharps', () => {
  const chord = [
    { pitch: 48, finger: 5, fromLip: 70 },
    { pitch: 55, finger: 2, fromLip: 110 },
    { pitch: 60, finger: 1, fromLip: 40 },
  ]
  const board = new Keyboard()
  const rig = new Rig('left', 1.1)
  // Fitted octave grip at 110% hand size. Keep the joint angles fixed and
  // move only the wrist, so the pads, nails and idle fingers travel together.
  const angles = [
    -17.4, 5.6, 8.7, // wrist
    31.3, 13.5, .8, -20.2, // thumb
    25.8, 14.9, 0, 31.3, // index
    2, 10, 9, 1, // middle
    0, 14, 16, 5, // ring
    0, -14.9, 0, 24.6, // little
    -10.1, // arm heading
  ]
  const q = Float64Array.of(-147.5, 0, 0, ...angles.map(a => a * rad))
  limits.forEach(([lo, hi], i) => assert.ok(q[i + 3] >= lo && q[i + 3] <= hi))

  const g = keyFor(55)!, thumbKey = keyFor(60)!
  for (let frame = 0; frame <= 1.5 * HZ; frame++) {
    const t = frame / HZ
    const phase = Math.min(t, 1.5 - t)
    const lift = 12 * (1 - smooth(phase / .15))
    const slide = 40 * smooth((phase - .25) / .5)
    // The fitted wrist is at y=56.2, z=59.1 before key travel. Follow the
    // slope of the depressed naturals as the hand moves towards the player.
    q[1] = 56.2 + lift - .96 * travelAt(thumbKey, slide - 40)
    q[2] = 59.1 + slide
    const pose = rig.pose(q)
    const pads = padsOf(pose)
    board.step(pads, t, 1 / HZ, keyBodiesOf(pose))
    collisions([pose], board.depths, (a, b, mm) => assert.fail(`Overlap ${a}/${b}: ${mm} mm at ${t}s`))
    for (const [i, depth] of board.depths.entries()) {
      if (depth && !chord.some(n => n.pitch === i + 21)) assert.fail(`Unplayed key ${i + 21} moved at ${t}s`)
    }
    if (phase < .15) continue
    const index = pads[1].point
    assert.ok(index.z < SHARP_FLAT_FRONT && index.x > g.tailLeft && index.x < g.tailRight, `Index left the G3 gap at ${t}s`)
    for (const { pitch, finger, fromLip } of chord) {
      const i = pitch - 21
      if (phase === .25 || t === .75) {
        const expected = fromLip - (t === .75 ? 40 : 0)
        const distance = keyFor(pitch)!.front - pads[finger - 1].point.z
        const tolerance = expected === 0 ? .1 : 1
        assert.ok(Math.abs(distance - expected) < tolerance, `Finger ${finger} was ${distance} mm from the lip at ${t}s`)
      }
      assert.ok(board.requests[i] >= .9 && board.depths[i] >= .9, `Lost pressure on ${pitch} at ${t}s`)
      assert.equal(board.owners[i]?.finger, finger)
      assert.equal(board.owners[i]?.region, finger === 1 ? 'thumb edge' : 'pad')
    }
  }
  assert.equal(board.strikes.length, chord.length)
  for (const { pitch, finger } of chord) {
    const hit = board.strikes.find(h => h.pitch === pitch)
    assert.ok(hit && hit.side === 'left', `Missing left-hand strike on ${pitch}`)
    assert.equal(hit.finger, finger)
    assert.ok(hit.start > 0 && hit.start < .25 && hit.end > 1.25)
    assert.ok(Math.abs(board.contacts.get(hit)!.driftMm - 40) < .1, `Expected a 40 mm slide on ${pitch}`)
  }
  assert.ok(board.depths.every(depth => depth === 0))
})

test('a tight chromatic chord can use the gap or the front while honoring pins', () => {
  const score = chordScore([61, 62, 63])
  for (const middle of [2, 3]) {
    const fingers = [1, middle, 5]
    const pins = Object.fromEntries(score.notes.map((n, i) => [n.id, { side: 'right' as const, finger: fingers[i] }]))
    const r = solve(score, { ...defaults, mode: 'right' }, pins)
    assert.ok(assess(r).possible, assess(r).reason)
    assert.deepEqual(r.quality.pairs.map(h => h?.finger), fingers)
    const tip = poseAt(r.motions[0], .5).chains[middle - 1].points[3]
    if (middle === 2) assert.ok(tip.z > SHARP_FRONT)
    else {
      assert.ok(tip.z < SHARP_FLAT_FRONT)
      assert.ok(r.viability.contactPassed)
    }
  }
})

test('front edge risk increases during a hold on naturals and sharps', () => {
  for (const pitch of [60, 61]) {
    const key = keyFor(pitch)!
    const board = new Keyboard()
    const press = (margin: number, frame: number) => {
      const z = key.front - margin
      const y = surfaceHeightAt(key, z) + 8 - .98 * travelAt(key, z)
      board.step([{ side: 'left', finger: 1, radius: 8, point: { x: key.x, y, z } }], frame / HZ, 1 / HZ)
      return contactLoads(board, [])
    }
    assert.equal(press(12, 0).summary.stabilityPenalty, 0)
    assert.equal(press(6, 1).summary.stabilityPenalty, 0)
    const close = press(5, 2).summary
    assert.ok(close.stabilityPenalty > 0)
    assert.equal(close.nearFront, 1)
    assert.equal(close.vulnerable, 0)
    const edge = press(1, 3).summary
    assert.ok(edge.stabilityPenalty > close.stabilityPenalty)
    const back = press(12, 4)
    assert.equal(board.strikes.length, 1)
    assert.equal(back.readings.get(board.strikes[0])!.frontMarginMm, 1)
    assert.equal(back.summary.stabilityPenalty, edge.stabilityPenalty)
  }
})

test('the final chord keeps a straight wrist, supported thumb and centered left index', () => {
  const score = examples.find(score => score.name === 'Chord progression')!
  const result = simulate(score)
  assert.ok(assess(result).possible)
  assert.equal(result.quality.matched, score.notes.length)
  assert.equal(result.quality.extra.length, 0)
  assert.ok(result.viability.passed)
  assert.ok(result.viability.contactPassed, JSON.stringify(result.viability.contact))
  const start = score.notes.at(-1)!.start
  for (const [i, note] of score.notes.entries()) {
    if (note.start !== start) continue
    const hit = result.quality.pairs[i]!
    assert.ok(Math.abs(hit.start - note.start) <= 1 / HZ)
    assert.ok(Math.abs(hit.end - note.end) <= 1 / HZ)
  }
  const final = score.notes.filter(n => n.start === start)
  const left = result.motions.find(m => m.side === 'left')!
  const g = keyFor(55)!
  assert.equal(result.legatoPenalty, 0)
  const end = final.find(n => n.pitch === g.pitch)!.end
  for (let frame = Math.ceil(start * HZ); frame <= end * HZ; frame++) {
    const pose = poseAt(left, frame / HZ)
    // Overhead heading relative to the keys. Negative is counterclockwise.
    const heading = Math.atan2(-pose.palm![2], pose.palm![8]) / rad
    assert.ok(heading > -18.5 && heading < 0)
    assert.ok(Math.abs(pose.q![4]) < 2.5 * rad)
    assert.ok(-pose.chains[0].points[3].z >= 6)
    assert.ok(Math.abs(pose.chains[1].points[3].x - g.x) < 2)
    assert.equal(contactRegion(pose, 1), 'pad')
    // Keep the idle fingers away from their 15 degree abduction stops.
    for (const i of [2, 3]) assert.ok(Math.abs(pose.chains[i].yaw) < 10)
  }
  for (let frame = 0; frame < result.depths.length / 88; frame++) {
    const time = frame / HZ
    const down = score.notes.filter(n => time >= n.start - .05 && time <= n.end + .05)
    for (let i = 0; i < 88; i++) {
      const travel = Math.abs(result.depths[frame * 88 + i])
      const note = down.find(n => n.pitch === i + 21)
      if (!note) assert.equal(travel, 0, 'Unplayed pitch ' + (i + 21) + ' at ' + time)
      else if (time >= note.start + .05 && time < note.end - .05) assert.ok(travel / 127 >= .9)
    }
  }
  for (const motion of result.motions) {
    const pose = poseAt(motion, start + .5)
    assert.equal(contactRegion(pose, 0), 'thumb edge')
    const axis = pose.axes![9]
    axis.y *= -1
    assert.equal(contactRegion(pose, 0), 'side')
    const [,,, thumbTip] = pose.chains[0].points
    pose.native![15].a.y = thumbTip.y - 2 * pose.scale
    assert.equal(contactRegion(pose, 0), 'nail')
    axis.y *= -1
    assert.equal(contactRegion(pose, 0), 'thumb nail')
    if (motion.side === 'left') {
      const [,, joint, tip] = pose.chains[1].points
      assert.equal(contactRegion(pose, 1), 'pad')
      assert.ok(Math.atan2(tip.z - joint.z, joint.y - tip.y) <= Math.PI / 18)
      tip.z = joint.z + 12
      assert.equal(contactRegion(pose, 1), 'nail')
    }
  }
  const contact = { ...result.viability.contact, thumbNail: HZ, crossingNail: HZ }
  assert.ok(validate(result.measures, result.motions, true, true, contact).contactPassed)
  const tolerated = assess({ ...result, viability: { ...result.viability, contact } })
  assert.ok(Math.abs(assess(result).handComfort - tolerated.handComfort - 2) < 1e-9)
})

test('unintended contacts group adjacent samples and identify the finger and other key at the deepest press', () => {
  const audit = new ContactAudit([{ id: 0, pitch: 64, start: 0, end: 1, velocity: 64 }])
  const board = new Keyboard()
  const pad = { side: 'right', finger: 3, region: 'pad', radius: 7, point: { x: 0, y: 0, z: 0 } } as const
  board.owners[64 - 21] = pad
  board.requests[64 - 21] = 1
  for (const [frame, depth] of [.25, .625, .5, 0, .25].entries()) {
    board.owners[65 - 21] = { ...pad, region: 'link', finger: frame === 1 ? 3 : 4 }
    board.requests[65 - 21] = depth
    audit.sample(board, frame / HZ)
  }
  assert.equal(audit.summary.unintended, 4)
  assert.deepEqual(audit.issues.map(e => [e.pitch, e.first, e.last, e.peak, e.depth, e.owner?.finger, e.alsoHeld]), [
    [65, 0, 2, 1, .625, 3, 64],
    [65, 4, 4, 4, .25, 4, undefined],
  ])
})

test('a shallow hold reports the weakest sample without blaming a returning key on its previous owner', () => {
  const audit = new ContactAudit([{ id: 0, pitch: 60, start: 0, end: 1, velocity: 64 }])
  const board = new Keyboard()
  board.owners[60 - 21] = { side: 'left', finger: 2, region: 'link', radius: 7, point: { x: 0, y: 0, z: 0 } }
  for (const [frame, depth] of [.5, 0, .25].entries()) {
    board.requests[60 - 21] = depth
    audit.sample(board, (36 + frame) / HZ)
  }
  assert.deepEqual(audit.issues.map(e => [e.kind, e.peak, e.owner?.finger]), [
    ['shallow', 37, undefined], ['unsupported', 36, 2], ['unsupported', 38, 2],
  ])
})

test('the side of the thumb nail is expected at crossings and tolerated elsewhere', () => {
  const at = (id: number, pitch: number, finger: number): Fingering =>
    ({ id, pitch, start: id / 2, end: id / 2 + .4, velocity: 64, side: 'right', finger, target: { x: 0, y: 0, z: 0 } })
  // C, D, E with 1-2-3, then the thumb passes under to F.
  const line = [at(0, 60, 1), at(1, 62, 2), at(2, 64, 3), at(3, 65, 1)]
  const audit = new ContactAudit(line, line)
  const board = new Keyboard()
  const touch = (note: Fingering, region: ContactRegion) => {
    board.requests.fill(0)
    board.requests[note.pitch - 21] = 1
    board.owners[note.pitch - 21] = { side: 'right', finger: note.finger, point: note.target, radius: 8, region }
    audit.sample(board, note.start + .2)
  }
  touch(line[0], 'thumb nail')
  touch(line[1], 'nail')
  touch(line[3], 'thumb nail')
  assert.deepEqual(audit.summary, { unintended: 0, unsupported: 0, shallow: 0, nail: 1, thumbNail: 1, crossingNail: 1 })
  assert.deepEqual(audit.issues.map(e => [e.kind, e.pitch]), [['nail', 62]])
})

test('the three-pedal study preserves key releases, soft attacks and independent sounding tails', () => {
  const r = simulate(pedalStudy)
  assert.ok(assess(r).possible)
  assert.equal(r.quality.matched, 8)
  assert.equal(r.quality.extra.length, 0)
  const [normal, soft, bass, e, g, ...sustained] = r.sounding
  assert.equal(normal.soft, 0)
  assert.equal(soft.soft, 1)
  assert.ok(r.strikes[2].end < 2.65)
  assert.equal(bass.end, 3.8)
  assert.ok(e.end < 3 && g.end < 3.5)
  assert.ok(sustained.every(n => n.end === 5.8))
})
