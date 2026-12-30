import { DecoratorKind, NodeKind } from 'assemblyscript'

const SOURCE = 'component.ts'
const LOOPS: number[] = [NodeKind.Do, NodeKind.For, NodeKind.ForOf, NodeKind.While]
const OPERATORS: number[] = [DecoratorKind.Operator, DecoratorKind.OperatorBinary, DecoratorKind.OperatorPrefix, DecoratorKind.OperatorPostfix]

interface ParsedNode {
  kind: number
  range: { start: number }
  text?: string
  decoratorKind?: number
  body?: ParsedNode
  statements?: ParsedNode[]
  expression?: ParsedNode
  property?: ParsedNode
}

interface Parser {
  sources: Array<ParsedNode & { normalizedPath: string }>
}

class ParsedOtherwise extends Error {
  constructor (readonly path: string, readonly start: number) {
    super('The compiler reads this code otherwise than TypeScript does. Write it another way.')
  }
}

const isNode = (value: unknown): value is ParsedNode =>
  typeof value === 'object' && value !== null && 'kind' in value && 'range' in value

const nodesIn = (value: unknown): ParsedNode[] => {
  if (Array.isArray(value)) return value.flatMap(nodesIn)
  return isNode(value) ? [value] : []
}

const isSpending = (statement: ParsedNode | undefined): boolean => {
  const call = statement?.kind === NodeKind.Expression ? statement.expression : undefined
  return call?.kind === NodeKind.Call && call.expression?.text === '__spend'
}

const spendingOf = (loop: ParsedNode): ParsedNode | undefined => {
  const first = loop.body?.statements?.[0]
  return isSpending(first) ? first : undefined
}

const isUncountedLoop = (node: ParsedNode): boolean =>
  LOOPS.includes(node.kind) && spendingOf(node) === undefined

const isOwnName = ({ kind, text }: ParsedNode): boolean =>
  kind === NodeKind.Identifier && text?.startsWith('__') === true

const unwrapped = (node: ParsedNode | undefined): ParsedNode | undefined =>
  node?.kind === NodeKind.Parenthesized ? unwrapped(node.expression) : node

const reservesMemory = ({ kind, expression, property }: ParsedNode): boolean =>
  kind === NodeKind.PropertyAccess && property?.text === 'data' && unwrapped(expression)?.text === 'memory'

const isForeignDecorator = ({ kind, decoratorKind = -1 }: ParsedNode): boolean =>
  kind === NodeKind.Decorator && !OPERATORS.includes(decoratorKind)

const isRefused = (node: ParsedNode): boolean =>
  isUncountedLoop(node) || isOwnName(node) || reservesMemory(node) || isForeignDecorator(node) || node.kind === NodeKind.Import

const childrenOf = (node: ParsedNode, skipped: ReadonlySet<ParsedNode>): ParsedNode[] =>
  Object.values(node).flatMap(nodesIn).filter(child => !skipped.has(child))

const requireAsTypeScriptReadsIt = (source: ParsedNode): void => {
  const pending = [source]
  const skipped = new Set<ParsedNode>()
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    if (isRefused(node)) throw new ParsedOtherwise(SOURCE, node.range.start)
    const spending = LOOPS.includes(node.kind) ? spendingOf(node) : undefined
    if (spending !== undefined) skipped.add(spending)
    skipped.add(node)
    pending.push(...childrenOf(node, skipped))
  }
}

// WASM.SOURCE-3, WASM.MODULE-5
const checkParsed = {
  afterParse ({ sources }: Parser): void {
    for (const source of sources) if (source.normalizedPath === SOURCE) requireAsTypeScriptReadsIt(source)
  }
}

export { checkParsed, ParsedOtherwise }
