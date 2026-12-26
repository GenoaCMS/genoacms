import { argumentsOf } from '../tree.js'
import type {
  Assign, Attribute, AttributeContent, Capture, Case, Choice, Condition, Content,
  Expression, Filtered, Lookup, Loop, Output
} from '../tree.js'

export interface Scope {
  loops: readonly Loop[]
  capture?: { name: string, loops: readonly Loop[] }
  inValue: boolean
}

export interface Visitor {
  attribute?: (attribute: Attribute) => void
  expression?: (expression: Expression, scope: Scope) => void
  filtered?: (value: Filtered, scope: Scope) => void
  output?: (output: Output, scope: Scope) => void
  assign?: (assign: Assign, scope: Scope) => void
  capture?: (capture: Capture, scope: Scope) => void
  loop?: (loop: Loop, scope: Scope) => void
}

interface Walk { visitor: Visitor, scope: Scope }

export const loopNaming = (scope: Pick<Scope, 'loops'>, name: string): Loop | undefined =>
  scope.loops.findLast(loop => loop.variable === name)

export const eachLookup = (expression: Expression, visit: (lookup: Lookup) => void): void => {
  if (expression.kind !== 'lookup') return
  visit(expression)
  for (const member of expression.members) eachLookup(member, visit)
}

const visitExpression = (expression: Expression, { visitor, scope }: Walk): void => {
  visitor.expression?.(expression, scope)
}

const walkFiltered = (value: Filtered, walk: Walk): void => {
  visitExpression(value.expression, walk)
  for (const filter of value.filters) {
    for (const argument of argumentsOf(filter)) visitExpression(argument, walk)
  }
  walk.visitor.filtered?.(value, walk.scope)
}

const walkCondition = (condition: Condition, walk: Walk): void => {
  switch (condition.kind) {
    case 'and':
    case 'or':
      walkCondition(condition.left, walk)
      walkCondition(condition.right, walk)
      return
    case 'not': return walkCondition(condition.condition, walk)
    case 'truthy': return visitExpression(condition.expression, walk)
    case 'compare':
      visitExpression(condition.left, walk)
      if (typeof condition.right !== 'string') visitExpression(condition.right, walk)
  }
}

const walkChoice = <Child>(choice: Choice<Child>, walk: Walk, walkChild: (child: Child, walk: Walk) => void): void => {
  for (const branch of choice.branches) {
    if (branch.condition !== undefined) walkCondition(branch.condition, walk)
    for (const child of branch.children) walkChild(child, walk)
  }
}

const walkCase = <Child>(node: Case<Child>, walk: Walk, walkChild: (child: Child, walk: Walk) => void): void => {
  visitExpression(node.value, walk)
  for (const branch of node.branches) {
    for (const value of branch.values) if (typeof value !== 'string') visitExpression(value, walk)
    for (const child of branch.children) walkChild(child, walk)
  }
  for (const child of node.otherwise) walkChild(child, walk)
}

const walkAttribute = (content: AttributeContent, walk: Walk): void => {
  switch (content.kind) {
    case 'choice': return walkChoice(content, walk, walkAttribute)
    case 'case': return walkCase(content, walk, walkAttribute)
    case 'attribute':
      walk.visitor.attribute?.(content)
      walkContents(content.value, { ...walk, scope: { ...walk.scope, inValue: true } })
  }
}

const walkLoop = (loop: Loop, walk: Walk): void => {
  const { items, limit, skip } = loop
  const written = 'kind' in items ? [items] : [items.from, items.to]
  for (const expression of [...written, limit, skip]) {
    if (expression !== undefined) visitExpression(expression, walk)
  }
  walk.visitor.loop?.(loop, walk.scope)
  walkContents(loop.children, { ...walk, scope: { ...walk.scope, loops: [...walk.scope.loops, loop] } })
  walkContents(loop.otherwise, walk)
}

const walkContent = (content: Content, walk: Walk): void => {
  const { visitor, scope } = walk
  switch (content.kind) {
    case 'output':
      walkFiltered(content.value, walk)
      visitor.output?.(content, scope)
      return
    case 'element':
      for (const attribute of content.attributes) walkAttribute(attribute, walk)
      return walkContents(content.children, walk)
    case 'choice': return walkChoice(content, walk, walkContent)
    case 'case': return walkCase(content, walk, walkContent)
    case 'loop': return walkLoop(content, walk)
    case 'assign':
      walkFiltered(content.value, walk)
      visitor.assign?.(content, scope)
      return
    case 'capture':
      walkContents(content.children, { ...walk, scope: { ...scope, capture: { name: content.name, loops: scope.loops } } })
      visitor.capture?.(content, scope)
  }
}

const walkContents = (contents: Content[], walk: Walk): void => {
  for (const content of contents) walkContent(content, walk)
}

export const walkTemplate = (template: Content[], visitor: Visitor): void => {
  walkContents(template, { visitor, scope: { loops: [], inValue: false } })
}
