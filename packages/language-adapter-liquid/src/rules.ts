import type { Operator } from './tree.js'

// SDK.RENDER-2
export const RENDER_REFUSED_ELEMENTS: ReadonlySet<string> = new Set([
  'script', 'iframe', 'object', 'embed', 'link', 'base', 'meta', 'frame', 'frameset', 'style'
])

// LIQUID.TEMPLATE-4
export const UNBUILDABLE_ELEMENTS: ReadonlySet<string> = new Set([
  ...RENDER_REFUSED_ELEMENTS, 'svg', 'math', 'template'
])

// LIQUID.OUTPUT-4
export const ADDRESS_ATTRIBUTES: ReadonlySet<string> = new Set(['href', 'src', 'action', 'formaction'])
export const REFUSED_ATTRIBUTES: ReadonlySet<string> = new Set(['srcdoc'])
export const HANDLER_PREFIX = 'on'
export const SCRIPT_SCHEMES: readonly string[] = ['javascript:', 'vbscript:']

export const PASSTHROUGH_VARIABLE = 'passthrough'
export const LOOP_VARIABLE = 'forloop'

// LIQUID.ADAPTER-3
export const LIQUID_WORDS: ReadonlySet<string> = new Set([
  'and', 'blank', 'contains', 'empty', 'false', LOOP_VARIABLE, 'in', 'nil', 'null', 'or', 'true'
])

// LIQUID.TEMPLATE-3
export const RESERVED_VARIABLES: ReadonlySet<string> = new Set([PASSTHROUGH_VARIABLE, ...LIQUID_WORDS])

// LIQUID.ADAPTER-4
export const PLACING_TAGS: ReadonlySet<string> = new Set(['render', 'include', 'section'])

// LIQUID.TEMPLATE-1
export const SUPPORTED_TAGS: ReadonlySet<string> = new Set([
  'if', 'elsif', 'else', 'unless', 'case', 'when', 'for', 'break', 'continue',
  'assign', 'capture', 'raw', 'comment', 'doc', '#'
])

export const COMMENT_TAGS: ReadonlySet<string> = new Set(['comment', 'doc', '#'])

// LIQUID.VALUE-3
export const OPERATORS: ReadonlyMap<string, Operator> = new Map<string, Operator>(
  (['==', '!=', '<', '>', '<=', '>=', 'contains'] as const).map(operator => [operator, operator])
)

// LIQUID.OUTPUT-3
export const CHILD_FILTERS: ReadonlyMap<string, 'keeps' | 'counts'> = new Map([
  ['size', 'counts'], ['first', 'keeps'], ['last', 'keeps'], ['reverse', 'keeps']
])

// LIQUID.TEMPLATE-2
export const MAX_NESTING = 500
