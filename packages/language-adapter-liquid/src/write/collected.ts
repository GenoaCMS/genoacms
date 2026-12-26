import type { Content } from '../tree.js'
import { fresh, type At } from './context.js'
import { holdsJump } from './usage.js'

// LIQUID.TEMPLATE-1, LIQUID.VALUE-4
export const writeCollected = (
  contents: Content[], at: At, write: (inner: At) => string[], keep: (text: string) => string
): string[] => {
  const text = fresh(at, 't')
  const body = write({ ...at, sink: { kind: 'text', variable: text } })
  const declared = `let ${text} = ''`
  if (!holdsJump(contents)) return [declared, ...body, keep(text)]
  return [declared, 'try {', ...body, '} finally {', keep(text), '}']
}
