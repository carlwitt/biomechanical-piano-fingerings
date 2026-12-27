import { printedRange, scoreBook } from '../src/engine/book.ts'
import type { Score } from '../src/engine/types.ts'

export function passageArgs(args: string[]) {
  const positional: string[] = []
  let bars: string | undefined
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--bars' || arg.startsWith('--bars=')) {
      if (bars !== undefined) throw Error('Specify --bars only once.')
      bars = arg === '--bars' ? args[++i] : arg.slice(7)
      if (!bars) throw Error('Specify a bar or range after --bars.')
    } else positional.push(arg)
  }
  return { positional, bars }
}

export function selectBars(score: Score, bars?: string) {
  if (!bars) return score
  const book = scoreBook(score)
  return book.excerpt(printedRange(book.labels, bars))
}
