import { describe, it, expect } from 'vitest'
import { build, transform } from 'esbuild'
import { createLanguageAdapter } from './index.js'
import { compilationOf } from './testing/analyze.js'
import { loadModule, moduleCode, render } from './testing/render.js'
import { boolean, markdown, slot, string, variable } from './testing/shapes.js'
import { HELPERS } from './write/helpers.js'
import { joinedHelpers } from '../scripts/join-helpers.mjs'

const SUMMARY = `<section class="hero {% if dark %}hero--dark{% endif %}">
  <h1>{{ title | upcase }}</h1>
  {{ intro }}
  <ul>
    {% for card in cards %}<li>{{ card }}</li>{% else %}<li>Nothing yet</li>{% endfor %}
  </ul>
</section>`

const SUMMARY_VARIABLES = [string('title'), markdown('intro'), boolean('dark'), slot('cards')]

const importsAndExportsOf = async (code: string): Promise<{ imports: unknown[], exports: string[] }> => {
  const { metafile } = await build({
    stdin: { contents: code, loader: 'js' },
    bundle: true,
    external: ['*'],
    format: 'esm',
    write: false,
    metafile: true,
    outfile: 'module.js'
  })
  return {
    imports: Object.values(metafile.inputs).flatMap(input => input.imports),
    exports: Object.values(metafile.outputs).flatMap(output => output.exports)
  }
}

const loweredTo = async (code: string, target: string): Promise<string> =>
  (await transform(code, { loader: 'js', format: 'esm', target })).code

const fragment = { nodeType: 11, nodeName: '#document-fragment' }
const element = (nodeName: string) => ({ nodeType: 1, nodeName })

const RETURNED = [
  { name: 'one element with white space beside it', body: '\n  <p>a</p>\n  ', expected: element('P'), html: '<p>a</p>' },
  { name: 'one element with a comment beside it', body: '<!-- c --><p>a</p>', expected: element('P'), html: '<p>a</p>' },
  { name: 'one element with an empty output beside it', body: '<p>a</p>{{ passthrough.nothing }}', expected: element('P'), html: '<p>a</p>' },
  { name: 'one element of a branch', body: '{% if true %}<p>a</p>{% endif %}', expected: element('P'), html: '<p>a</p>' },
  { name: 'one element from a loop', body: '{% for i in (1..1) %}<p>a</p>{% endfor %}', expected: element('P'), html: '<p>a</p>' },
  { name: 'one element as written, without a tbody', body: '<TABLE><tr><td>a</td></tr></TABLE>', expected: element('TABLE'), html: '<table><tr><td>a</td></tr></table>' },
  { name: 'one void element that ends itself', body: '<br/>', expected: element('BR'), html: '<br>' },
  { name: 'two elements', body: '<p></p><p></p>', expected: fragment, html: '<p></p><p></p>' },
  { name: 'two elements from a loop', body: '{% for i in (1..2) %}<p></p>{% endfor %}', expected: fragment, html: '<p></p><p></p>' },
  { name: 'a text beside an element', body: 'a<p></p>', expected: fragment, html: 'a<p></p>' },
  { name: 'an output beside an element', body: "<p></p>{{ 'a' }}", expected: fragment, html: '<p></p>a' },
  { name: 'only formatted text', body: '{{ intro }}', expected: fragment, html: '<p>formatted</p>' },
  { name: 'only a child', body: '{{ cards }}', expected: fragment, html: '<b>child</b>' },
  { name: 'nothing', body: '', expected: fragment, html: '' },
  { name: 'a branch not taken', body: '{% if false %}<p></p>{% endif %}', expected: fragment, html: '' }
]

const AROUND = { a: 'a ', inside: '  x   ', b: '    b' }

const dashed = (open: string, openEnd: string, close: string, closeEnd: string): string =>
  `<p>${AROUND.a}${open} if true ${openEnd}${AROUND.inside}${close} endif ${closeEnd}${AROUND.b}</p>`

const WHITE_SPACE = [
  { name: 'around elements', body: '<div>\n  <p>a</p>\n\t<p>b</p>\n</div>', text: '\n  a\n\tb\n' },
  { name: 'at the ends of an element', body: '<p>  a  </p>', text: '  a  ' },
  { name: 'in pre', body: '<pre>\n  a\n   b\n</pre>', text: '\n  a\n   b\n' },
  { name: 'around a comment of HTML', body: '<p>a <!-- c --> b</p>', text: 'a  b' },
  { name: 'character references', body: '<p>&amp; &lt; &#65;</p>', text: '& < A' },
  { name: 'a dash before an output', body: "<p>a  {{- 'x' }}  b</p>", text: 'ax  b' },
  { name: 'a dash after an output', body: "<p>a  {{ 'x' -}}  b</p>", text: 'a  xb' },
  { name: 'dashes on both sides of an output', body: "<p>a \n {{- 'x' -}} \n b</p>", text: 'axb' },
  { name: 'a dash before a tag', body: dashed('{%-', '%}', '{%', '%}'), text: 'a  x       b' },
  { name: 'a dash after a tag', body: dashed('{%', '-%}', '{%', '%}'), text: 'a x       b' },
  { name: 'a dash before a closing tag', body: dashed('{%', '%}', '{%-', '%}'), text: 'a   x    b' },
  { name: 'a dash after a closing tag', body: dashed('{%', '%}', '{%', '-%}'), text: 'a   x   b' },
  { name: 'dashes in a loop', body: '<p>{% for i in (1..2) -%} {{ i }} {%- endfor %}</p>', text: '12' },
  { name: 'dashes around assign', body: '<p>a  {%- assign x = 1 -%}  b</p>', text: 'ab' },
  { name: 'dashes around a comment', body: '<p>a  {%- comment %}x{% endcomment -%}  b</p>', text: 'ab' },
  { name: 'dashes inside raw', body: '<p>{% raw -%}  {{ a }}  {%- endraw %}</p>', text: '{{ a }}' },
  { name: '&nbsp; before a dash', body: "<p>a&nbsp; {{- 'x' }}</p>", text: 'a\u00a0x' },
  { name: '&nbsp; after a dash', body: "<p>{{ 'x' -}} &nbsp;b</p>", text: 'x\u00a0b' }
]

describe('the module', () => {
  it('LIQUID.ADAPTER-2: the module has one default export and imports nothing', async () => {
    const code = await moduleCode(SUMMARY, SUMMARY_VARIABLES)

    expect(await importsAndExportsOf(code)).toStrictEqual({ imports: [], exports: ['default'] })
    expect(await loweredTo(code, 'es2020')).toBe(await loweredTo(code, 'esnext'))
    const namespace = await loadModule(code)
    expect(Object.keys(namespace)).toStrictEqual(['default'])
    expect(namespace.default).toEqual(expect.any(Function))
  })

  it('LIQUID.ADAPTER-2: values arrive in attributeOrder', async () => {
    const variables = [string('third', 'C'), string('first', 'A'), variable('second', 'string', 'B')]

    const rendered = await render('<p>{{ first }}{{ second }}{{ third }}</p>', { variables })

    expect(rendered.text).toBe('ABC')
  })

  it('LIQUID.ADAPTER-2: the same request gives the same bytes', async () => {
    const request = compilationOf(SUMMARY, SUMMARY_VARIABLES)

    const first = await createLanguageAdapter().compileBundle(request)
    const second = await createLanguageAdapter().compileBundle(request)

    expect(first.executableCode).toEqual(expect.any(String))
    expect(second.executableCode).toBe(first.executableCode)
  })

  it('LIQUID.ADAPTER-2: a module carries only the helpers it uses', async () => {
    const plain = await moduleCode('<p>{{ title }}</p>', [string('title')])
    const dated = await moduleCode("<p>{{ title | date: '%B' }}</p>", [string('title')])

    for (const month of ['January', 'December']) {
      expect(dated).toContain(month)
      expect(plain).not.toContain(month)
    }
    expect(plain.length).toBeLessThan(dated.length)
  })

  it('LIQUID.ADAPTER-2: another platform is refused', async () => {
    const request = { ...compilationOf('<p></p>'), platform: 'other' as never }

    const compiled = await createLanguageAdapter().compileBundle(request)

    expect(compiled.executableCode).toBeUndefined()
    expect(compiled.diagnostics).toEqual([{
      type: 'language-rule',
      severity: 'fatal',
      rule: 'unsupported-platform',
      message: "The Liquid adapter compiles for 'web-esmodule', not 'other'"
    }])
  })

  it.each(RETURNED)('LIQUID.OUTPUT-5: one written element is returned itself, anything else as a fragment: $name', async ({ body, expected, html }) => {
    const variables = [markdown('intro', '<p>formatted</p>'), slot('cards', 'child')]

    const rendered = await render(body, { variables })

    expect({ nodeType: rendered.node.nodeType, nodeName: rendered.node.nodeName }).toStrictEqual(expected)
    expect(rendered.html).toBe(html)
  })

  it.each(WHITE_SPACE)('LIQUID.OUTPUT-5: white space stands as written, but for a dash: $name', async ({ body, text }) => {
    const rendered = await render(body)

    expect(rendered.text).toBe(text)
  })

  it('LIQUID.ADAPTER-2: the embedded helpers are those of the source', async () => {
    const source = await joinedHelpers()

    expect(source).toContain('function begin(')
    expect(HELPERS).toBe(source)
  })
})

describe('a platform', () => {
  const HEADING = [string('heading')]

  it.fails('CONTRACT.LANGUAGE-2: a build for web-esmodule is bound to it', async () => {
    const built = async (body: string): Promise<{ platformBound?: boolean }> =>
      await createLanguageAdapter().compileBundle(compilationOf(body, HEADING)) as { platformBound?: boolean }

    expect((await built('<p>{{ heading }}</p>')).platformBound).toBe(true)
    expect((await built('<script></script>')).platformBound).toBe(true)
  })

  it.fails('CONTRACT.LANGUAGE-1: the signature and the analysis are for a platform', async () => {
    const { shape, platform } = compilationOf('<script></script>', HEADING)
    const adapter = createLanguageAdapter()

    const signature = await adapter.emitSignature({ shape, platform } as never)
    const analysis = await adapter.analyze({ body: '<script></script>', shape, platform, fetchOrigins: [] } as never)

    expect(signature).toEqual({ text: '{% doc %}\n  @param {string} heading\n  @param {object} passthrough\n{% enddoc %}', diagnostics: [] })
    expect(analysis.diagnostics).toEqual([expect.objectContaining({ rule: 'unsupported-element', severity: 'fatal', line: 1, column: 1 })])
  })
})
