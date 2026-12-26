import { PASSTHROUGH_PARAMETER } from '@genoacms/internal/languageAdapter'
import { propNameIssue, type Attribute, type AttributeType } from '@genoacms/internal/attributes'
import type { ComponentShape, Diagnostic, SignaturePreview } from '@genoacms/internal/languageAdapter'
import { NAME_REFUSALS } from './diagnostics.js'
import { LIQUID_WORDS } from './rules.js'

// LIQUID.ADAPTER-3
const DOC_TYPES: Record<AttributeType, string> = {
  boolean: 'boolean',
  number: 'number',
  string: 'string',
  markdown: 'markdown',
  text: 'string',
  link: 'url[]',
  storageResource: 'url[]',
  documentReference: 'object[]',
  components: 'nodes'
}

export const orderedAttributes = (shape: ComponentShape): Attribute[] =>
  shape.attributeOrder
    .map(reference => shape.attributes[reference])
    .filter((attribute): attribute is Attribute => attribute !== undefined)

const refusalOf = (name: string, declared: ReadonlySet<string>): Diagnostic | undefined => {
  const issue = propNameIssue(name)
  if (issue !== undefined) return NAME_REFUSALS[issue](name)
  if (LIQUID_WORDS.has(name)) return NAME_REFUSALS.liquidWord(name)
  if (declared.has(name)) return NAME_REFUSALS.colliding(name)
  return undefined
}

const parameterLine = (type: string, name: string): string => `  @param {${type}} ${name}`

const docTagOf = (parameters: string[]): string =>
  ['{% doc %}', ...parameters, '{% enddoc %}'].join('\n')

// LIQUID.ADAPTER-3, COMPONENTS.CODE-3
export const signatureOf = (shape: ComponentShape): SignaturePreview => {
  const diagnostics: Diagnostic[] = []
  const declared = new Set<string>()
  const lines: string[] = []

  for (const { name, type } of orderedAttributes(shape)) {
    const refusal = refusalOf(name, declared)
    if (refusal !== undefined) {
      diagnostics.push(refusal)
      continue
    }
    declared.add(name)
    lines.push(parameterLine(DOC_TYPES[type], name))
  }

  lines.push(parameterLine('object', PASSTHROUGH_PARAMETER))
  return { text: docTagOf(lines), diagnostics }
}
