import { passageArgs, selectBars } from '../scripts/passage.ts'
// Stream the exact sampled replay for independent MuJoCo verification.
import { readFileSync } from 'node:fs'
import { once } from 'node:events'
import { readMidi } from '../src/engine/midi.ts'
import { readMusicXML } from '../src/engine/musicxml.ts'
import { importedFingers, simulateFingering } from '../src/engine/ergonomics.ts'
import { simulate, HZ } from '../src/engine/simulate.ts'
import { poseAt } from '../src/engine/motion.ts'
import { defaults } from '../src/engine/types.ts'

const { positional: [path], bars } = passageArgs(process.argv.slice(2))
const read = /\.(musicxml|xml|mxl)$/i.test(path) ? readMusicXML : readMidi
const score = selectBars(read(readFileSync(path), path), bars)
const fingers = importedFingers(score, defaults)
const result = Object.keys(fingers).length ? simulateFingering(score, defaults, fingers) : simulate(score)
const width = 3 + 27 + 5 * 4 * 3
const batch = new Float64Array(256 * width)
let offset = 0
for (const m of result.motions) {
  for (let f = 0; f < result.depths.length / 88; f++) {
    const p = poseAt(m, f / HZ)
    batch[offset++] = f / HZ
    batch[offset++] = m.side === 'right' ? 1 : -1
    batch[offset++] = m.scale
    batch.set(p.q!, offset)
    offset += 27
    for (const c of p.chains)
      for (const point of c.points) {
        batch[offset++] = point.x
        batch[offset++] = point.y
        batch[offset++] = point.z
      }
    if (offset === batch.length) {
      if (!process.stdout.write(Buffer.from(new Uint8Array(batch.buffer)))) await once(process.stdout, 'drain')
      offset = 0
    }
  }
}
if (offset) process.stdout.write(Buffer.from(batch.buffer, 0, offset * 8))
