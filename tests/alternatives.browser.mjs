import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { readFile } from 'node:fs/promises'
import { readMusicXML } from '../src/engine/musicxml.ts'

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('request', r => { if (/^https?:/.test(r.url())) errors.push('Unexpected request ' + r.url()) })
  await page.addInitScript(() => {
    window.solverSnapshots = []
    new MutationObserver(records => {
      const touched = records.some(record => {
        const el = record.target.nodeType === 1 ? record.target : record.target.parentElement
        return el?.closest('#solve-stages')
      })
      if (!touched) return
      window.solverSnapshots.push({
        visible: !document.getElementById('loading').hidden,
        rows: [...document.getElementById('solve-stages').children].map(row => ({
          stage: row.dataset.stage, state: row.dataset.state,
          iteration: row.querySelector('.iteration').textContent, detail: row.querySelector('.detail').textContent,
        })),
      })
    }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-state'] })
  })
  await page.goto(new URL('../dist/index.html', import.meta.url).href)
  await page.locator('#alternatives:enabled').waitFor({ timeout: 90000 })
  const stageList = ['load', 'plan', 'initial', 'alternatives', 'inertia', 'clearance']
  const rank = { pending: 0, active: 1, done: 2, skipped: 2 }
  function checkJob(snapshots) {
    assert.ok(snapshots[0].rows.every(row => row.state === 'pending'))
    for (const [i, snapshot] of snapshots.entries()) {
      assert.deepEqual(snapshot.rows.map(row => row.stage), stageList)
      assert.ok(snapshot.rows.filter(row => row.state === 'active').length <= 1)
      for (const row of snapshot.rows) if (row.detail) assert.equal(row.state, 'active')
      if (i) snapshot.rows.forEach((row, j) => assert.ok(rank[row.state] >= rank[snapshots[i - 1].rows[j].state],
        row.stage + ' went from ' + snapshots[i - 1].rows[j].state + ' to ' + row.state))
    }
    assert.ok(snapshots.some(s => s.visible && s.rows.some(row => row.state === 'active')))
    assert.ok(snapshots.some(s => s.rows.some(row => row.stage === 'alternatives' && /^fingering \d+$/.test(row.iteration))))
    assert.ok(snapshots.some(s => s.rows.some(row => row.detail.startsWith('Replaying physical key contacts'))))
    const last = snapshots.at(-1).rows
    for (const stage of ['load', 'plan', 'initial']) assert.equal(last.find(row => row.stage === stage).state, 'done')
    return last
  }
  const first = await page.evaluate(() => window.solverSnapshots)
  const finalStages = checkJob(first)
  assert.equal(await page.locator('#solve-stages li').count(), stageList.length)
  assert.equal(await page.locator('#loading').getAttribute('aria-busy'), 'false')
  console.log('Solver stages advanced in place with iterations while the overlay remained visible')
  await page.locator('#settings').click()
  await page.getByRole('button', { name: 'Recompute', exact: true }).click()
  await page.locator('#alternatives:enabled').waitFor({ timeout: 90000 })
  const second = (await page.evaluate(() => window.solverSnapshots)).slice(first.length)
  assert.deepEqual(checkJob(second), finalStages)
  assert.equal(await page.locator('#solve-stages li').count(), stageList.length)
  assert.equal(await page.locator('#loading').isVisible(), false)
  console.log('Recomputation reset the stage list instead of accumulating previous jobs')
  await page.locator('#results').click()
  const computedHands = (await page.locator('#report td:nth-child(3)').allTextContents())
    .filter(text => /^[LR][1-5]$/.test(text)).map(text => text[0] === 'R' ? 1 : 2)
  await page.locator('#report-dialog [data-close]').last().click()
  await page.click('#export')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export hand-assigned MusicXML', exact: true }).click()
  const saved = await download
  assert.match(saved.suggestedFilename(), / - hands\.musicxml$/)
  const exported = readMusicXML(await readFile(await saved.path(), 'utf8'), 'exported')
  assert.deepEqual(exported.notes.map(note => note.staff), computedHands)
  console.log('Header MusicXML export placed each note on its computed hand stave')
  const original = await page.locator('#piece-name').innerText()
  await page.locator('#alternatives').click()
  assert.equal(await page.locator('#passage-start option:checked').innerText(), '1')
  assert.equal(await page.locator('#passage-end option:checked').innerText(), '1')
  await page.selectOption('#passage-start', { label: '2' })
  assert.equal(await page.locator('#passage-end option:checked').innerText(), '2')
  await page.locator('#compare-passages').click()
  await page.locator('#search-further:enabled').waitFor({ timeout: 90000 })
  await page.locator('#cancel-search').waitFor({ state: 'hidden', timeout: 90000 })
  const rows = page.locator('#alternative-results tr')
  const count = await rows.count()
  assert.ok(count >= 2)
  assert.equal(await rows.first().locator('td').first().innerText(), 'Default')
  assert.match(await rows.first().locator('td').nth(5).innerText(), /^Checks (passed|failed)$/)
  assert.ok(await page.locator('#alternative-fingers .changed').count() > 0)
  assert.match(await rows.first().locator('td').nth(6).innerText(), /^([0-9]+%|—)$/)
  assert.equal(await page.locator('#alternative-fingers td').first().innerText(), 'Bar 2 · 1')
  assert.equal(await page.locator('#alternative-fingers tr').count(), 8)
  assert.doesNotMatch(await page.innerText('#alternatives-dialog'), /seconds|Source time|\d+:\d+\./)
  const fingerprint = await page.locator('#alternative-fingers').innerText()
  await page.locator('#search-further').click()
  await page.locator('#cancel-search').waitFor({ state: 'hidden', timeout: 90000 })
  assert.ok(await rows.count() > count)
  assert.match(await page.locator('#alternative-status').innerText(), /56 paths per onset/)
  assert.ok((await page.locator('#alternative-fingers').innerText()).length > fingerprint.length)

  const labels = await page.locator('#alternative-finger-head th').allTextContents()
  const column = labels.indexOf('Alternative 1') + 1
  const expected = await page.locator(`#alternative-fingers td:nth-child(${column})`).allTextContents()
  await page.getByRole('button', { name: 'Preview Alternative 1', exact: true }).click()
  assert.equal(await page.locator('#alternatives-dialog').isVisible(), false)
  assert.match(await page.locator('#piece-name').innerText(), /Bar 2$/)
  await page.locator('#results').click()
  const planned = (await page.locator('#report td:nth-child(3)').allTextContents()).filter(text => /^[LR][1-5]$/.test(text))
  assert.deepEqual(planned, expected.filter(text => text !== 'Unassigned'))
  await page.locator('#report-dialog [data-close]').last().click()
  await page.click('#show-sheet')
  await page.locator('#annotations button').first().waitFor()
  await page.selectOption('#compare-fingering', 'Default')
  assert.ok(await page.locator('#annotations .conflict').count() > 0)
  await page.click('#results')
  assert.deepEqual(await page.locator('#report td:nth-child(4)').allTextContents(),
    (await page.locator('#alternative-fingers td:nth-child(3)').allTextContents()).map(f => f === 'Unassigned' ? '—' : f))
  await page.locator('#report-dialog [data-close]').last().click()
  await page.selectOption('#playback-fingering', 'Default')
  await page.waitForSelector('#playback-fingering[aria-busy="false"]')
  assert.equal(await page.inputValue('#playback-fingering'), 'Default')
  await page.click('#results')
  assert.deepEqual(await page.locator('#report td:nth-child(3)').allTextContents(),
    await page.locator('#report td:nth-child(4)').allTextContents())
  await page.locator('#report-dialog [data-close]').last().click()
  await page.selectOption('#playback-fingering', 'Initial')
  await page.locator('#alternatives').click()
  assert.equal(await page.getByRole('button', { name: 'Preview Alternative 1', exact: true }).getAttribute('aria-pressed'), 'true')
  await page.locator('#restore-piece').click()
  assert.equal(await page.locator('#piece-name').innerText(), original)

  await page.locator('#alternatives').click()
  await page.selectOption('#passage-end', { label: '1' })
  assert.equal(await page.locator('#passage-start option:checked').innerText(), '1')
  await page.selectOption('#passage-end', { label: '2' })
  await page.evaluate(() => {
    document.getElementById('passage-form').requestSubmit()
    document.getElementById('cancel-search').click()
  })
  assert.match(await page.locator('#alternative-status').innerText(), /Search stopped/)
  assert.equal(await page.locator('#compare-passages').isEnabled(), true)
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth &&
    document.getElementById('alternatives-dialog').getBoundingClientRect().right <= innerWidth))
  await page.locator('#alternatives-dialog [data-close]').last().click()
  assert.ok(await page.evaluate(() => document.getElementById('alternatives').getBoundingClientRect().right <= innerWidth))
  assert.deepEqual(errors, [])
  console.log('Offline passage comparison, widening search, preview/report consistency, restore, cancellation, range synchronization and mobile layout passed')
} finally {
  await browser.close()
}
