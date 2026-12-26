import { SYNTAX } from '../diagnostics.js'
import { refuse, type At } from './context.js'

interface Position { start: number, end: number }

const DELIMITER_LENGTH = 2

const insideOf = (written: string): string => {
  const inside = written.slice(DELIMITER_LENGTH, -DELIMITER_LENGTH)
  const from = inside.startsWith('-') ? 1 : 0
  return inside.slice(from, inside.endsWith('-') ? -1 : undefined).trim()
}

// LIQUID.ADAPTER-4
export const requireBare = (position: Position, name: string, at: At): void => {
  const inside = insideOf(at.reading.source.slice(position.start, position.end))
  if (inside !== name) refuse(at, position.start, SYNTAX.invalid(inside))
}

export const requireBareEnd = (tag: { name: string, blockEndPosition?: Position }, at: At): void => {
  if (tag.blockEndPosition !== undefined) requireBare(tag.blockEndPosition, `end${tag.name}`, at)
}

export const requireBareTags = (tag: { name: string, blockStartPosition: Position, blockEndPosition?: Position }, at: At): void => {
  requireBare(tag.blockStartPosition, tag.name, at)
  requireBareEnd(tag, at)
}
