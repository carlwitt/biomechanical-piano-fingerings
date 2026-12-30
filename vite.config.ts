import { execSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

const licenses = ['opensheetmusicdisplay/LICENSE', 'opensheetmusicdisplay/build/opensheetmusicdisplay.min.js.LICENSE.txt',
  'fflate/LICENSE', '@xmldom/xmldom/LICENSE', 'three/LICENSE', 'midi-file/LICENSE.md', 'lucide/LICENSE', '@fontsource-variable/inter/LICENSE']
  .map(file => file + '\n' + readFileSync('node_modules/' + file, 'utf8'))
  .concat(readFileSync('NOTICE', 'utf8'),
    'MuJoCo (@mujoco/mujoco, WebAssembly)\nCopyright 2021 DeepMind Technologies Limited\n' +
    readFileSync('research/LICENSE-MuJoCo', 'utf8'),
    'MyoSim MyoHand (joint data, dimensions and reduced muscle model)\nCopyright 2025 Vikash Kumar, Vittorio Caggiano\n' +
    readFileSync('research/LICENSE-MyoSim', 'utf8'))
  .join('\n\n').replaceAll('&', '&amp;').replaceAll('<', '&lt;')

// Identify the source of a build: package version, commit date and commit.
// Uncommitted changes to tracked files mark the build as modified.
const git = (args: string) => {
  try { return execSync('git ' + args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return '' }
}
const commit = git('rev-parse --short HEAD')
const buildInfo = ['Version ' + JSON.parse(readFileSync('package.json', 'utf8')).version,
  git('log -1 --format=%cs') || new Date().toISOString().slice(0, 10),
  commit ? commit + (git('status --porcelain --untracked-files=no') ? ' (modified)' : '') : 'unknown commit'].join(' · ')

export default defineConfig({
  // Keep Emscripten's new URL("mujoco.wasm", import.meta.url) relative to
  // the package in development and inside the single inline worker in builds.
  optimizeDeps: { exclude: ['@mujoco/mujoco'] },
  worker: { rollupOptions: { output: { inlineDynamicImports: true } } },
  plugins: [viteSingleFile(), {
    name: 'bundle-notices',
    transformIndexHtml(html, ctx) {
      if (ctx.server && existsSync('output/hands.mano'))
        html = html.replace('</head>', '<meta name="local-mano"></head>')
      return {
        html: html.replace('%BUILD_INFO%', buildInfo),
        tags: [{ tag: 'template', attrs: { id: 'licenses' }, children: licenses, injectTo: 'body' }],
      }
    },
  }],
  build: { target: 'es2022', reportCompressedSize: false },
})
