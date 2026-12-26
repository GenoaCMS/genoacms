import type { Content, Filtered, Output } from '../tree.js'
import { writeCase, writeChoice } from './branches.js'
import { writeCollected } from './collected.js'
import { writeAll, type At } from './context.js'
import { writeElement } from './elements.js'
import { writeFiltered } from './filters.js'
import { literal, variable } from './literals.js'
import { writeLoop } from './loops.js'

const writeText = (text: string, { sink }: At): string =>
  sink.kind === 'nodes'
    ? `write(run, ${sink.parent}, ${literal(text)})`
    : `${sink.variable} += spent(run, ${literal(text)})`

const writeShown = (value: string, { sink }: At): string =>
  sink.kind === 'nodes'
    ? `output(run, ${sink.parent}, ${value})`
    : `${sink.variable} += shown(run, ${value})`

// LIQUID.OUTPUT-2
const formattedSource = ({ expression, filters }: Filtered, at: At): string | undefined => {
  if (filters.length > 0 || expression.kind !== 'lookup' || expression.members.length > 0) return undefined
  return at.writing.formattable.get(expression.name)
}

const writeOutput = ({ value }: Output, at: At): string[] => {
  const html = formattedSource(value, at)
  if (html !== undefined && at.sink.kind === 'nodes') return [`formatted(run, ${at.sink.parent}, ${html})`]
  const { lines, result } = writeFiltered(value, at)
  return [...lines, writeShown(result, at)]
}

const parentOf = ({ sink }: At): string => {
  if (sink.kind === 'nodes') return sink.parent
  throw new Error('an element stands only between elements')
}

export const writeContent = (content: Content, at: At): string[] => {
  switch (content.kind) {
    case 'text': return [writeText(content.text, at)]
    case 'output': return writeOutput(content, at)
    case 'element': return writeElement(content, parentOf(at), at, writeContent)
    case 'choice': return writeChoice(content, at, writeContent)
    case 'case': return writeCase(content, at, writeContent)
    case 'loop': return writeLoop(content, at, writeContent)
    case 'break':
    case 'continue': return [content.kind]
    case 'assign': {
      const { lines, result } = writeFiltered(content.value, at)
      return [...lines, `${variable(content.name)} = ${result}`]
    }
    case 'capture': return writeCollected(
      content.children,
      at,
      inner => writeAll(content.children, inner, writeContent),
      text => `${variable(content.name)} = ${text}`
    )
  }
}
