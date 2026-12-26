import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { transform } from 'esbuild'
import type { Diagnostic } from '@genoacms/internal/languageAdapter'
import { compile } from './testing/analyze.js'
import { moduleCode, render, call, loadComponent } from './testing/render.js'
import { boolean, string } from './testing/shapes.js'

const RUNS = 300
const TIMEOUT_MS = 30_000

const VARIABLES = [string('title'), boolean('flag')]

const WHOLE = [
  '<p>text</p>', '<br>', 'plain ', '\n', '{{ title }}', '{{ title | upcase }}', '<div class="a">{{ flag }}</div>',
  '{% if flag %}<i>x</i>{% else %}y{% endif %}', '{% for i in (1..2) %}{{ i }}{% endfor %}',
  '{% assign a = title %}{{ a }}', '<!-- c -->', "{% case title %}{% when 'a' %}x{% endcase %}",
  '<a href="/x?q={{ title }}">link</a>'
]

const BROKEN = [
  '<p>', '</p>', '<div', '</div>', '{{ missing }}', '{% if flag %}', '{% else %}', '{% endif %}', '{% endfor %}',
  '{{', '}}', '{%', '%}', '"', "'", '<', '>', '=', '/', '<!--', '-->', '<script>', '<a href="javascript:', '{%- raw -%}',
  '{% endraw %}', '| nope', '{% liquid %}', '---', '<!DOCTYPE html>', '😀', '\u0000', '\r'
]

const joined = (pieces: string[], constraints: { minLength?: number, maxLength?: number } = {}): fc.Arbitrary<string> =>
  fc.array(fc.constantFrom(...pieces), { maxLength: 8, ...constraints }).map(chosen => chosen.join(''))

const templates = fc.oneof(
  joined(WHOLE),
  joined([...WHOLE, ...BROKEN], { minLength: 1 }),
  fc.string({ unit: 'binary', maxLength: 60 })
)

const isWithin = (template: string, { line, column }: Diagnostic): boolean => {
  const lines = template.split('\n')
  if (line === undefined || column === undefined || line < 1 || line > lines.length) return false
  return column >= 1 && column <= lines[line - 1].length + 1
}

const TEXTS = [
  '<script>', '</p>', '</div>', '<b>', '"', "'", '&', '&amp;', '&lt;', '=', '>', ' onclick=', '{{ title }}',
  '{% if %}', '\n', '\r', '\u0000', '\u00a0', '😀', 'a'
]

const anyText = fc.oneof(fc.string({ unit: 'binary' }), joined(TEXTS))

const NOT_MARKUP = '<div><p data-a="{{ passthrough.t }}">{{ passthrough.t }}</p></div>'

const ADDRESS_PIECES = [
  'javascript:', 'vbscript:', 'JavaScript:', 'java', 'script', ':', 'https://', 'example.com', '/a', '?q=', '#', '&#106;',
  ' ', '\t', '\n', '\r', '\u0000', '\u0001', '\u001f', '\u007f', '\u0085', '\u00a0'
]

const addresses = fc.oneof(
  joined(ADDRESS_PIECES),
  joined(ADDRESS_PIECES).map(tail => `javascript:${tail}`),
  joined(ADDRESS_PIECES).map(tail => `https://example.com/${tail}`)
)

// LIQUID.OUTPUT-4
const isScriptAddress = (address: string): boolean =>
  /^(javascript|vbscript):/.test(address.replace(/[\u0000-\u0020\u007f-\u00a0]/g, '').toLowerCase())

const protocolOf = (address: string): string | undefined =>
  URL.canParse(address, 'https://site.example/') ? new URL(address, 'https://site.example/').protocol : undefined

const HOSTILE = [
  '"', "'", '\\', '`', '${x}', '*/', '/*', '//', '\u2028', '\u2029', '\n', '</script>', '<!--', ');throw 1;//',
  '"+alert(1)+"', '{{', '%}', '&', '%', 'a', ' '
]

const UNWRITABLE_AS_REFERENCE = /[\u0000\u0080-\u009f]|\p{Cs}/u

const hostile = fc.oneof(joined(HOSTILE), fc.string({ unit: 'binary' })).filter(text => !UNWRITABLE_AS_REFERENCE.test(text))

const referenced = (text: string): string =>
  [...text].map(character => `&#x${(character.codePointAt(0) ?? 0).toString(16)};`).join('')

const inLiteral = (text: string): string => text.replace(/['{}%&]/g, '')

const inFormat = (text: string): string => inLiteral(text.replaceAll('%', '')).concat('%%')

const templateOf = (literal: string, format: string, attribute: string, text: string): string =>
  `<div><i>{{ '${literal}' }}</i><b>{{ '2026-12-25' | date: '${format}' }}</b><p title="${referenced(attribute)}">${referenced(text)}</p></div>`

const parsed = async (code: string): Promise<string> => (await transform(code, { loader: 'js', format: 'esm' })).code

describe('over any input', () => {
  it.fails('LIQUID.ADAPTER-4: any text is compiled or refused, never thrown', async () => {
    const seen = { compiled: 0, refused: 0 }

    await fc.assert(fc.asyncProperty(templates, async template => {
      const { executableCode, diagnostics } = await compile(template, VARIABLES)
      const fatal = diagnostics.filter(diagnostic => diagnostic.severity === 'fatal')

      if (executableCode !== undefined) {
        seen.compiled++
        expect(fatal).toStrictEqual([])
        return
      }
      seen.refused++
      expect(fatal.length).toBeGreaterThan(0)
      for (const diagnostic of fatal) expect({ diagnostic, within: isWithin(template, diagnostic) }).toMatchObject({ within: true })
    }), { numRuns: RUNS })

    expect(seen.compiled).toBeGreaterThan(0)
    expect(seen.refused).toBeGreaterThan(0)
  }, TIMEOUT_MS)

  it.fails('LIQUID.OUTPUT-1, LIQUID.OUTPUT-3: no text becomes markup', async () => {
    const component = await loadComponent(await moduleCode(NOT_MARKUP))

    fc.assert(fc.property(anyText, text => {
      const { holder } = call(component, { passthrough: { t: text } })
      const elements = [...holder.querySelectorAll('*')]
      const paragraph = holder.querySelector('p') as HTMLElement

      expect(elements.map(element => element.nodeName)).toStrictEqual(['DIV', 'P'])
      expect(elements.map(element => element.getAttributeNames())).toStrictEqual([[], ['data-a']])
      expect(paragraph.getAttribute('data-a')).toBe(text)
      expect(paragraph.textContent).toBe(text)
    }), { numRuns: RUNS })
  }, TIMEOUT_MS)

  it.fails('LIQUID.OUTPUT-4: an address that is set is no script address', async () => {
    const component = await loadComponent(await moduleCode('<a href="{{ passthrough.t }}">x</a>'))
    const seen = { set: 0, leftOut: 0 }

    fc.assert(fc.property(addresses, address => {
      const { holder } = call(component, { passthrough: { t: address } })
      const href = (holder.querySelector('a') as HTMLElement).getAttribute('href')

      if (href === null) {
        seen.leftOut++
        expect(isScriptAddress(address)).toBe(true)
        return
      }
      seen.set++
      expect(href).toBe(address)
      expect(['javascript:', 'vbscript:']).not.toContain(protocolOf(href))
      expect(isScriptAddress(address)).toBe(false)
    }), { numRuns: RUNS })

    expect(seen.set).toBeGreaterThan(0)
    expect(seen.leftOut).toBeGreaterThan(0)
  }, TIMEOUT_MS)

  it.fails('LIQUID.ADAPTER-2: nothing of a template becomes code', async () => {
    await fc.assert(fc.asyncProperty(hostile, hostile, hostile, hostile, async (first, second, attribute, text) => {
      const literal = inLiteral(first)
      const format = inFormat(second)
      const template = templateOf(literal, format, attribute, text)

      await expect(parsed(await moduleCode(template))).resolves.toEqual(expect.any(String))
      const { holder } = await render(template)

      expect(holder.querySelector('i')?.textContent).toBe(literal)
      expect(holder.querySelector('b')?.textContent).toBe(format.slice(0, -1))
      expect(holder.querySelector('p')?.getAttribute('title')).toBe(attribute)
      expect(holder.querySelector('p')?.textContent).toBe(text)
    }), { numRuns: 100 })
  }, TIMEOUT_MS)
})
