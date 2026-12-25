import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('request', r => { if (/^https?:/.test(r.url())) errors.push('Unexpected request ' + r.url()) })
  await page.goto(new URL('../dist/index.html', import.meta.url).href)
  await page.locator('#export:enabled').waitFor({ timeout: 90000 })
  await page.locator('#pieces').click()
  await page.getByText('C major scale', { exact: true }).click()
  await page.locator('#export:enabled').waitFor({ timeout: 90000 })
  assert.match(await page.locator('#matches').innerText(), /29 \/ 29/)
  assert.equal(await page.locator('.finger:visible').count(), 5)
  await page.locator('#pieces').click()
  await page.getByText('Clair de lune · bars 29–30', { exact: true }).click()
  await page.locator('#export:enabled').waitFor({ timeout: 90000 })
  assert.equal(await page.locator('#piece-name').innerText(), 'Clair de lune · bars 29–30')
  assert.match(await page.locator('#pieces').getAttribute('title'), /58 notes/)
  assert.equal(await page.locator('.finger:visible').count(), 10)
  await page.keyboard.press('n')
  await page.waitForFunction(() => document.querySelectorAll('#engraving [data-note]').length > 0, null, { timeout: 30000 })
  assert.deepEqual(errors, [])
  console.log('Offline example selector loads the two-octave right-hand scale and the two-hand Clair de lune score')
} finally {
  await browser.close()
}
