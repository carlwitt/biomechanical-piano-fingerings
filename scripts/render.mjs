import { passageArgs, selectBars } from './passage.ts'
import { build } from 'vite'
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, open, readFile, rmdir, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { readMidi } from '../src/engine/midi.ts'
import { readMusicXML } from '../src/engine/musicxml.ts'

const { positional: args, bars } = passageArgs(process.argv.slice(2))
const lockStaffHands = !args.includes('--no-staff-lock')
const [input, output, mode = 'both', view = 'roll'] = args.filter(arg => arg !== '--no-staff-lock')
if (!input || !output?.endsWith('.mp4') || !['left', 'right', 'both'].includes(mode) || !['roll', 'stress'].includes(view)) {
  console.error('Usage: npm run render -- input.mid|input.musicxml|input.mxl output.mp4 [both|left|right] [roll|stress] [--no-staff-lock] [--bars 29-30]')
  process.exit(1)
}
const reader = /\.(musicxml|xml|mxl)$/i.test(input) ? readMusicXML : readMidi
const score = selectBars(reader(await readFile(input), basename(input)), bars)
const bundle = await build({
  configFile: false, logLevel: 'error',
  build: { write: false, target: 'es2022', lib: { entry: 'src/capture.ts', formats: ['iife'], name: 'Keyform' } },
})
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const dir = await mkdtemp(join(tmpdir(), 'keyform-'))
const audio = join(dir, 'piano.f32')
let encoder
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  // Rollup resolves import.meta.url against this base even for inline WASM.
  await page.setContent('<base href="file:///">')
  await page.addScriptTag({ content: bundle[0].output.find(o => o.type === 'chunk').code })
  const info = await page.evaluate(([score, mode, view, lock]) =>
    Keyform.prepare(score, mode, view === 'stress', lock), [score, mode, view, lockStaffHands])
  const file = await open(audio, 'wx')
  try {
    for (let i = 0; i < info.samples; i += 65536) {
      const chunk = await page.evaluate(i => Keyform.audioChunk(i), i)
      await file.writeFile(Buffer.from(chunk, 'base64'))
    }
  } finally { await file.close() }
  const fps = 30
  const total = Math.ceil(fps * info.duration)
  encoder = spawn('ffmpeg', ['-n', '-loglevel', 'error', '-f', 'f32le', '-ar', String(info.rate), '-ac', '1',
    '-i', audio, '-f', 'image2pipe', '-framerate', String(fps), '-vcodec', 'mjpeg', '-i', 'pipe:0',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '17', '-preset', 'fast', '-c:a', 'aac', '-b:a', '160k',
    '-movflags', '+faststart', output], { stdio: ['pipe', 'ignore', 'inherit'] })
  const exit = once(encoder, 'close')
  const capture = async () => {
    for (let i = 0; i < total; i++) {
      if (i % 150 === 0) console.log('Rendering frame', i + 1, 'of', total)
      await page.evaluate(t => Keyform.frame(t), i / fps)
      const frame = await page.screenshot({ type: 'jpeg', quality: 95 })
      if (!encoder.stdin.write(frame)) await once(encoder.stdin, 'drain')
    }
    encoder.stdin.end()
  }
  await Promise.race([capture(), exit])
  if ((await exit)[0] !== 0) throw Error('Video encoding failed. Verify FFmpeg is installed and use a new output path.')
  console.log(output)
} finally {
  if (encoder && encoder.exitCode === null) encoder.kill()
  await browser.close()
  await unlink(audio).catch(() => {})
  await rmdir(dir)
}
