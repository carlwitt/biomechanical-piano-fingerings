import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { markedXML, readMusicXML } from '../src/engine/musicxml.ts'

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(180000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(new URL('../dist/index.html', import.meta.url).href)
  await page.locator('#export:enabled').waitFor()
  await page.evaluate(() => {
    window.importJobs = []
    const send = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (message, ...args) {
      window.importJobs.push(message.kind)
      return send.call(this, message, ...args)
    }
  })
  const playback = page.locator('#playback-fingering')
  const study = readMusicXML(readFileSync('examples/study.musicxml'), 'study')
  await page.setInputFiles('#upload', 'examples/study.musicxml')
  await page.locator('#score-browser').waitFor()
  assert.deepEqual(await page.evaluate(() => window.importJobs), [])
  const fingers = Object.fromEntries(study.notes.map((n, i) => [n.id, {
    side: n.staff === 2 ? 'left' : 'right',
    finger: [5, 2, 1, 2, 3, 4, 5, 2, 5, 3, 2, 1][i],
  }]))
  const saved = markedXML(study.notation, fingers, false, { 3: fingers[3], 4: { side: 'right' } })
  await page.setInputFiles('#upload', { name: 'saved.musicxml', mimeType: 'application/xml', buffer: Buffer.from(saved) })
  await page.locator('#export:enabled').waitFor()
  await page.locator('#annotations button').first().waitFor()
  assert.equal(await playback.inputValue(), 'MusicXML')
  assert.equal(await page.locator('#annotations .pinned').count(), 2)
  assert.equal(await page.locator('#annotations [data-id="3"]').innerText(), '2')
  assert.equal(await page.locator('#annotations [data-id="4"].hand-only').innerText(), '3')
  assert.deepEqual(await page.evaluate(() => window.importJobs), ['reference'])
  assert.ok(await page.isHidden('#score-browser'))
  const etude = 'examples/khachaturian-etude.mxl'
  if (existsSync(etude)) await checkEtude(page, playback, etude)
  else console.log('Skipping optional Khachaturian replay. Local score unavailable.')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}

async function checkEtude(page, playback, etude) {
  await page.evaluate(() => { window.importJobs = [] })
  await page.setInputFiles('#upload', etude)
  await page.getByText('Preparing reference playback…', { exact: true }).waitFor()
  assert.ok(await page.isHidden('#score-browser'))
  assert.ok(await page.isHidden('#solve-stages'))
  await page.locator('#export:enabled').waitFor()
  await page.locator('#annotations button').first().waitFor()
  assert.equal(await playback.inputValue(), 'MusicXML')
  assert.equal(await page.locator('#annotations .pinned').count(), 0)
  assert.deepEqual(await page.evaluate(() => window.importJobs), ['reference'])
  console.log('Direct reference playback', await page.innerText('#matches'))
  await page.click('#browse-score')
  await page.selectOption('#first-bar', { label: '37' })
  await page.selectOption('#last-bar', { label: '40' })
  await page.click('#solve-range')
  await page.locator('#export:enabled').waitFor()
  await page.locator('#annotations button').first().waitFor()
  assert.equal(await playback.inputValue(), 'Initial')
  await playback.selectOption({ label: 'Reference' })
  await page.locator('#playback-fingering[aria-busy="false"]').waitFor()
  assert.equal(await playback.inputValue(), 'MusicXML', await page.innerText('#message'))
  assert.equal(await page.evaluate(() => window.importJobs.at(-1)), 'reference')
  await page.click('#results')
  const summary = await page.innerText('#summary')
  const issues = await page.innerText('#contact-issues')
  assert.doesNotMatch(issues, /unintended key contact|nail contact|off-pad contact/)
  console.log(summary, issues.split('\n')[0])
  assert.match(summary, /36\s*\/\s*36/)
  assert.match(summary, /Extra strikes\s*0/i)
}
