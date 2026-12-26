import { NodeTypes, type LiquidTag } from '@shopify/liquid-html-parser'
import { SYNTAX } from '../diagnostics.js'
import type { Content } from '../tree.js'
import { refuseMarkup } from './blocks.js'
import { bodySpanOf } from './branches.js'
import { refuse, type At } from './context.js'
import { readFiltered } from './expressions.js'
import type { Span } from './segments.js'

// LIQUID.TEMPLATE-3
const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

export const checkVariableName = (name: string, offset: number, at: At): void => {
  if (!VARIABLE_NAME.test(name)) refuse(at, offset, SYNTAX.variableName)
}

export const readAssign = (tag: LiquidTag, at: At): Content[] => {
  const offset = tag.position.start
  const { markup } = tag
  if (typeof markup === 'string' || markup === null || Array.isArray(markup) || markup.type !== NodeTypes.AssignMarkup) {
    refuseMarkup(tag, offset, at)
    return []
  }
  checkVariableName(markup.name, offset, at)
  return [{ kind: 'assign', offset, name: markup.name, value: readFiltered(markup.value, at) }]
}

const captureNameOf = (tag: LiquidTag): string | undefined => {
  const { markup } = tag
  if (typeof markup === 'string' || markup === null || Array.isArray(markup)) return undefined
  if (markup.type !== NodeTypes.VariableLookup || markup.name === null) return undefined
  return markup.lookups.length === 0 ? markup.name : undefined
}

export const readCapture = (
  tag: LiquidTag, at: At, readBody: (nodes: NonNullable<LiquidTag['children']>, span: Span) => Content[]
): Content[] => {
  const offset = tag.position.start
  const name = captureNameOf(tag)
  if (name === undefined) {
    refuseMarkup(tag, offset, at)
    return []
  }
  checkVariableName(name, offset, at)
  return [{ kind: 'capture', offset, name, children: readBody(tag.children ?? [], bodySpanOf(tag)) }]
}
