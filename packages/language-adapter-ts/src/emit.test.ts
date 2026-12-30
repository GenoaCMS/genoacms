import { describe, it, expect } from 'vitest'
import type { Attribute, ComponentHeaderAttributes } from '@genoacms/internal/attributes'
import type { ComponentShape } from '@genoacms/internal/languageAdapter'
import { assemble, runtimeType, signatureOf } from './emit.js'

/**
 * Emitting the entry function a body is wrapped in.
 *
 * The property worth protecting is that **the header is the only statement of a component's shape**.
 * Everything here follows from that: the parameter list comes from `attributeOrder` and nothing
 * else, so there is no second place for it to drift.
 */

/** An attribute whose prop name and label are one identifier, for tests that do not tell them apart. */
const attribute = (uid: string, name: string, type: Attribute['type']): Attribute =>
  ({ uid, name, type, schema: { title: name, description: '', required: false } } as Attribute)

const propAttribute = (uid: string, name: string, title: string, type: Attribute['type'] = 'string'): Attribute =>
  ({ uid, name, type, schema: { title, description: '', required: false } } as Attribute)

const shapeOf = (...attributes: Attribute[]): ComponentShape => {
  const byUid: ComponentHeaderAttributes = {}
  for (const each of attributes) byUid[each.uid] = each
  return { attributes: byUid, attributeOrder: attributes.map(each => each.uid) }
}

describe('the emitted signature', () => {
  it('is a fixed name and a default export, whatever the component is called', async () => {
    // A component's name is a label a person reads. It used to be the identifier its source had to
    // declare too, which is why a component named `my-hero` could be created and never published.
    const { source } = assemble('return heading', shapeOf(attribute('a', 'heading', 'string')))

    expect(source).toContain('export default function component (')
  })

  it('declares parameters in attributeOrder, not in whatever order the record iterates', async () => {
    // A consumer calls positionally, so any other order produces a component that runs and is wrong,
    // with every value in the wrong parameter and nothing failing to say so.
    const first = attribute('a', 'alpha', 'string')
    const second = attribute('b', 'beta', 'number')
    const shape = shapeOf(first, second)
    shape.attributeOrder = ['b', 'a']

    const { source } = assemble('return null', shape)

    expect(source.indexOf('beta')).toBeLessThan(source.indexOf('alpha'))
  })

  it('gives a component with no attributes the capability parameter alone', async () => {
    const { source } = assemble('return 1', shapeOf())

    expect(source).toContain('passthrough: Record<string, unknown> = {}')
    expect(source).toContain('export default function component (')
  })

  it('puts the capability parameter last, after every attribute', async () => {
    // The attributes ahead of it are addressed by position, so anywhere but last would shift them.
    const { source } = assemble(
      'return 1',
      shapeOf(attribute('a', 'heading', 'string'), attribute('b', 'body', 'text'))
    )
    const signature = source.slice(0, source.indexOf(') {'))

    expect(signature.indexOf('heading')).toBeLessThan(signature.indexOf('passthrough'))
    expect(signature.indexOf('body')).toBeLessThan(signature.indexOf('passthrough'))
  })

  it('defaults it, so a component is callable without one', async () => {
    // A consumer that grants nothing, or a test calling the component directly, still gets an object
    // rather than undefined — which is what saves every author from writing a presence check.
    const { source } = assemble('return 1', shapeOf(attribute('a', 'heading', 'string')))

    expect(source).toContain('= {}')
  })

  it('refuses an attribute that would take the reserved name', async () => {
    const { diagnostics } = assemble('return 1', shapeOf(attribute('a', 'passthrough', 'string')))

    expect(diagnostics).toMatchObject([{ severity: 'fatal', rule: 'reserved-parameter-name' }])
  })

  it('names the attribute in that refusal, so the author knows which to rename', async () => {
    const { diagnostics } = assemble('return 1', shapeOf(attribute('a', 'passthrough', 'string')))

    expect(diagnostics[0].message).toContain('passthrough')
  })

  it('allows a name differing only in case, which becomes a different parameter', async () => {
    // The reservation is of an identifier, not of a word. `Passthrough` compiles beside
    // `passthrough` without colliding, so refusing it would cost an author a name for no reason.
    const { source, diagnostics } = assemble('return 1', shapeOf(attribute('a', 'Passthrough', 'string')))

    expect(diagnostics).toEqual([])
    expect(source).toContain('Passthrough: string')
  })

  it('wraps the body verbatim', async () => {
    const { source } = assemble('  const x = 1\n  return x', shapeOf())

    expect(source).toContain('  const x = 1\n  return x')
  })
})

describe('the runtime type an author receives', () => {
  it('is the value, not the constraint encoding it used to carry', async () => {
    // A constrained string is still a string. The pattern, maximum and default live in the header
    // now, and putting the CMS's validation vocabulary in the signature helps nobody writing code.
    const { source } = assemble('return heading', shapeOf(attribute('a', 'heading', 'string')))

    expect(source).toContain('heading: string')
    expect(source).not.toContain('StringAttribute')
  })

  it('maps every attribute type', async () => {
    const types: Array<[Attribute['type'], string]> = [
      ['boolean', 'boolean'],
      ['number', 'number'],
      ['string', 'string'],
      ['text', 'string'],
      ['markdown', 'string'],
      ['link', 'readonly string[]'],
      ['storageResource', 'readonly string[]'],
      // A rendered child is a DOM node, settled by the SDK once it could render a tree. It stood at
      // `unknown[]` until then rather than being guessed at, because a guess would have landed in
      // the signature of every component anyone writes.
      ['components', 'readonly Node[]']
    ]
    for (const [type, expected] of types) expect(runtimeType(type)).toBe(expected)
  })

  it('hands a slot to the author as an array they may read and not rearrange', async () => {
    // The array belongs to the renderer. A component that sorted or spliced it would be editing the
    // composition's structure from inside one of its nodes, and the next render would not remember it.
    expect(runtimeType('components')).toBe('readonly Node[]')
  })

  it('COMPONENTS.CODE-3: a document reference parameter is a read-only list of documents', async () => {
    const { text } = signatureOf(shapeOf(attribute('a', 'authors', 'documentReference' as Attribute['type'])))

    expect(text).toContain('authors: readonly unknown[]')
  })
})

describe('what the emitter refuses', () => {
  it('says nothing about a shape it can emit', async () => {
    // Paired with the refusals: a check that refuses everything passes a deny test just as happily.
    const { diagnostics } = assemble('return null', shapeOf(
      attribute('a', 'heading', 'string'),
      attribute('b', 'visible', 'boolean')
    ))

    expect(diagnostics).toEqual([])
  })
})

describe('where the author\'s body starts', () => {
  it('counts the prologue so a diagnostic can be reported where the author sees it', async () => {
    // Without this every error in the editor points at a line the author did not write — and for a
    // short body, at one that does not exist.
    const { source, prologueLines } = assemble('return heading', shapeOf(
      attribute('a', 'heading', 'string')
    ))

    const lines = source.split('\n')
    expect(lines[prologueLines]).toBe('return heading')
  })

  it('counts it for a component with no parameters, whose signature is one line', async () => {
    const { source, prologueLines } = assemble('return 1', shapeOf())

    expect(source.split('\n')[prologueLines]).toBe('return 1')
  })
})

describe('the signature shown to the author', () => {
  it('is exactly what the body is wrapped in', async () => {
    // The property the preview exists for. Composing it separately — in the CMS, or here from a
    // second template — would let the editor show an author one parameter list while their code was
    // compiled against another, which is the drift emitting the signature exists to remove.
    const shape = shapeOf(attribute('a', 'heading', 'string'), attribute('b', 'visible', 'boolean'))

    const { text } = signatureOf(shape)
    const { source } = assemble('return heading', shape)

    expect(source.startsWith(text)).toBe(true)
  })

  it('carries the same refusals, so the editor can say why there is no signature', async () => {
    const shape = shapeOf(attribute('a', 'heading', 'string'), attribute('b', 'heading', 'string'))

    expect(signatureOf(shape).diagnostics).toMatchObject([{ rule: 'colliding-attribute-names' }])
  })
})

const EMPTY_PROP_NAME = 'One attribute has no prop name yet. Set one in the registrar, and it becomes a parameter.'

const invalidPropName = (name: string): string =>
  `The prop name "${name}" cannot be a parameter name. A prop name must start with an ASCII letter and contain only ASCII letters, digits, or underscores.`

const reservedPropName = (name: string): string =>
  `The prop name "${name}" is reserved and cannot name a parameter. Choose another prop name.`

const reservedWord = (name: string): string =>
  `The prop name "${name}" is a reserved word in TypeScript and cannot name a parameter. Choose another prop name.`

const duplicatePropName = (name: string): string =>
  `More than one attribute has the prop name "${name}". Each attribute must have a unique prop name.`

const refusal = (rule: string, message: string) => ({ type: 'language-rule', severity: 'fatal', rule, message })

/** The parameters declared ahead of the reserved arguments. */
const attributeParameters = (text: string): string[] =>
  text.slice(text.indexOf('(\n') + 2, text.indexOf('  __genoaNet'))
    .split('\n')
    .map(line => line.trim().replace(/,$/, ''))
    .filter(line => line !== '')

const signatureNamed = (name: string, title = 'Hero heading') =>
  signatureOf(shapeOf(propAttribute('a', name, title)))

describe('a parameter is its prop name', () => {
  it('COMPONENTS.CODE-3: a parameter is named by the prop name, not the label or the uid', () => {
    const { text, diagnostics } = signatureOf(shapeOf(propAttribute('u-1', 'heading', 'Hero heading')))

    expect(diagnostics).toEqual([])
    expect(attributeParameters(text)).toEqual(['heading: string'])
  })

  it('COMPONENTS.CODE-3: an empty prop name is refused as unnameable and declares no parameter', () => {
    const { text, diagnostics } = signatureNamed('')

    expect(diagnostics).toEqual([refusal('unnameable-attribute', EMPTY_PROP_NAME)])
    expect(attributeParameters(text)).toEqual([])
  })

  it('COMPONENTS.CODE-3: a prop name of invalid syntax is refused, not converted', () => {
    for (const name of ['Heading text', 'heading-text', '1st', '_a', 'název']) {
      const { text, diagnostics } = signatureNamed(name)

      expect(diagnostics, name).toEqual([refusal('unnameable-attribute', invalidPropName(name))])
      expect(attributeParameters(text), name).toEqual([])
    }
  })

  it('COMPONENTS.CODE-3: a prop name reserved by COMPONENTS.CATALOG-15 or by the adapter is refused', () => {
    const reserved = [
      'key', 'ref', 'is', 'passthrough', 'constructor', 'hasOwnProperty', 'isPrototypeOf',
      'propertyIsEnumerable', 'toLocaleString', 'toString', 'valueOf', 'bridge', 'dom'
    ]
    for (const name of reserved) {
      const { text, diagnostics } = signatureNamed(name)

      expect(diagnostics, name).toEqual([refusal('reserved-parameter-name', reservedPropName(name))])
      expect(attributeParameters(text), name).toEqual([])
    }

    const twice = signatureOf(shapeOf(propAttribute('a', 'key', 'First'), propAttribute('b', 'key', 'Second')))
    expect(twice.diagnostics).toEqual([
      refusal('reserved-parameter-name', reservedPropName('key')),
      refusal('reserved-parameter-name', reservedPropName('key'))
    ])
  })

  it('COMPONENTS.CODE-3: a prop name that TypeScript reserves is refused, not suffixed', () => {
    for (const name of ['class', 'default', 'await', 'arguments']) {
      const { text, diagnostics } = signatureNamed(name)

      expect(diagnostics, name).toEqual([refusal('reserved-parameter-name', reservedWord(name))])
      expect(attributeParameters(text), name).toEqual([])
    }
  })

  it('COMPONENTS.CODE-3: a prop name two attributes carry declares one parameter and refuses the second', () => {
    const { text, diagnostics } = signatureOf(shapeOf(
      propAttribute('a', 'heading', 'First'),
      propAttribute('b', 'heading', 'Second', 'number')
    ))

    expect(diagnostics).toEqual([refusal('colliding-attribute-names', duplicatePropName('heading'))])
    expect(attributeParameters(text)).toEqual(['heading: string'])
  })

  it('COMPONENTS.CODE-3: prop names differing only in case are different parameters', () => {
    const { text, diagnostics } = signatureOf(shapeOf(
      propAttribute('a', 'heading', 'First'),
      propAttribute('b', 'Heading', 'Second')
    ))

    expect(diagnostics).toEqual([])
    expect(attributeParameters(text)).toEqual(['heading: string', 'Heading: string'])
  })

  it('COMPONENTS.CODE-3: the preview names every parameter by its prop name, in attributeOrder', () => {
    const shape = shapeOf(
      propAttribute('a', 'heading', 'Heading text'),
      propAttribute('b', 'bordered', 'Show border', 'boolean')
    )
    shape.attributeOrder = ['b', 'a']

    expect(attributeParameters(signatureOf(shape).text)).toEqual(['bordered: boolean', 'heading: string'])
  })
})
