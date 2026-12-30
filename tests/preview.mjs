import { chromium } from 'playwright-core'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.on('console', m => console.log(m.text().slice(0, 360)))
  page.on('pageerror', e => console.error(e.message, e.stack?.slice(0, 250)))
  await page.goto(new URL('../dist/index.html', import.meta.url).href)
  if (process.argv.includes('--piece')) {
    await page.setInputFiles('#upload', 'examples/clair-de-lune-claude-debussy.mid')
    await page.click('#solve-all')
  }
  await page.waitForSelector('#export:enabled', { timeout: process.argv.includes('--piece') ? 600000 : 90000 })
  if (process.argv.includes('--piece') && await page.isVisible('#sheet')) await page.keyboard.press('n')
  await page.waitForTimeout(200)
  async function snapshot(id) {
    await page.waitForTimeout(250)
    const path = join(tmpdir(), 'keyform-' + id + '.png')
    await page.screenshot({path})
    console.log(path)
  }
  if (process.argv.includes('--stress')) {
    await page.locator('#show-stress').click()
    await snapshot('stress')
    if(await page.locator('#overlap-next').isEnabled())await page.locator('#overlap-next').click()
    else await page.locator('#position').evaluate(el => {el.value = '16.55'; el.dispatchEvent(new Event('input'))})
    await snapshot('overlap')
    await page.locator('#measure-zoom').click()
    await page.setViewportSize({width: 1280, height: 720})
    const marked = page.locator('#maps path.colliding')
    const id = await marked.count() ? await marked.first().getAttribute('data-part') : '23'
    await page.selectOption('#part', id)
    await snapshot('joint')
    await page.setViewportSize({width: 390, height: 844})
    await snapshot('mobile-stress')
  } else if (process.argv.includes('--piece')) {
    console.log(await page.locator('#quality').innerText())
    for (const t of ['16.55','56.75','68.5']) {
      await page.locator('#position').evaluate((el,time) => {el.value = time; el.dispatchEvent(new Event('input'))}, t)
      if(t!=='68.5') await snapshot(t)
    }
    await snapshot('piece')
    await page.locator('#results').click()
    await snapshot('piece-report')
  } else await snapshot('main')
  if (process.argv.includes('--more')) {
    await page.setViewportSize({width: 1280, height: 720})
    await page.locator('#next').click()
    await snapshot('small')
    await page.getByLabel('Camera view').click()
    await page.getByText('Side', {exact:true}).click()
    await snapshot('side')
    await page.locator('#results').click()
    await snapshot('report')
    await page.keyboard.press('Escape')
    await page.getByLabel('Camera view').click()
    await page.getByText('Overhead').click()
    await page.locator('#hand-view').click()
    await page.getByText('Skeleton', { exact: true }).click()
    await snapshot('overhead')
    await page.locator('#hand-view').click()
    await page.getByText('Godot XR', { exact: true }).click()
    await page.locator('#fit').click()
    await page.setViewportSize({width: 390, height: 844})
    await snapshot('phone')
  }
} finally { await browser.close() }
