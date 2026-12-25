import { chromium } from 'playwright-core'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1180, height: 940 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url())
  })
  const checkWidth = async () =>
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const snap = async (id) => {
    if (process.argv.includes('--preview'))
      await page.screenshot({ path: join(tmpdir(), 'keyform-' + id + '.png'), fullPage: true })
  }
  await page.goto(new URL('../examples/clair-de-lune-bars-29-30.score.transfer.html', import.meta.url).href)
  await page.locator('#current').waitFor()
  const read = async (id) => parseFloat(await page.locator('#' + id).innerText())
  assert.ok((await read('old')) >= 65 && (await read('current')) <= 33)
  await snap('comparison')
  await page.selectOption('#phrase', { index: 1 })
  assert.equal(await read('old'), 81)
  assert.match(await page.innerText('#stats'), /42.92/)
  await page.selectOption('#phrase', { index: 0 })
  await page.selectOption('#metric', 'lateral')
  await page.locator('canvas').click({ position: { x: 405, y: 120 } })
  assert.ok((await read('at')) < 2.85)
  await page.selectOption('#metric', 'index')
  await page.setViewportSize({ width: 390, height: 844 })
  await checkWidth()
  await page.locator('a').click()
  await page.waitForSelector('#export:enabled', { timeout: 30000 })
  assert.equal(await page.locator('#sample-time').innerText(), '0:02.669')
  assert.equal(await page.locator('#measure-zoom').getAttribute('aria-pressed'), 'true')
  await checkWidth()
  await snap('transfer-mobile')
  await page.setViewportSize({ width: 1344, height: 840 })
  await page.waitForTimeout(300)
  await snap('transfer')
  await page.locator('#results').click()
  const note = page.locator('#report tr').nth(18)
  assert.equal(await note.locator('td').nth(3).innerText(), 'L3')
  await snap('transfer-report')
  await note.locator('button').click()
  assert.equal(await page.inputValue('#part'), '8')
  assert.ok(parseInt(await page.locator('[data-metric="transfer"] output').innerText()) < 20)
  await page.click('#show-sheet')
  const flat = page.locator('#annotations button[data-id="18"]')
  assert.equal(await flat.innerText(), '3')
  const comfort = async () => {
    const field = page.locator('#comfort')
    const precise = parseFloat(await field.getAttribute('title'))
    assert.equal(await field.innerText(), 'Ergonomics ' + Math.round(precise) + '%')
    return precise
  }
  const revised = await comfort()
  await flat.click()
  await page.keyboard.press('1')
  await page.click('#score-fingers')
  await page.waitForSelector('#auto-fingers:enabled')
  assert.equal(await page.locator('#feasible').innerText(), 'Possible')
  assert.ok((await comfort()) > revised)
  await page.click('#results')
  assert.equal(await note.locator('td').nth(3).innerText(), 'L1')
  await note.locator('button').click()
  assert.equal(await page.inputValue('#part'), '2')
  assert.ok(parseInt(await page.locator('[data-metric="transfer"] output').innerText()) <= 33)
  assert.deepEqual(errors, [])
  console.log('Offline comparison, 3D time link and fingertip inspection passed')
} finally {
  await browser.close()
}
