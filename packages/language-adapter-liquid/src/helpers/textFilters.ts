import { afford, spend, spent, type Run } from './run.js'
import { codePoints, numberOf, textOf, unitsAt, unitsOf } from './values.js'

// LIQUID.FILTER-2
export function upcased (run: Run, value: unknown): string {
  const text = textOf(run, value)
  afford(run, text.length)
  spend(run, 'allocation', upcasedLength(text))
  return text.toUpperCase()
}

export function upcasedLength (text: string): number {
  let length = 0
  for (const letter of text) length += letter.toUpperCase().length
  return length
}

export function appended (run: Run, value: unknown, suffix: unknown): string {
  const text = textOf(run, value)
  const ending = textOf(run, suffix)
  spend(run, 'allocation', text.length + ending.length)
  return text + ending
}

export function occurrences (text: string, found: string): number {
  let count = 0
  for (let at = text.indexOf(found); at !== -1; at = text.indexOf(found, at + found.length)) count += 1
  return count
}

export function replaced (run: Run, value: unknown, found: unknown, replacement: unknown): string {
  const text = textOf(run, value)
  const from = textOf(run, found)
  const to = textOf(run, replacement)
  if (from === '') return spent(run, text)
  spend(run, 'allocation', text.length + occurrences(text, from) * (to.length - from.length))
  return withReplaced(text, from, to)
}

export function withReplaced (text: string, from: string, to: string): string {
  let made = ''
  let start = 0
  for (let at = text.indexOf(from); at !== -1; at = text.indexOf(from, start)) {
    made += text.slice(start, at) + to
    start = at + from.length
  }
  return made + text.slice(start)
}

export function truncated (run: Run, value: unknown, count: unknown, end: unknown = '...'): string {
  const text = textOf(run, value)
  const most = Math.max(0, Math.floor(numberOf(count)))
  if (codePoints(text) <= most) return spent(run, text)
  const ending = textOf(run, end)
  const kept = unitsOf(text, Math.max(0, most - codePoints(ending)))
  spend(run, 'allocation', kept + ending.length)
  return text.slice(0, kept) + ending
}

export function prepended (run: Run, value: unknown, prefix: unknown): string {
  const text = textOf(run, value)
  const start = textOf(run, prefix)
  spend(run, 'allocation', text.length + start.length)
  return start + text
}

export function downcasedLength (text: string): number {
  let length = 0
  for (const letter of text) length += letter.toLowerCase().length
  return length
}

export function downcased (run: Run, value: unknown): string {
  const text = textOf(run, value)
  afford(run, text.length)
  spend(run, 'allocation', downcasedLength(text))
  return text.toLowerCase()
}

export function capitalized (run: Run, value: unknown): string {
  const text = textOf(run, value)
  afford(run, text.length)
  const first = text.slice(0, unitsAt(text, 0))
  const rest = text.slice(first.length)
  spend(run, 'allocation', upcasedLength(first) + downcasedLength(rest))
  return first.toUpperCase() + rest.toLowerCase()
}

export function isSpace (letter: string): boolean {
  return letter.trim() === ''
}

export function startOfContent (text: string): number {
  let at = 0
  while (at < text.length && isSpace(text[at])) at += 1
  return at
}

export function endOfContent (text: string, start: number): number {
  let at = text.length
  while (at > start && isSpace(text[at - 1])) at -= 1
  return at
}

export function stripped (run: Run, value: unknown): string {
  const text = textOf(run, value)
  const start = startOfContent(text)
  const end = endOfContent(text, start)
  spend(run, 'allocation', end - start)
  return text.slice(start, end)
}

export function removed (run: Run, value: unknown, found: unknown): string {
  return replaced(run, value, found, '')
}

export function spanOf (text: string, from: number, length: number): { start: number, end: number } {
  const first = from < 0 ? codePoints(text) + from : from
  if (first < 0 || length < 1) return { start: 0, end: 0 }
  return { start: unitsOf(text, first), end: unitsOf(text, first + length) }
}

export function sliced (run: Run, value: unknown, from: unknown, length: unknown = 1): string {
  const text = textOf(run, value)
  const { start, end } = spanOf(text, Math.floor(numberOf(from)), Math.floor(numberOf(length)))
  spend(run, 'allocation', end - start)
  return text.slice(start, end)
}

export function charactersOf (run: Run, text: string): string[] {
  spend(run, 'allocation', codePoints(text) + text.length)
  return Array.from(text)
}

export function partsOf (run: Run, text: string, separator: string): string[] {
  const between = occurrences(text, separator)
  spend(run, 'allocation', between + 1 + text.length - between * separator.length)
  return text.split(separator)
}

export function splitText (run: Run, value: unknown, between: unknown): string[] {
  const text = textOf(run, value)
  const separator = textOf(run, between)
  if (text === '') return []
  return separator === '' ? charactersOf(run, text) : partsOf(run, text, separator)
}

export function * wordsOf (text: string, most: number): Generator<string, boolean, undefined> {
  let count = 0
  for (const found of text.matchAll(/\S+/g)) {
    if (count === most) return true
    yield (count === 0 ? '' : ' ') + found[0]
    count += 1
  }
  return false
}

export function measuredWords (text: string, most: number): { length: number, cut: boolean } {
  const words = wordsOf(text, most)
  let length = 0
  let next = words.next()
  for (; next.done !== true; next = words.next()) length += next.value.length
  return { length, cut: next.value }
}

export function truncatedWords (run: Run, value: unknown, count: unknown, end: unknown = '...'): string {
  const text = textOf(run, value)
  const most = Math.max(1, Math.floor(numberOf(count)))
  const { length, cut } = measuredWords(text, most)
  const ending = cut ? textOf(run, end) : ''
  spend(run, 'allocation', length + ending.length)
  let made = ''
  for (const word of wordsOf(text, most)) made += word
  return made + ending
}

export function wellFormed (text: string): string {
  return text.replace(/[\ud800-\udfff]/gu, '\ufffd')
}

export function isHalfPair (letter: string): boolean {
  return letter.length === 1 && letter >= '\ud800' && letter <= '\udfff'
}

export function encodedLength (text: string): number {
  let length = 0
  for (const letter of text) length += encodeURIComponent(isHalfPair(letter) ? '\ufffd' : letter).length
  return length
}

export function urlEncoded (run: Run, value: unknown): string {
  const text = textOf(run, value)
  afford(run, text.length)
  spend(run, 'allocation', encodedLength(text))
  return encodeURIComponent(wellFormed(text))
}
