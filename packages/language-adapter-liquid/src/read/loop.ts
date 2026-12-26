import { NodeTypes, type ForMarkup, type LiquidNamedArgument, type LiquidTag } from '@shopify/liquid-html-parser'
import { SYNTAX } from '../diagnostics.js'
import type { Content, Expression, Loop } from '../tree.js'
import { refuseMarkup, type ReadBody } from './blocks.js'
import { requireBare } from './bare.js'
import { branchesOf, type ReadBranch } from './branches.js'
import { refuse, type At } from './context.js'
import { readExpression } from './expressions.js'
import { checkVariableName } from './variables.js'

type Bounds = Pick<Loop, 'limit' | 'skip'>

const ARGUMENTS: ReadonlyMap<string, keyof Bounds> = new Map([['limit', 'limit'], ['offset', 'skip']])

const isContinue = (value: Expression): boolean =>
  value.kind === 'lookup' && value.name === 'continue' && value.members.length === 0

const readArguments = (args: LiquidNamedArgument[], at: At): Bounds => {
  const bounds: Bounds = {}
  for (const argument of args) {
    const offset = argument.position.start
    const key = ARGUMENTS.get(argument.name)
    if (key === undefined || bounds[key] !== undefined) {
      refuse(at, offset, SYNTAX.loopArgument)
      continue
    }
    const value = readExpression(argument.value, at)
    if (key === 'skip' && isContinue(value)) refuse(at, offset, SYNTAX.offsetContinue)
    else bounds[key] = value
  }
  return bounds
}

// LIQUID.VALUE-4
const readItems = (collection: ForMarkup['collection'], at: At): Loop['items'] => {
  if (collection.type !== NodeTypes.Range) return readExpression(collection, at)
  return { from: readExpression(collection.start, at), to: readExpression(collection.end, at) }
}

const forMarkupOf = (tag: LiquidTag): ForMarkup | undefined => {
  const { markup } = tag
  if (typeof markup === 'string' || markup === null || Array.isArray(markup)) return undefined
  return markup.type === NodeTypes.ForMarkup ? markup : undefined
}

const checkBranches = ([, ...branches]: ReadBranch[], at: At): void => {
  branches.forEach(({ branch, offset }, index) => {
    if (index === 0 && branch.name === 'else') requireBare(branch.blockStartPosition, 'else', at)
    else refuse(at, offset, SYNTAX.outOfPlace(branch.name ?? ''))
  })
}

export const readLoop = (
  tag: LiquidTag, at: At, readBody: ReadBody<Content>, readOtherwise: ReadBody<Content>
): Content[] => {
  const offset = tag.position.start
  const markup = forMarkupOf(tag)
  if (markup === undefined) {
    refuseMarkup(tag, offset, at)
    return []
  }

  checkVariableName(markup.variableName, offset, at)
  const items = readItems(markup.collection, at)
  const bounds = readArguments(markup.args, at)
  const branches = branchesOf(tag)
  checkBranches(branches, at)
  const [body, ...rest] = branches

  return [{
    kind: 'loop',
    offset,
    variable: markup.variableName,
    items,
    reversed: markup.reversed,
    ...bounds,
    children: body === undefined ? [] : readBody(body),
    otherwise: rest.flatMap(readOtherwise)
  }]
}
