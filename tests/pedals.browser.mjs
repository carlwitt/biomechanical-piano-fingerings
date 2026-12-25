import { chromium } from 'playwright-core'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { readMusicXML } from '../src/engine/musicxml.ts'
import { readMidi, writeMidi } from '../src/engine/midi.ts'

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 940 } })
  page.setDefaultTimeout(90000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 200))
  })
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url())
  })
  const snap = (id) => page.screenshot({ path: join(tmpdir(), 'keyform-' + id + '.png'), fullPage: true })
  const open = async (suffix) => {
    await page.goto(new URL('../examples/clair-de-lune-bars-29-30' + suffix, import.meta.url).href)
    await page.waitForSelector('#export:enabled')
    await page.waitForSelector('#annotations button')
    console.log(
      await page.innerText('#score-readout'),
      await page.locator('#annotations button').count(),
      errors,
    )
  }
  const download = async (id) => {
    const promise = page.waitForEvent('download')
    if(await page.locator('#export-menu').count()){
      await page.click('#export')
      if(id==='export')id='export-midi'
    }
    await page.click('#' + id)
    return readFile(await (await promise).path())
  }
  await open('.score.simulated.html#note=41')
  const heads = page.locator('#engraving [data-note="40"]')
  const marker = page.locator('#annotations [data-id="40"]')
  console.log('G4 noteheads', await heads.count())
  assert.equal(await page.innerText('#note-name'), 'G4')
  await page.waitForTimeout(200)
  await snap('shared')
  assert.equal(await page.innerText('#feasible'), 'Possible')
  assert.equal(await page.locator('#annotations button').count(), 58)
  assert.ok(await page.isChecked('#sheet-staff-lock'))
  assert.equal(await marker.innerText(), '1')
  assert.equal(await page.innerText('#entry-hand'), 'L')
  assert.ok(await page.locator('#fingers .right').first().isDisabled())
  const selectedColor = await marker.evaluate((b) => getComputedStyle(b).backgroundColor)
  assert.equal(selectedColor, 'rgb(91, 56, 186)')
  assert.equal(await heads.first().evaluate((h) => getComputedStyle(h).fill), selectedColor)
  await page.locator('#annotations [data-id="41"]').click()
  assert.equal(await page.locator('#annotations .selected').count(), 1)
  assert.equal(
    await page.locator('#annotations .selected').evaluate((b) => getComputedStyle(b).backgroundColor),
    selectedColor,
  )
  await marker.click()
  assert.match(await page.innerText('#sheet-hint'), /2 voices · 1 key/)
  assert.equal(await page.isVisible('#sheet-pedal'), false)
  assert.equal(await heads.count(), 2)
  await page.click('#find-best')
  await page.waitForSelector('#solve-free:enabled')
  await page.click('#restore-best')
  assert.match(await marker.innerText(), /^[1-5]$/)
  assert.doesNotMatch(await page.innerText('#best-score'), /Shared holds short/)
  await page.click('#settings')
  assert.ok(await page.isChecked('#staff-lock'))
  await snap('staff-settings')
  await page.click('#settings-dialog [data-close]')
  await page.keyboard.press('Shift+R')
  assert.equal(await marker.innerText(), 'R·')
  await page.click('#undo-finger')
  assert.equal(await marker.innerText(), '1')
  await page.click('#pin-right')
  assert.equal(await marker.innerText(), 'R·')
  const pending = readMusicXML(await download('save-xml'), 'pending')
  assert.deepEqual(pending.notation.pins[40], { side: 'right' })
  await page.click('#solve-free')
  await page.waitForSelector('#solve-free:enabled')
  assert.equal(await page.innerText('#feasible'), 'Possible')
  assert.equal(await marker.innerText(), 'R2')
  assert.ok(await page.isChecked('#sheet-staff-lock'))
  assert.ok(await marker.evaluate((el) => el.classList.contains('hand-only')))
  assert.deepEqual(readMusicXML(await download('save-xml'), 'solved').notation.pins[40], { side: 'right' })
  await snap('hand-pin')
  await page.click('#auto-fingers')
  await page.uncheck('#sheet-staff-lock')
  await page.waitForSelector('#export:enabled')
  await marker.waitFor()
  assert.equal(await page.innerText('#note-name'), 'G4')
  assert.equal(await page.inputValue('#position'), '5')
  assert.equal(await marker.innerText(), 'R2')
  assert.equal(await page.innerText('#entry-hand'), 'R')
  await snap('staff-unlocked')
  assert.doesNotMatch(await page.innerText('#best-score'), /Shared holds short/)
  for (const [i, digit] of ['3', '2'].entries()) {
    await heads.nth(i).dispatchEvent('click')
    await page.keyboard.press(digit)
    assert.equal(await marker.innerText(), 'R' + digit)
    assert.equal(await page.locator('#annotations .pinned').count(), 1)
    assert.equal(await page.locator('#engraving [data-note="40"].selected').count(), 2)
  }
  await page.click('#solve-free')
  await page.waitForSelector('#solve-free:enabled')
  assert.equal(await page.innerText('#feasible'), 'Possible')
  const file = readMusicXML(await download('save-xml'), 'export')
  assert.equal(file.notation.noteIds.length, 59)
  assert.equal(file.notes.length, 58)
  assert.deepEqual(file.notation.pins, { 40: { side: 'right', finger: 2 } })
  const midi = readMidi(await download('export'), 'export')
  const keys = midi.notes.filter((n) => n.pitch === 67)
  assert.equal(keys.length, 1)
  assert.ok(Math.abs(keys[0].start - 5) < 0.001 && Math.abs(keys[0].end - 5 - 5 / 12) < 0.001)
  await page.click('#results')
  assert.equal(await page.locator('#report tr').count(), 58)
  assert.equal(await page.locator('#report tr').filter({ hasText: 'G4 ×2' }).count(), 1)
  await page.locator('#report-dialog [data-close]').last().click()
  await page.check('#sheet-staff-lock')
  await page.waitForSelector('#export:enabled')
  await page.waitForSelector('#solve-free:enabled')
  assert.match(await page.innerText('#comfort'), /requires the left hand/)
  assert.equal(await marker.innerText(), 'R2')
  await page.click('#pin-current')
  assert.equal(await marker.innerText(), '1')
  assert.equal(await page.innerText('#feasible'), 'Possible')
  await page.click('#show-stress')
  await page.waitForTimeout(300)
  await snap('musical-ruler')
  assert.match(await page.getAttribute('#roll', 'aria-valuetext'), /Bar 2, count 4/)
  const study = readMusicXML(await readFile(new URL('../examples/study.musicxml', import.meta.url)), 'study')
  const midiStudy = writeMidi(study.notes, [
    { start: 0, end: 0.01 },
    { start: 0.02, end: 0.5 },
    { start: 0.51, end: 2 },
  ])
  await page
    .locator('#upload')
    .setInputFiles({ name: 'pedal-study.mid', mimeType: 'audio/midi', buffer: Buffer.from(midiStudy) })
  if(await page.locator('#solve-all').count()) {
    await page.click('#solve-all')
    await page.waitForSelector('#export:enabled')
  }
  await page.locator('#piece-name').filter({hasText:'pedal-study.mid'}).waitFor()
  await page.click('#show-sheet')
  await page.waitForSelector('#pedal-staff button')
  const spans = page.locator('#pedal-staff button')
  assert.equal(await spans.count(), 3)
  assert.equal(await page.locator('#pedal-staff .retake').count(), 2)
  await snap('pedal-sheet')
  assert.equal(await page.locator('#sheet-pedal').count(), 0)
  assert.match(await spans.first().getAttribute('title'), /Bar 1 · 1/)
  await page.click('#results')
  assert.match(await page.innerText('#pedal-report'), /3 presses · −[0-9.]+ pts/)
  await page.click('#pedal-report')
  assert.equal(await page.locator('#pedal-rows tr').count(), 3)
  assert.match(await page.innerText('#pedal-total'), /− [0-9.]+ pedal points =/)
  await snap('pedal-dialog')
  const menu=await page.locator('#export-menu').count()
  if(menu)await page.click('#pedal-dialog .dialog-actions [data-close]')
  assert.match((await download('pedal-csv')).toString(), /Short lift · Rapid cycle/)
  if (menu) {
    await page.click('#results')
    await page.click('#pedal-report')
  }
  await page.locator('#pedal-rows tr').last().click()
  assert.equal(await page.isVisible('#pedal-dialog'), false)
  assert.equal(await spans.last().evaluate((b) => b.classList.contains('down')), true)
  await snap('pedal-change')
  const printed = readMusicXML(await download('save-xml'), 'printed')
  assert.equal(printed.pedal.length, 3)
  await page.click('#results')
  await page.click('#pedal-report')
  await page.click('#pedal-dialog .dialog-actions [data-close]')
  await page.setViewportSize({ width: 390, height: 844 })
  await snap('pedal-mobile')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.deepEqual(errors, [])
  console.log('Shared unison edits, saved XML and MIDI, pedal changes and report passed.')
} finally {
  await browser.close()
}
