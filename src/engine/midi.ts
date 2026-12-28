import midiFile from 'midi-file'
import type { MidiEvent } from 'midi-file'
import { pedals } from './pedal.ts'
import type { Note, Score, Pedals, PedalSpan } from './types.ts'
import { clamp } from './types.ts'

export function scoreFromNotes(name: string, bpm: number, notes: Note[]): Score {
  if (!notes.length) throw Error('This file contains no note events.')
  const list = [...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch)
  return { name, bpm, notes: list.map((n, id) => ({ ...n, id })) }
}

export function readMidi(bytes: Uint8Array, name: string): Score {
  if (bytes.length > 8_000_000) throw Error('Choose a MIDI snippet smaller than 8 MB.')
  let file
  try { file = midiFile.parseMidi(bytes) }
  catch { throw Error('Could not read the file. Choose a standard .mid or .midi file.') }
  const { header, tracks } = file
  if (header.format === 2 || !header.ticksPerBeat)
    throw Error('Choose a type 0 or 1 MIDI file with ticks per beat.')
  const events = tracks.flatMap((track, index) => {
    let ticks = 0
    return track.map(event => ({ ticks: ticks += event.deltaTime, index, event }))
  }).sort((a, b) => a.ticks - b.ticks)
  const notes: Note[] = []
  const spans: Required<Pedals> = { pedal: [], soft: [], sostenuto: [] }
  const tempos: NonNullable<Score['tempos']> = [{ time: 0, quarter: 0, bpm: 120 }]
  const keys: NonNullable<Score['keys']> = []
  let meter: Score['meter']
  const meters: NonNullable<Score['meters']> = []
  const down: Partial<Record<keyof Pedals, number>> = {}
  const open = new Map<number, Note[]>()
  let seconds = 0, lastTick = 0, tempo = 500000, bpm = 120
  for (const { ticks, index, event } of events) {
    seconds += (ticks - lastTick) * tempo / (header.ticksPerBeat * 1e6)
    lastTick = ticks
    if (event.type === 'keySignature' && Math.abs(event.key) <= 7) {
      const quarter = ticks / header.ticksPerBeat
      if (keys.at(-1)?.quarter === quarter) keys.pop()
      keys.push({ quarter, fifths: event.key, minor: event.scale === 1 })
    }
    if (event.type === 'timeSignature') {
      meter ??= [event.numerator, event.denominator]
      const quarter = ticks / header.ticksPerBeat
      if (meters.at(-1)?.quarter === quarter) meters.pop()
      meters.push({quarter, beats: event.numerator, unit: event.denominator})
    }
    if (event.type === 'setTempo') {
      if (!event.microsecondsPerBeat) throw Error('Invalid tempo in this file.')
      tempo = event.microsecondsPerBeat
      if (tempos.at(-1)?.time === seconds) tempos.pop()
      tempos.push({ time: seconds, quarter: ticks / header.ticksPerBeat, bpm: 60e6 / tempo })
      if (!notes.length) bpm = Math.round(60e6 / tempo)
    }
    // Each pedal is shared by both hands, even when both tracks send it.
    if (event.type === 'controller') {
      const pedal = pedals.find(p => p.cc === event.controllerType)
      if (!pedal) continue
      const { name } = pedal, start = down[name]
      if (event.value >= 64) down[name] ??= seconds
      else if (start != null) {
        if (seconds > start) spans[name].push({ start, end: seconds })
        delete down[name]
      }
    }
    if (event.type !== 'noteOn' && event.type !== 'noteOff') continue
    const key = (index * 16 + event.channel) * 128 + event.noteNumber
    const queue = open.get(key) ?? []
    if (event.type === 'noteOn' && event.velocity > 0) {
      const n = { pitch: event.noteNumber, start: seconds, end: seconds, velocity: event.velocity }
      notes.push(n)
      queue.push(n)
      open.set(key, queue)
    } else {
      const n = queue.shift()
      if (n) n.end = seconds
    }
  }
  for (const queue of open.values())
    for (const n of queue) n.end = Math.max(n.start + .1, seconds)
  for (const { name } of pedals) {
    const start = down[name]
    if (start != null && seconds > start) spans[name].push({ start, end: seconds })
  }
  // Some type 1 scores double a real note on another staff with a
  // zero-tick note. Only discard that exact, redundant placeholder.
  const keyOf = (n: Note) => n.pitch + '/' + n.start
  const audible = new Set(notes.filter(n => n.end > n.start).map(keyOf))
  const clean = notes.filter(n => n.end > n.start || !audible.has(keyOf(n)))
  for (const n of clean) if (n.end === n.start) n.end += .001
  return { ...scoreFromNotes(name, bpm, clean), tempos, meter, meters, keys, ...spans, duplicates: notes.length - clean.length }
}

// A constant 120 BPM with 960 ticks/beat encodes the measured wall-clock
// times to within 0.27 ms, even if the source had a changing tempo.
export function writeMidi(notes: Note[], commands: Pedals | PedalSpan[] = []): Uint8Array<ArrayBuffer> {
  const spans = Array.isArray(commands) ? { pedal: commands } : commands
  const ticks = (time: number) => Math.max(0, Math.round(1920 * time))
  const track: MidiEvent[] = [
    { deltaTime: 0, type: 'trackName', text: 'Guide Fingering' },
    { deltaTime: 0, type: 'setTempo', microsecondsPerBeat: 500000 },
  ]
  const events: { tick: number; event: MidiEvent }[] = notes.flatMap(n => {
    const channel = 'side' in n && n.side === 'left' ? 1 : 0
    const info = { channel, noteNumber: n.pitch, deltaTime: 0 }
    const start = ticks(n.start)
    return [
      { tick: start, event: { ...info, type: 'noteOn' as const, velocity: clamp(Math.round(n.velocity), 1, 127) } },
      { tick: Math.max(start + 1, ticks(n.end)), event: { ...info, type: 'noteOff' as const, velocity: 0 } },
    ]
  })
  for (const { name, cc } of pedals) for (const span of spans[name] ?? []) {
    for (const channel of [0, 1]) {
      for (const [time, value] of [[span.start, 127], [span.end, 0]]) {
        events.push({ tick: ticks(time), event: { type: 'controller', channel, deltaTime: 0, controllerType: cc, value } })
      }
    }
  }
  events.sort((a, b) => a.tick - b.tick || Number(a.event.type === 'noteOn') - Number(b.event.type === 'noteOn'))
  let previous = 0
  for (const { tick, event } of events) {
    track.push({ ...event, deltaTime: tick - previous })
    previous = tick
  }
  track.push({ deltaTime: 0, type: 'endOfTrack' })
  return new Uint8Array(midiFile.writeMidi({ header: { format: 0, numTracks: 1, ticksPerBeat: 960 }, tracks: [track] }))
}
