import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

const licenses = ['three/LICENSE', 'midi-file/LICENSE.md', 'lucide/LICENSE', '@fontsource-variable/inter/LICENSE']
  .map(file => file + '\n' + readFileSync('node_modules/' + file, 'utf8'))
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
