import type { Strike } from './engine/types.ts'

// Two slightly detuned strings with separate body and transient envelopes.
// Schedule in audio time. Changing replay speed leaves pitch untouched.
export function pianoTone(ctx: BaseAudioContext, out: AudioNode, hit: Strike,
  start: number, duration: number, elapsed = 0) {
  const hz = 440 * 2 ** ((hit.pitch - 69) / 12)
  const velocity = hit.velocity / 127
  const loudness = (.02 + .14 * velocity ** 1.5) * Math.min(1.3, (440 / hz) ** .17)
  const damp = 1.32 * (350 / hz) ** .38
  const end = start + Math.max(.02, duration)
  const tail = Math.min(.25, .085 * (440 / hz) ** .52)
  const sources: OscillatorNode[] = []
  function sound(freq: number, gain: number, decay: number, cents: number, harmonics?: number[]) {
    const oscillator = ctx.createOscillator()
    if (harmonics) {
      const imag = Float32Array.from(harmonics)
      oscillator.setPeriodicWave(ctx.createPeriodicWave(new Float32Array(imag.length), imag))
    }
    oscillator.frequency.value = freq
    oscillator.detune.value = cents
    const env = ctx.createGain()
    const strength = gain * loudness * Math.exp(-elapsed / decay)
    env.gain.setValueAtTime(0, start)
    env.gain.linearRampToValueAtTime(strength, start + .004)
    env.gain.setTargetAtTime(0, start + .004, decay)
    env.gain.setTargetAtTime(0, end, tail * .28)
    oscillator.connect(env).connect(out)
    oscillator.start(start)
    oscillator.stop(end + tail * 2)
    sources.push(oscillator)
  }
  sound(hz, .9, damp, -.8, [0, 1, .48, .16, .055, .048, .03])
  sound(hz, .52, damp * .85, 2.8, [0, 1, .62, .2, .14])
  if (hz < 4400) sound(hz * 2.0011, .5 * velocity, .28, 1, [0, .8, .36, .44, .15, .12, .17, .05])
  if (hz < 3000) sound(hz * 3.005, .42 * velocity, .12, .3, [0, 1, .32, .43, .23, .15, .25])
  sound(Math.min(7200, hz * 7.07 + 400), .18, .012, 0)
  return sources
}

export class Player {
  private ctx?: AudioContext
  private master?: GainNode
  private voices?: GainNode
  private next = 0
  private epoch = 0
  private position = 0
  private volume = .7
  private timer?: number
  private rate = 1
  private notes: Strike[] = []
  private playing = false

  get active() { return this.playing }
  get speed() { return this.rate }
  get time() {
    return this.position + (this.ctx && this.playing ? Math.max(0, this.ctx.currentTime - this.epoch) * this.rate : 0)
  }
  load(strikes: Strike[]) {
    this.pause()
    this.notes = strikes
    this.position = 0
  }
  setVolume(level: number) {
    this.volume = level
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(level, this.ctx.currentTime, .01)
  }
  private queue() {
    if (!this.playing || !this.ctx || !this.voices) return
    const now = this.time
    while (this.next < this.notes.length) {
      const hit = this.notes[this.next]
      if (hit.start > now + .3 * this.rate) break
      this.next++
      if (hit.end <= now) continue
      const start = Math.max(this.epoch, this.ctx.currentTime, this.epoch + (hit.start - this.position) / this.rate)
      const elapsed = Math.max(0, now - hit.start) / this.rate
      pianoTone(this.ctx, this.voices, hit, start, (hit.end - hit.start) / this.rate - elapsed, elapsed)
    }
  }
  play() {
    if (this.playing) return
    if (!this.ctx) {
      const ctx = this.ctx = new AudioContext()
      this.master = ctx.createGain()
      this.master.gain.value = this.volume
      this.master.connect(ctx.createDynamicsCompressor()).connect(ctx.destination)
    }
    void this.ctx.resume()
    this.voices = this.ctx.createGain()
    this.voices.connect(this.master!)
    this.playing = true
    this.epoch = this.ctx.currentTime + .033
    this.next = 0
    this.queue()
    this.timer = window.setInterval(() => this.queue(), 60)
  }
  pause() {
    if (!this.playing) return
    this.position = this.time
    this.playing = false
    clearInterval(this.timer)
    if (this.ctx && this.voices) {
      const old = this.voices
      old.gain.setTargetAtTime(0, this.ctx.currentTime, .006)
      window.setTimeout(() => old.disconnect(), 65)
    }
  }
  seek(time: number, speed = this.rate) {
    const resume = this.playing
    this.pause()
    this.position = time
    this.rate = speed
    if (resume) this.play()
  }
}
