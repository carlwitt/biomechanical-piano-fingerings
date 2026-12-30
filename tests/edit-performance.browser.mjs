import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage
    const workers = new Map()
    window.requests = []
    Worker.prototype.postMessage = function (request, ...args) {
      if (request.kind) {
        if (!workers.has(this)) workers.set(this, workers.size + 1)
        window.requests.push([request.kind, workers.get(this)])
      }
      return post.call(this, request, ...args)
    }
  })
  await page.goto(new URL('../dist/index.html#piece=hands', import.meta.url).href)
  await page.waitForSelector('#export:enabled', { timeout: 90000 })
  if (await page.isHidden('#sheet')) await page.click('#show-sheet')
  const label = id => page.locator('#annotations button[data-id="' + id + '"]')
  const ready = async () => {
    await page.waitForSelector('#solve-free:enabled')
    assert.equal(await page.innerText('#feasible'), 'Possible')
  }
  for (const id of [7, 6]) {
    await label(id).click()
    await page.keyboard.press('3')
    await ready()
    assert.equal(await label(id).innerText(), '3')
  }
  await page.click('#undo-finger')
  await ready()
  assert.equal(await label(6).innerText(), '4')
  assert.equal(await label(7).innerText(), '3')
  await label(6).click()
  await page.keyboard.press('3')
  await ready()
  assert.equal(await label(6).innerText(), '3')
  const foreground = () => page.evaluate(() => window.requests.filter(([kind]) => kind !== 'neighbors'))
  assert.deepEqual(await foreground(), [['simulate', 1], ['auto', 1], ['auto', 1]])
  await page.click('#auto-fingers')
  await label(7).click()
  await page.keyboard.press('2')
  await page.waitForSelector('#solve-free:enabled')
  assert.equal(await page.innerText('#feasible'), 'Contact checks failed')
  assert.match(await page.innerText('#best-score'), /legato gap 44 ms/)
  const digits = await page.locator('#annotations button').allTextContents()
  const checking = () => page.waitForFunction(() => document.getElementById('playback-status').textContent.includes('nearby'))
  await checking()
  assert.ok(await page.isEnabled('#toggle-pedal'))
  await page.waitForFunction(() => document.getElementById('playback-status').textContent === '')
  assert.deepEqual(await page.locator('#annotations button').allTextContents(), digits)
  assert.equal(await page.innerText('#feasible'), 'Contact checks failed')
  assert.match(await page.innerText('#sheet-hint'), /Nearby fingering available/)
  await page.click('#restore-best')
  assert.equal(await label(7).innerText(), '2')
  assert.doesNotMatch(await page.innerText('#best-score'), /legato gap/)
  assert.notDeepEqual(await page.locator('#annotations button').allTextContents(), digits)

  // A pedal edit during a new search invalidates the pending suggestion.
  await label(7).click()
  await page.keyboard.press('5')
  await checking()
  const pedal = page.locator('#toggle-pedal')
  const pressed = await pedal.getAttribute('aria-pressed')
  await pedal.click()
  assert.notEqual(await pedal.getAttribute('aria-pressed'), pressed)
  assert.equal(await page.innerText('#playback-status'), '')
  await page.click('#undo-finger')
  assert.equal(await pedal.getAttribute('aria-pressed'), pressed)
  assert.equal(await label(7).innerText(), '5')
  assert.deepEqual(await foreground(), [['simulate', 1], ...Array(4).fill(['auto', 1])])
  await page.click('#solve-free')
  await page.waitForSelector('#solve-free:enabled')
  assert.deepEqual((await foreground()).at(-1), ['solve', 1])
  assert.deepEqual(errors, [])
  console.log('Initial solve and edits shared a worker. Undo and re-entry used cached results.')
} finally {
  await browser.close()
}
