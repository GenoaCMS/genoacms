export type Content =
  | { kind: 'text', text: string }
  | Output
  | Element
  | Choice<Content>
  | Case<Content>
  | Loop
  | Assign
  | Capture
  | { kind: 'break' | 'continue' }

export interface Output { kind: 'output', offset: number, value: Filtered }

export interface Element {
  kind: 'element'
  offset: number
  name: string
  attributes: AttributeContent[]
  children: Content[]
}

export interface Assign { kind: 'assign', offset: number, name: string, value: Filtered }

export interface Capture { kind: 'capture', offset: number, name: string, children: Content[] }

export interface Attribute { kind: 'attribute', offset: number, name: string, value: Content[] }

export type AttributeContent =
  | Attribute
  | Choice<AttributeContent>
  | Case<AttributeContent>

// LIQUID.TEMPLATE-1
export interface Choice<Child> { kind: 'choice', branches: Array<Branch<Child>> }

export interface Branch<Child> { condition?: Condition, children: Child[] }

export interface Case<Child> {
  kind: 'case'
  value: Expression
  branches: Array<When<Child>>
  otherwise: Child[]
}

export interface When<Child> { values: Array<Expression | Blankness>, children: Child[] }

export interface Loop {
  kind: 'loop'
  offset: number
  variable: string
  items: Expression | Range
  reversed: boolean
  limit?: Expression
  skip?: Expression
  children: Content[]
  otherwise: Content[]
}

export interface Range { from: Expression, to: Expression }

export interface Literal { kind: 'literal', value: string | number | boolean | null }

export interface Lookup { kind: 'lookup', offset: number, name: string, members: Expression[] }

export type Expression = Literal | Lookup

export interface Filtered { expression: Expression, filters: Filter[] }

export interface Filter { offset: number, name: string, positional: Expression[], named: NamedArgument[] }

export interface NamedArgument { name: string, value: Expression }

export const argumentsOf = ({ positional, named }: Filter): Expression[] =>
  [...positional, ...named.map(argument => argument.value)]

export type Blankness = 'empty' | 'blank'

export type Operator = '==' | '!=' | '<' | '>' | '<=' | '>=' | 'contains'

export type Condition =
  | { kind: 'and' | 'or', left: Condition, right: Condition }
  | { kind: 'not', condition: Condition }
  | { kind: 'compare', operator: Operator, left: Expression, right: Expression | Blankness }
  | { kind: 'truthy', expression: Expression }
