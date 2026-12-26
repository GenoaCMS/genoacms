import type { Diagnostic, DiagnosticSeverity } from '@genoacms/internal/languageAdapter'
import { PLACING_TAGS } from './rules.js'

export interface Located { offset: number, diagnostic: Diagnostic }

export type LiquidRule =
  | 'syntax'
  | 'unsupported-tag'
  | 'unknown-variable'
  | 'reserved-variable'
  | 'unknown-filter'
  | 'filter-arguments'
  | 'date-format'
  | 'unsupported-element'
  | 'refused-attribute'
  | 'script-url'
  | 'misplaced-child'

const PLACING_ADVICE = ' Give this component a slot, and choose its children on the page.'

// LIQUID.ADAPTER-4
const MESSAGES: Record<LiquidRule, (name: string) => string> = {
  syntax: found => found,
  'unsupported-tag': name => `The tag "${name}" is not supported.${PLACING_TAGS.has(name) ? PLACING_ADVICE : ''}`,
  'unknown-variable': name => `There is no variable "${name}" here.`,
  'reserved-variable': name => `"${name}" is reserved and cannot be assigned.`,
  'unknown-filter': name => `There is no filter "${name}".`,
  'filter-arguments': name => `The filter "${name}" does not take these arguments.`,
  'date-format': format => `The date format "${format}" is not supported.`,
  'unsupported-element': name => `A template cannot build <${name}>.`,
  'refused-attribute': name => `The attribute "${name}" is not allowed in a template.`,
  'script-url': name => `The attribute "${name}" may not hold a script address.`,
  'misplaced-child': name => `"${name}" holds child components, which can stand only between elements.`
}

// LIQUID.ADAPTER-4
export const SYNTAX = {
  invalid: (markup: string) => `"${markup}" is not valid Liquid.`,
  tooDeep: 'The template is nested too deeply.',
  unclosedElement: 'An element is not closed where it is opened.',
  strayClosingTag: 'A closing tag has no opening tag beside it.',
  selfClosed: 'Only a void element can end with "/>".',
  unclosedComment: 'A comment has no end.',
  frontMatter: 'A template has no front matter.',
  doctype: 'A template has no doctype.',
  inTag: 'A tag holds something that is not an attribute.',
  joinedAttribute: 'Expected white space after an unquoted value.',
  elementName: 'Expected an element name written out: a letter, then letters, digits or "-".',
  attributeName: 'Expected an attribute name written out: a letter or "_", then letters, digits, "_", "-", "." or ":".',
  variableName: 'Expected a name of ASCII letters, digits or "_" that does not start with a digit.',
  comparisonOutsideCondition: 'A comparison stands only in a condition.',
  rangeOutsideLoop: 'A range stands only in a "for".',
  blankness: '"empty" and "blank" stand only beside "==" or "!=", or in a "when".',
  comparator: 'Expected one of ==, !=, <, >, <=, >= and contains.',
  unnamedLookup: 'Expected a variable name before "[".',
  loopArgument: 'A "for" takes "reversed", then "limit" and "offset", each once.',
  offsetContinue: '"offset: continue" is not supported.',
  outOfPlace: (tag: string) => `The tag "${tag}" is out of place.`,
  beforeWhen: 'Only white space may stand before the first "when".',
  elementInCapture: 'An element cannot stand inside "capture".',
  inValue: (tag: string) => `The tag "${tag}" cannot stand in an attribute value.`,
  aroundAttributes: (tag: string) => `The tag "${tag}" cannot stand around or between attributes.`,
  computedAttribute: 'The name of an attribute is written out, never computed.',
  unreadable: 'Expected an element, a text or a Liquid tag.'
}

export const fault = (offset: number, rule: LiquidRule, name: string): Located => ({
  offset,
  diagnostic: { type: 'language-rule', severity: 'fatal', rule, message: MESSAGES[rule](name) }
})

export const syntaxFault = (offset: number, found: string): Located => fault(offset, 'syntax', found)

// LIQUID.ADAPTER-6
const loopBound = (offset: number, severity: DiagnosticSeverity, message: string): Located => ({
  offset,
  diagnostic: { type: 'security-rule', rule: 'SAST-07', severity, message }
})

export const unboundedNumber = (offset: number, name: string, limit: 'minimum' | 'maximum'): Located =>
  loopBound(offset, 'fatal', `"${name}" decides how often a loop runs, so its attribute needs a ${limit}.`)

export const unboundedPassthrough = (offset: number): Located =>
  loopBound(offset, 'warning', 'A value of passthrough decides how often a loop runs, and nothing limits it.')

const unplaced = (rule: string, message: string): Diagnostic =>
  ({ type: 'language-rule', severity: 'fatal', rule, message })

// LIQUID.ADAPTER-3, COMPONENTS.CODE-3
export const NAME_REFUSALS = {
  missing: (): Diagnostic => unplaced('unnameable-attribute',
    'One attribute has no prop name yet. Set one in the registrar, and it becomes a parameter.'),
  invalid: (name: string): Diagnostic => unplaced('unnameable-attribute',
    `The prop name "${name}" cannot be a parameter name. A prop name must start with an ASCII letter and ` +
    'contain only ASCII letters, digits, or underscores.'),
  reserved: (name: string): Diagnostic => unplaced('reserved-parameter-name',
    `The prop name "${name}" is reserved and cannot name a parameter. Choose another prop name.`),
  liquidWord: (name: string): Diagnostic => unplaced('reserved-parameter-name',
    `The prop name "${name}" is a reserved word in Liquid and cannot name a variable. Choose another prop name.`),
  colliding: (name: string): Diagnostic => unplaced('colliding-attribute-names',
    `More than one attribute has the prop name "${name}". Each attribute must have a unique prop name.`)
}

export const notImplemented = (message: string): Diagnostic => unplaced('not-implemented', message)

export const compilationFailed = (message: string): Diagnostic => unplaced('compilation-failed', message)

// LIQUID.ADAPTER-2
export const unsupportedPlatform = (platform: string): Diagnostic =>
  unplaced('unsupported-platform', `The Liquid adapter compiles for 'web-esmodule', not '${platform}'`)

const lineStartsOf = (source: string): number[] => {
  const starts = [0]
  for (let at = source.indexOf('\n'); at !== -1; at = source.indexOf('\n', at + 1)) starts.push(at + 1)
  return starts
}

const lineIndexOf = (starts: number[], offset: number): number => {
  let low = 0
  let high = starts.length - 1
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (starts[middle] <= offset) low = middle
    else high = middle - 1
  }
  return low
}

export const placedIn = (source: string, located: Located[]): Diagnostic[] => {
  const starts = lineStartsOf(source)
  return [...located].sort((a, b) => a.offset - b.offset).map(({ offset, diagnostic }) => {
    const line = lineIndexOf(starts, offset)
    return { ...diagnostic, line: line + 1, column: offset - starts[line] + 1 }
  })
}

export const offsetAt = (source: string, line: number, column: number): number => {
  const starts = lineStartsOf(source)
  const start = starts[Math.min(Math.max(line, 1), starts.length) - 1]
  return Math.min(start + Math.max(column, 1) - 1, source.length)
}
