import style from './style.css?inline'
import { pianoTone } from './audio.ts'
import { importedFingers, simulateFingering } from './engine/ergonomics.ts'
import { HZ, simulate } from './engine/simulate.ts'
import { pedalAt } from './engine/pedal.ts'
import { defaults, pitchName } from './engine/types.ts'
import type { Score, Mode, Side } from './engine/types.ts'
import { createScene } from './view/scene.ts'
import { contactName, heatmaps, paintTraces } from './view/measurements.ts'
import { timeline, formatTime } from './view/roll.ts'

// Separate deterministic, non-interactive entry point for offline rendering.
let draw: (t: number) => void
let audio: Float32Array
export async function prepare(score: Score, mode: Mode, stress = false, lockStaffHands = true) {
  const settings = { ...defaults, mode, lockStaffHands }
  const pins = importedFingers(score, settings)
  const result = Object.keys(pins).length ? simulateFingering(score, settings, pins) : simulate(score, settings)
  const sheet = document.createElement('style')
  sheet.textContent = style + `
    header{height:54px}.brand{color:var(--mint);font-size:20px}
    #title{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .clock{margin-left:auto}.legend{left:28px;right:28px;justify-content:space-between}
    .legend span{font-size:14px}.legend strong{font-weight:550;color:var(--color)}
    #roll{height:132px;border-radius:0}#stage{min-height:0}
    .measuring #roll{height:172px}.measure svg{height:104px}
    .measure-head{padding:0 20px;height:34px}
    #overlap-pair{font-size:12px;color:#ffbd96}
  `
  document.head.append(sheet)
  document.body.innerHTML = `
    <header>
      <div class="brand">Keyform</div><div class="divider"></div>
      <span id="title"></span>
      <div class="clock"><span id="now"></span><span class="slash">/</span><span id="duration"></span></div>
    </header>
    <section id="stage">
      <div id="scene"></div>
      <div class="legend">
        <span class="left"><b></b>Left hand<strong id="left"></strong></span>
        <span id="pedal">Sustain</span>
        <span class="right"><strong id="right"></strong>Right hand<b></b></span>
      </div>
    </section>
    ${stress ? `<section id="stress">
      <div class="measure-head">Hand stress · peak values
        <div class="thermal-scale">Low<b></b>High</div><span id="overlap-pair"></span>
      </div>
      <div id="maps"></div>
    </section>` : ''}
    <div id="roll"><canvas></canvas><div id="cursor"></div></div>`
  const el = (id: string) => document.getElementById(id)!
  el('title').textContent = score.name
  el('duration').textContent = formatTime(result.duration)
  el('pedal').hidden = !result.pedaling.events.length
  const scene = createScene(el('scene'))
  const roll = timeline(el('roll'), () => {}, () => {})
  const maps = stress ? heatmaps(el('maps')) : null
  if (stress) {
    document.body.classList.add('measuring')
    roll.painter(paintTraces)
  }
  scene.load(result)
  roll.load(result)
  await document.fonts.ready
  const sideText = (side: Side, t: number) => result.strikes
    .filter(n => n.side === side && n.start <= t + .0005 && n.end > t)
    .map(n => pitchName(n.pitch) + ' (' + n.finger + ')').join('   ')
  draw = t => {
    const sample = Math.round(t * HZ)
    scene.time(sample / HZ)
    roll.time(t)
    el('now').textContent = formatTime(t, stress ? 3 : 2)
    el('pedal').classList.toggle('on', pedalAt(result.pedaling.events, t) >= 0)
    if (maps) {
      maps(result, sample)
      const contact = contactName(result.measures, sample)
      el('overlap-pair').textContent = contact ? 'Overlap   ' + contact : ''
    }
    el('left').textContent = sideText('left', t)
    el('right').textContent = sideText('right', t)
  }
  draw(0)
  const rate = 44100
  const ctx = new OfflineAudioContext(1, Math.ceil(rate * result.duration), rate)
  const gain = ctx.createGain()
  gain.gain.value = .7
  gain.connect(ctx.createDynamicsCompressor()).connect(ctx.destination)
  for (const n of result.sounding) pianoTone(ctx, gain, n, n.start, n.end - n.start)
  audio = (await ctx.startRendering()).getChannelData(0)
  return { duration: result.duration, rate, samples: audio.length }
}
export function audioChunk(offset: number) {
  const data = audio.subarray(offset, offset + 65536)
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  let str = ''
  for (let i = 0; i < bytes.length; i += 8192)
    str += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(str)
}
export function frame(t: number) { draw(t) }
