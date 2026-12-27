import { describe, it, expect } from 'vitest'
import { JSDOM } from 'jsdom'
import liquid from '@genoacms/language-adapter-liquid/runtime'
import { compileBundle as compileTypeScript } from '@genoacms/language-adapter-ts/runtime'
import type { Attribute, AttributeType, ComponentHeaderAttributes } from '@genoacms/internal/attributes'
import type { ComponentShape, CompilationResult } from '@genoacms/internal/languageAdapter'
import { renderResolved, type Rendered } from './render.js'
import { resolveTree, type ResolvedNode } from './resolve.js'
import { dynamicNode } from '../../test/compositions.js'
import type { Verifier } from '../verify/client.js'
import type { ReadableCompositionNode } from '../verify/compositionTree.js'

type Declared = [name: string, type: AttributeType]

const CEILINGS = { fuel: 100_000, depth: 50, allocation: 100_000 }

const SUMMARY = `<section class="hero {% if dark %}hero--dark{% endif %}">
  <h1>{{ title | upcase }}</h1>
  {{ intro }}
  <ul>
    {% for card in cards %}<li>{{ card }}</li>{% else %}<li>Nothing yet</li>{% endfor %}
  </ul>
</section>`

const shapeOf = (declared: Declared[]): ComponentShape => {
  const attributes: ComponentHeaderAttributes = {}
  declared.forEach(([name, type], index) => {
    attributes[`a${index}`] = { uid: `a${index}`, name, type, schema: { title: name, description: '', required: false } } as Attribute
  })
  return { attributes, attributeOrder: declared.map((_, index) => `a${index}`) }
}

const codeOf = ({ executableCode, diagnostics }: CompilationResult): string => {
  if (executableCode === undefined) {
    throw new Error(`the adapter refused: ${diagnostics.map(one => `${one.rule}: ${one.message}`).join('; ')}`)
  }
  return executableCode
}

const compilationOf = (body: string, declared: Declared[], ceilings = CEILINGS) => ({
  body,
  shape: shapeOf(declared),
  platform: 'web-esmodule' as const,
  ceilings,
  fetchOrigins: []
})

const fromLiquid = async (body: string, declared: Declared[] = [], ceilings = CEILINGS): Promise<string> => {
  const adapter = await liquid.create({}, { name: 'liquid', resources: [] })
  return codeOf(await adapter.compileBundle(compilationOf(body, declared, ceilings)))
}

const fromTypeScript = async (body: string): Promise<string> =>
  codeOf(await compileTypeScript(compilationOf(body, [])))

const hostDocument = (): Document => new JSDOM('').window.document

const rendered = async (root: unknown, passthrough: Record<string, unknown> = {}): Promise<{ node: Node, html: string, failures: Extract<Rendered, { ok: true }>['failures'] }> => {
  const document = hostDocument()
  const result = await renderResolved(root as ResolvedNode, { document, passthrough })
  if (!result.ok) throw new Error(`the composition was refused: ${result.reason}`)
  const holder = document.createElement('div')
  holder.append(result.value.cloneNode(true))
  return { node: result.value, html: holder.innerHTML, failures: result.failures }
}

const publicationOf = (code: string, declared: Declared[]) => ({
  uid: 'component-1',
  publicationId: 'publication-1',
  publisherId: 'someone',
  publishedAt: 0,
  note: '',
  type: 'dynamic',
  name: 'Posts',
  attributes: Object.fromEntries(declared.map(([name], index) => [`a${index}`, { uid: `a${index}`, name, schema: { title: name } }])),
  attributeOrder: declared.map((_, index) => `a${index}`),
  executables: [{ platform: 'web-esmodule', executableCode: code, encoding: 'text', platformBound: true, compiledAt: 0, ceilings: { maxFuel: CEILINGS.fuel, maxDepth: CEILINGS.depth, maxAllocation: CEILINGS.allocation } }]
})

const verifierOf = (publication: ReturnType<typeof publicationOf>): Verifier => ({
  component: async () => ({ valid: true, value: { publication, executable: publication.executables[0] } })
}) as unknown as Verifier

describe('a Liquid template on a page', () => {
  it('LIQUID.ADAPTER-2, LIQUID.OUTPUT-1, SDK.RENDER-2: a template shows its values and children', async () => {
    const summary = await fromLiquid(SUMMARY, [['title', 'string'], ['intro', 'markdown'], ['dark', 'boolean'], ['cards', 'components']])
    const typed = dynamicNode('Typed', [], [], await fromTypeScript("const b = dom.element('b')\nb.append(dom.text('typed'))\nreturn b"))
    const written = dynamicNode('Written', [], [], await fromLiquid('<i>liquid</i>'))
    const root = dynamicNode('Summary', ['Hello <world>', '<p>Some <em>text</em></p>', true, [typed, written]], [3], summary)

    const page = await rendered(root)

    expect(page.failures).toStrictEqual([])
    expect(page.html).toBe(
      '<section class="hero hero--dark">\n  <h1>HELLO &lt;WORLD&gt;</h1>\n  <p>Some <em>text</em></p>\n  <ul>\n    ' +
      '<li><b>typed</b></li><li><i>liquid</i></li>\n  </ul>\n</section>'
    )
  })

  it('LIQUID.VALUE-1, SDK.RESOLVE-3: a template reads documents and passthrough', async () => {
    const declared: Declared[] = [['posts', 'documentReference']]
    const template = '<ul>{% for post in posts %}<li>{{ post.title }} by {{ post.author.name }}</li>{% endfor %}</ul><p>{{ passthrough.site.name }}</p>'
    const code = await fromLiquid(template, declared)
    const documents: Record<string, unknown> = {
      first: { title: 'One', author: { name: 'Ada' } },
      second: { title: 'Two', author: { name: 'Erin' } }
    }
    const tree = {
      component: 'Posts',
      type: 'dynamic',
      uid: 'component-1',
      publicationId: 'publication-1',
      data: { posts: [{ collection: 'posts', id: 'first' }, { collection: 'posts', id: 'second' }] }
    } as unknown as ReadableCompositionNode
    const resolved = await resolveTree(verifierOf(publicationOf(code, declared)), tree, { posts: async id => documents[id] })
    if (!resolved.ok) throw new Error(resolved.reason)

    const page = await rendered(resolved.value, { site: { name: 'Genoa' } })

    expect(page.failures).toStrictEqual([])
    expect(page.html).toBe('<ul><li>One by Ada</li><li>Two by Erin</li></ul><p>Genoa</p>')
  })

  it('LIQUID.OUTPUT-2, COMPONENTS.TREE-3: formatted text holds no refused element', async () => {
    const code = await fromLiquid('<div>{{ intro }}</div>', [['intro', 'markdown']])
    const value = '<p>kept<script>gone()</script></p><style>.gone{}</style><template><p>gone</p></template><p>and this</p>'

    const page = await rendered(dynamicNode('Formatted', [value], [], code))

    expect(page.failures).toStrictEqual([])
    expect(page.html).toBe('<div><p>kept</p><p>and this</p></div>')
  })

  it('LIQUID.OUTPUT-4: a script address on a page is left out', async () => {
    const code = await fromLiquid('<a href="{{ buttons.first }}">go</a>', [['buttons', 'link']])

    const page = await rendered(dynamicNode('Linked', [['javascript:alert(1)']], [], code))

    expect(page.failures).toStrictEqual([])
    expect(page.html).toBe('<a>go</a>')
  })

  it('LIQUID.OUTPUT-5, SDK.RENDER-1: the preview can mark a component of one element', async () => {
    const code = await fromLiquid('<p>{{ title }}</p>', [['title', 'string']])

    const page = await rendered({ ...dynamicNode('Marked', ['hello'], [], code), nodeUid: 'node-1' })

    expect(page.failures).toStrictEqual([])
    expect(page.html).toBe('<p data-genoa-node="node-1">hello</p>')
  })

  it('LIQUID.ADAPTER-5, SDK.RENDER-1: a spent ceiling is a node\'s failure', async () => {
    const limited = { ...CEILINGS, fuel: 10 }
    const spender = dynamicNode('Spender', [], [], await fromLiquid('{% for i in (1..100) %}<br>{% endfor %}', [], limited))
    const honest = dynamicNode('Honest', [], [], await fromLiquid('<b>still here</b>'))
    const root = dynamicNode('Root', [[spender, honest]], [0], await fromLiquid('<main>{{ cards }}</main>', [['cards', 'components']]))

    const page = await rendered(root)

    expect(page.failures).toStrictEqual([{ component: 'Spender', reason: 'guard-exhausted: fuel (limit 10)' }])
    expect(page.html).toBe('<main><b>still here</b></main>')
  })
})
