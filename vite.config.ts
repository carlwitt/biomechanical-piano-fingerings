import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

const licenses = ['opensheetmusicdisplay/LICENSE', 'opensheetmusicdisplay/build/opensheetmusicdisplay.min.js.LICENSE.txt',
  'fflate/LICENSE', '@xmldom/xmldom/LICENSE', 'three/LICENSE', 'midi-file/LICENSE.md', 'lucide/LICENSE', '@fontsource-variable/inter/LICENSE']
  .map(file => file + '\n' + readFileSync('node_modules/' + file, 'utf8'))
  .concat('MyoSim MyoHand (derived joint data and dimensions)\nCopyright 2025 Vikash Kumar, Vittorio Caggiano\n' +
    readFileSync('research/LICENSE-MyoSim', 'utf8'))
  .join('\n\n').replaceAll('&', '&amp;').replaceAll('<', '&lt;')

export default defineConfig({
  plugins: [viteSingleFile(), {
    name: 'bundle-notices',
    transformIndexHtml() {
      return [{ tag: 'template', attrs: { id: 'licenses' }, children: licenses, injectTo: 'body' }]
    },
  }],
  build: { target: 'es2022', reportCompressedSize: false },
})
