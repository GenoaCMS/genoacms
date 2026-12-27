import { describe, it, expect, vi } from 'vitest'
import adapter from '../index.js'
import { shapeOf } from '../../testing/build.js'
import type { Build } from '../../testing/build.js'

vi.setConfig({ testTimeout: 60_000 })

const shape = shapeOf([['heading', 'string']])

const request = (body: string, platform: string) => ({
  body,
  shape,
  platform,
  ceilings: { fuel: 1_000_000, depth: 64, allocation: 10_000_000 },
  fetchOrigins: []
})

const analyzed = async (body: string, platform: string) => {
  const asked = request(body, platform)
  return await adapter.analyze(asked)
}

const compiled = async (body: string, platform: string): Promise<Build> =>
  await adapter.compileBundle(request(body, platform)) as Build

const PLATFORMS = [
  { platform: 'web-esmodule', returned: 'return dom.text(heading)' },
  { platform: 'wasm', returned: 'return passthrough' }
]

const CLOSINGS = [
  { name: 'a function after it', after: '}\nfunction later () {' },
  { name: 'a loop after it', after: '}\nfor (;;) {' },
  { name: 'a block', after: '}\n{' },
  { name: 'only a comment', after: '} // the end' },
  { name: 'nothing at all', after: '}' }
]

const REFUSAL = {
  type: 'language-rule',
  severity: 'fatal',
  rule: 'body-closed',
  message: 'A body cannot close the function it stands in. Remove this }.',
  line: 2,
  column: 1
}

describe('a body that closes its function', () => {
  it.fails.each(PLATFORMS.flatMap(({ platform, returned }) => CLOSINGS.map(({ name, after }) => ({ platform, name, body: `${returned}\n${after}` }))))(
    'COMPONENTS.CODE-9: a body that closes its function is refused: $platform, $name',
    async ({ platform, body }) => {
      expect((await analyzed(body, platform)).diagnostics).toEqual([REFUSAL])

      const built = await compiled(body, platform)

      expect(built.diagnostics).toEqual([REFUSAL])
      expect(built.executableCode).toBeUndefined()
    }
  )

  it.each([
    { name: 'in a text', body: "const a = '}'\nreturn dom.text(a)" },
    { name: 'in a template', body: 'const a = `} $' + '{heading} }`\nreturn dom.text(a)' },
    { name: 'in a comment', body: '// }\n/* } */\nreturn dom.text(heading)' },
    { name: 'in a regular expression', body: 'const a = /}/.test(heading)\nreturn dom.text(String(a))' },
    { name: 'of nested functions', body: 'function a () { function b () { return heading } return b() }\nreturn dom.text(a())' },
    { name: 'in a comment left open', body: 'return dom.text(heading)\n/* }' },
    { name: 'in a template left open', body: 'return dom.text(heading)\nconst a = `}' }
  ])('COMPONENTS.CODE-9: braces inside the body are its own: $name', async ({ body }) => {
    const { diagnostics } = await analyzed(body, 'web-esmodule')

    expect(diagnostics.map(diagnostic => diagnostic.rule)).not.toContain('body-closed')
  })

  it.fails('COMPONENTS.CODE-9: code of a body cannot run uncounted', async () => {
    const built = await compiled('return later(dom)\n}\nfunction later (dom) {\n  while (true) {}', 'web-esmodule')

    expect(built.executableCode).toBeUndefined()
  })
})
