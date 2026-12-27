import { readFileSync } from 'node:fs'
import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import { printedRange, scoreBook } from '../src/engine/book.ts'
import { readMusicXML } from '../src/engine/musicxml.ts'

// Reproduce the original transfer benchmark from the full score. Apply the
// controls in the notation so an exported/reopened trial has the same timing.
const file = new URL('../examples/clair-de-lune-claude-debussy.mxl', import.meta.url)
const book = scoreBook(readMusicXML(readFileSync(file), 'Clair de lune'))
const page = book.page(printedRange(book.labels, '29-30'))
const doc = new DOMParser().parseFromString(page.xml, 'application/xml')
for (const direction of Array.from(doc.getElementsByTagName('direction')))
  direction.parentNode!.removeChild(direction)
doc.getElementsByTagName('sound')[0].setAttribute('tempo', '72')
export const score = readMusicXML(new XMLSerializer().serializeToString(doc), 'Clair de lune · Bars 29–30')
