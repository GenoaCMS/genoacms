import { LiquidHTMLASTParsingError, toLiquidHtmlAST, type DocumentNode } from '@shopify/liquid-html-parser'
import { offsetAt, SYNTAX, syntaxFault, type Located } from './diagnostics.js'
import { readContent } from './read/content.js'
import type { At, Reading } from './read/context.js'
import { untrimmed } from './read/segments.js'
import type { Content } from './tree.js'

export interface ReadTemplate { template: Content[], diagnostics: Located[] }

const parse = (source: string): DocumentNode =>
  toLiquidHtmlAST(source, { mode: 'tolerant', allowUnclosedDocumentNode: false })

const readDocument = (source: string): ReadTemplate => {
  const reading: Reading = { source, faults: [], depth: 0 }
  const at: At = { reading, place: 'content', inLoop: false }
  const template = readContent(parse(source).children, untrimmed(0, source.length), at)
  return { template, diagnostics: reading.faults }
}

// LIQUID.ADAPTER-4
const unread = (source: string, error: unknown): ReadTemplate => {
  if (error instanceof LiquidHTMLASTParsingError) {
    const { line, column } = error.loc?.start ?? { line: 1, column: 1 }
    const [message] = error.message.split('\n')
    return { template: [], diagnostics: [syntaxFault(offsetAt(source, line, column), message)] }
  }
  if (error instanceof RangeError) return { template: [], diagnostics: [syntaxFault(0, SYNTAX.tooDeep)] }
  throw error
}

export const readTemplate = (source: string): ReadTemplate => {
  try {
    return readDocument(source)
  } catch (error) {
    return unread(source, error)
  }
}
