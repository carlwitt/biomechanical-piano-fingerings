import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(20000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await page.goto(new URL('../dist/index.html', import.meta.url).href)
  await page.locator('#export:enabled').waitFor({ timeout: 90000 })
  await page.locator('#upload').setInputFiles('examples/study.musicxml')
  await page.click('#solve-all')
  await page.waitForFunction(() => document.querySelectorAll('#annotations button').length === 12 &&
    document.querySelector('#auto-fingers:enabled'))
  const head = id => page.locator(`#engraving [data-note="${id}"]`).first()
  const offset = id => head(id).evaluate(el => {
    const upper = document.querySelector('#engraving .osmd-staffline .vf-stave')
    return el.getBoundingClientRect().top - upper.getBoundingClientRect().top
  })
  const baseline = await offset(0)
  const replay = await page.locator('#matches').innerText()
  await head(0).click()
  await page.locator('#pin-right').click()
  await page.waitForFunction(original => {
    const head = document.querySelector('#engraving [data-note="0"]')
    const upper = document.querySelector('#engraving .osmd-staffline .vf-stave')
    return head && upper && head.getBoundingClientRect().top - upper.getBoundingClientRect().top < original - 10
  }, baseline)
  assert.equal(await page.locator('#matches').innerText(), replay)
  assert.equal(await page.locator('#annotations [data-id="0"]').getAttribute('data-fingering'), 'R·')
  assert.equal(await page.locator('#annotations button').count(), 12)
  await head(0).click()
  await page.locator('#pin-current').click()
  await page.waitForFunction(original => {
    const head = document.querySelector('#engraving [data-note="0"]')
    const upper = document.querySelector('#engraving .osmd-staffline .vf-stave')
    return head && upper && Math.abs(head.getBoundingClientRect().top - upper.getBoundingClientRect().top - original) < 2
  }, baseline)
  await head(0).click()
  await page.locator('#pin-right').click()
  await head(0).waitFor()
  await page.locator('#undo-finger').click()
  await page.waitForFunction(original => {
    const head = document.querySelector('#engraving [data-note="0"]')
    const upper = document.querySelector('#engraving .osmd-staffline .vf-stave')
    return head && upper && Math.abs(head.getBoundingClientRect().top - upper.getBoundingClientRect().top - original) < 2
  }, baseline)
  assert.equal(await page.locator('#matches').innerText(), replay)
  await head(0).click()
  await page.locator('#pin-right').click()
  await head(0).waitFor()
  await page.locator('#fingers').getByText('R2', { exact: true }).click()
  assert.equal(await page.locator('#annotations [data-id="0"]').getAttribute('data-fingering'), 'R2')
  await page.locator('#auto-fingers').click()
  await page.waitForFunction(original => {
    const head = document.querySelector('#engraving [data-note="0"]')
    const upper = document.querySelector('#engraving .osmd-staffline .vf-stave')
    return head && upper && Math.abs(head.getBoundingClientRect().top - upper.getBoundingClientRect().top - original) < 2
  }, baseline)
  assert.equal(await page.locator('#annotations .pinned').count(), 0)
  assert.deepEqual(errors, [])
  console.log('Hand-only and finger pins moved the note before solving; unpin, undo and clear restored it; replay and selection remained intact')
} finally {
  await browser.close()
}
