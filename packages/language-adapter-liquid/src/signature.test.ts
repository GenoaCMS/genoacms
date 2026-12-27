import { describe, it, expect } from 'vitest'
import { createLanguageAdapter } from './index.js'
import { compile, diagnosticsOf } from './testing/analyze.js'
import { render } from './testing/render.js'
import { shapeOf, string, variable, type Variable } from './testing/shapes.js'

const signatureOf = async (variables: Variable[]) =>
  await createLanguageAdapter().emitSignature({ shape: shapeOf(variables), platform: 'web-esmodule' })

const docTag = (...parameters: string[]): string =>
  ['{% doc %}', ...parameters.map(parameter => `  @param ${parameter}`), '{% enddoc %}'].join('\n')

const EVERY_TYPE: Variable[] = [
  variable('dark', 'boolean'),
  variable('count', 'number'),
  variable('title', 'string'),
  variable('intro', 'markdown'),
  variable('lead', 'text'),
  variable('buttons', 'link'),
  variable('images', 'storageResource'),
  variable('posts', 'documentReference'),
  variable('cards', 'components')
]

// LIQUID.ADAPTER-3, COMPONENTS.CODE-3
const missing = { rule: 'unnameable-attribute', message: 'One attribute has no prop name yet. Set one in the registrar, and it becomes a parameter.' }

const invalid = (name: string) => ({
  rule: 'unnameable-attribute',
  message: `The prop name "${name}" cannot be a parameter name. A prop name must start with an ASCII letter and contain only ASCII letters, digits, or underscores.`
})

const reserved = (name: string) => ({
  rule: 'reserved-parameter-name',
  message: `The prop name "${name}" is reserved and cannot name a parameter. Choose another prop name.`
})

const liquidWord = (name: string) => ({
  rule: 'reserved-parameter-name',
  message: `The prop name "${name}" is a reserved word in Liquid and cannot name a variable. Choose another prop name.`
})

const colliding = (name: string) => ({
  rule: 'colliding-attribute-names',
  message: `More than one attribute has the prop name "${name}". Each attribute must have a unique prop name.`
})

const RESERVED_NAMES = [
  'key', 'ref', 'is', 'passthrough', 'constructor', 'hasOwnProperty', 'isPrototypeOf',
  'propertyIsEnumerable', 'toLocaleString', 'toString', 'valueOf'
]

const LIQUID_WORDS = ['and', 'blank', 'contains', 'empty', 'false', 'forloop', 'in', 'nil', 'null', 'or', 'true']

const REFUSED_NAMES = [
  { name: 'an empty name', propName: '', expected: missing },
  ...['1st', '_hidden', 'with-dash', 'with space', 'café'].map(propName => ({ name: propName, propName, expected: invalid(propName) })),
  ...RESERVED_NAMES.map(propName => ({ name: propName, propName, expected: reserved(propName) })),
  ...LIQUID_WORDS.map(propName => ({ name: propName, propName, expected: liquidWord(propName) })),
  { name: 'a doubled name', propName: 'first', expected: colliding('first') }
]

describe('the signature', () => {
  it('LIQUID.ADAPTER-3: the signature names each attribute in order, with its type', async () => {
    const signature = await signatureOf(EVERY_TYPE)

    expect(signature.diagnostics).toStrictEqual([])
    expect(signature.text).toBe(docTag(
      '{boolean} dark', '{number} count', '{string} title', '{markdown} intro', '{string} lead',
      '{url[]} buttons', '{url[]} images', '{object[]} posts', '{nodes} cards', '{object} passthrough'
    ))
  })

  it('LIQUID.ADAPTER-3: a component without attributes has passthrough only', async () => {
    const signature = await signatureOf([])

    expect(signature.diagnostics).toStrictEqual([])
    expect(signature.text).toBe(docTag('{object} passthrough'))
  })

  it.each(REFUSED_NAMES)('LIQUID.ADAPTER-3: a name that cannot name a variable is refused: $name', async ({ propName, expected }) => {
    const signature = await signatureOf([string('first'), string(propName)])

    expect(signature.text).toBe(docTag('{string} first', '{object} passthrough'))
    expect(signature.diagnostics).toStrictEqual([{ type: 'language-rule', severity: 'fatal', ...expected }])
  })

  it('LIQUID.ADAPTER-3: a word of JavaScript can name a variable', async () => {
    const names = ['class', 'dom', 'bridge', 'document', 'fragment']
    const variables = names.map(name => string(name, `<${name}>`))

    const signature = await signatureOf(variables)
    const rendered = await render(`<p>${names.map(name => `{{ ${name} }}`).join('')}</p>`, { variables })

    expect(signature).toStrictEqual({ text: docTag(...names.map(name => `{string} ${name}`), '{object} passthrough'), diagnostics: [] })
    expect(rendered.text).toBe('<class><dom><bridge><document><fragment>')
  })

  it('LIQUID.ADAPTER-3, LIQUID.ADAPTER-4: a wrong shape is reported alone', async () => {
    const variables = [string('empty')]
    const template = '<p>{{ missing }}</p>'
    const expected = [{ type: 'language-rule', severity: 'fatal', ...liquidWord('empty') }]

    const analyzed = await diagnosticsOf(template, variables)
    const compiled = await compile(template, variables)

    expect(analyzed).toStrictEqual(expected)
    expect(compiled.diagnostics).toStrictEqual(expected)
    expect(compiled.executableCode).toBeUndefined()
  })
})
