import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 1100, height: 720 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(new URL('../dist/index.html', import.meta.url).href)
  await page.waitForSelector('#export:enabled', { timeout: 90000 })
  await page.click('#show-sheet')
  await page.click('#annotations [data-id="0"]')
  const pose = () => page.locator('#scene .finger:visible').evaluateAll(els => els.map(el => el.style.transform))
  const jump = t => page.locator('#position').evaluate((slider, t) => {
    slider.value = t
    slider.dispatchEvent(new Event('input'))
  }, t)
  const click = selector => page.locator(selector).evaluate(el => el.click())
  // Compare displayed fingertip positions to the actual intermediate replay
  // sample. This catches a delayed snap or a straight line between poses.
  const first = await pose()
  assert.equal(first.length, 5)
  await jump(.167)
  const half = await pose()
  await jump(.333)
  const second = await pose()
  await jump(0)
  assert.notDeepEqual(first, half)
  assert.notDeepEqual(second, half)
  await page.clock.install({ time: new Date('2026-01-01T10:00:00Z') })
  await page.clock.pauseAt(new Date('2026-01-01T10:00:01Z'))
  await page.keyboard.press('ArrowRight')
  assert.equal(await page.innerText('#note-name'), 'D4')
  assert.deepEqual(await pose(), first)
  await page.clock.fastForward(500)
  assert.deepEqual(await pose(), half)
  await page.clock.fastForward(510)
  assert.deepEqual(await pose(), second)
  await click('#note-prev')
  await page.clock.fastForward(500)
  assert.deepEqual(await pose(), half)
  await page.clock.fastForward(510)
  assert.deepEqual(await pose(), first)
  await click('#annotations [data-id="1"]')
  await page.clock.fastForward(500)
  assert.deepEqual(await pose(), half)
  await page.keyboard.press('ArrowLeft')
  assert.deepEqual(await pose(), half)
  await page.clock.fastForward(1010)
  assert.deepEqual(await pose(), first)
  await click('#scale-fingers > div:first-child button:nth-of-type(2)')
  await page.clock.fastForward(500)
  assert.deepEqual(await pose(), half)
  await jump(0)
  await page.clock.fastForward(1010)
  assert.deepEqual(await pose(), first)
  await page.clock.resume()
  console.log('One-second adjacent motion, reverse motion, rapid retargeting and seek cancellation passed')

  // Give the grand staff less height than the span of its fingering labels.
  await page.click('#pieces')
  await page.getByText('Étude in D minor', { exact: true }).click()
  await page.waitForSelector('#export:enabled', { timeout: 90000 })
  await page.waitForSelector('#annotations [data-id="0"]')
  await page.locator('#paper').evaluate(paper => {
    paper.style.maxHeight = '160px'
    paper.style.width = '340px'
    paper.scrollTop = (paper.scrollHeight - paper.clientHeight) / 2
    window.scrollYValues = [paper.scrollTop]
    paper.addEventListener('scroll', () => window.scrollYValues.push(paper.scrollTop))
  })
  await page.click('#speed')
  await page.getByText('2×', { exact: true }).click()
  await page.click('#play')
  await page.waitForFunction(() => Number(document.querySelector('#position').value) > 4)
  await page.click('#play')
  assert.ok(await page.locator('#paper').evaluate(el => el.scrollLeft > 0))
  const vertical = await page.evaluate(() => window.scrollYValues)
  assert.ok(vertical[0] > 0)
  assert.equal(new Set(vertical).size, 1)
  assert.deepEqual(errors, [])
  console.log('Playback follows the music horizontally without moving between staves')
} finally {
  await browser.close()
}
