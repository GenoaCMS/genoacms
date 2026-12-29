import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import type { AnalysisRequest, ComponentShape, Diagnostic } from '@genoacms/internal/languageAdapter'
import adapter from '../index.js'
import { CEILINGS, shapeOf } from '../../testing/build.js'
import { COMPONENTS } from '../../../core/demo/site/components.js'

const words = (...rows: string[]): string[] => rows.join(' ').split(' ')

const named = (names: string[]): Array<{ name: string }> => names.map(name => ({ name }))

const HEADING = shapeOf([['heading', 'string']])

const diagnosticsOf = async (request: unknown): Promise<Diagnostic[]> =>
  (await adapter.analyze(request as AnalysisRequest)).diagnostics

const analyzed = async (body: string, shape: ComponentShape = HEADING, platform: string = 'web-esmodule'): Promise<Diagnostic[]> =>
  await diagnosticsOf({ body, shape, platform, fetchOrigins: [] })

interface Place { line: number, column: number }

const lastPlaceOf = (body: string, text: string): Place => {
  const before = body.slice(0, body.lastIndexOf(text)).split('\n')
  return { line: before.length, column: before[before.length - 1].length + 1 }
}

const firstPlaceOf = (body: string, text: string): Place =>
  lastPlaceOf(body.slice(0, body.indexOf(text) + text.length), text)

const refusal = (rule: string, message: string, place: Place) =>
  ({ type: 'security-rule', rule, severity: 'fatal', message, ...place })

const notAllowed = (name: string, place: Place) => refusal(
  'SAST-02',
  `\`${name}\` is not declared here, and is not a name a component may use. A component gets everything else as a parameter.`,
  place
)

const evaluates = (name: string, place: Place) => refusal(
  'SAST-01',
  `\`${name}\` turns text into code, so what runs is not what was signed. It is not available to a component.`,
  place
)

const reachesNetwork = (name: string, place: Place) => refusal(
  'SAST-05',
  `\`${name}\` reaches the network directly. Use the data bridge, which checks a request against the origins this instance allows.`,
  place
)

const reachesEnvironment = (name: string, place: Place) => refusal(
  'SAST-02',
  `\`${name}\` reaches the environment the component runs in. A component receives everything it may use as a parameter.`,
  place
)

const loads = (specifier: string, place: Place) => [
  refusal('SAST-04', `A component cannot import. \`${specifier}\` would become part of a signed artifact without having been written or reviewed by anyone.`, place),
  refusal('SAST-06', `\`${specifier}\` is resolved while the component runs, so what executes is decided after the artifact was signed.`, place)
]

const byRule = (diagnostics: unknown[]): unknown[] =>
  [...diagnostics].sort((one, other) => String((one as { rule: string }).rule).localeCompare((other as { rule: string }).rule))

const byLine = (diagnostics: Diagnostic[]): Diagnostic[] =>
  [...diagnostics].sort((one, other) => (one.line ?? 0) - (other.line ?? 0))

const mentioning = (name: string): string => `return String(${name})`

const mentionPlace = (name: string): Place => lastPlaceOf(mentioning(name), name)

const ALLOWED = words(
  'undefined NaN Infinity',
  'Object Array String Number Boolean Symbol BigInt Math JSON Date Intl RegExp Map Set WeakMap WeakSet Promise',
  'Error TypeError RangeError',
  'ArrayBuffer DataView Int8Array Uint8Array Uint8ClampedArray Int16Array Uint16Array Int32Array Uint32Array',
  'Float32Array Float64Array BigInt64Array BigUint64Array',
  'parseInt parseFloat isNaN isFinite encodeURI decodeURI encodeURIComponent decodeURIComponent structuredClone atob btoa',
  'URL URLSearchParams TextEncoder TextDecoder',
  'setTimeout clearTimeout setInterval clearInterval requestAnimationFrame cancelAnimationFrame queueMicrotask performance',
  'Node Element HTMLElement SVGElement Event CustomEvent IntersectionObserver ResizeObserver matchMedia',
  'HTMLInputElement SVGPathElement HTMLUListElement SVGAElement',
  'Path2D ImageData',
  'FormData Blob AbortController',
  'console crypto'
)

const REFUSED = words(
  'self top parent frames opener location history sessionStorage indexedDB caches cookieStore postMessage open alert',
  'customElements WebAssembly Reflect Proxy Audio arguments window document',
  'HTMLelement SVGelement HTMLFoo HTMLInputElementExtra HTML1Element',
  'HTMLaElement HTMLA1Element HTMLA_Element MyHTMLInputElement',
  'component heding globalThis global process localStorage navigator'
)

const EVALUATORS = words('eval Function')

const NETWORK = words('fetch XMLHttpRequest WebSocket EventSource Worker SharedWorker Image importScripts')

const REQUIRE_CALL = 'return String(require("os"))'

const OTHER_RULES = [
  ...EVALUATORS.map(name => ({ name, body: mentioning(name), expected: [evaluates(name, mentionPlace(name))] })),
  ...NETWORK.map(name => ({ name, body: mentioning(name), expected: [reachesNetwork(name, mentionPlace(name))] })),
  { name: 'require, called', body: REQUIRE_CALL, expected: loads('"os"', lastPlaceOf(REQUIRE_CALL, 'require')) }
]

const REQUIRE_MENTIONED = [
  { name: 'require, only mentioned', body: mentioning('require'), expected: [notAllowed('require', mentionPlace('require'))] }
]

const PLACES = [
  { name: 'the short form in an object', body: 'return { self }' },
  { name: 'extends', body: 'class A extends self {}\nreturn String(A)' },
  { name: 'extends a member', body: 'class A extends self.Foo {}\nreturn String(A)' },
  { name: 'a default in a pattern', body: 'const { a = self } = {}\nreturn String(a)' },
  { name: 'a decorator', body: '@self\nclass A {}\nreturn String(A)' },
  { name: 'a tagged template', body: 'return self`text`' },
  { name: 'typeof as a value', body: 'return typeof self' },
  { name: 'a computed key', body: 'return { [self]: 1 }' },
  { name: 'a static block', body: 'class A { static { String(self) } }\nreturn String(A)' },
  { name: 'a function below the return', body: 'return later()\nfunction later () { return String(self) }' },
  { name: 'a default before a variable of the body', body: 'const f = (a = self) => { var self = 1; return self }\nreturn String(f)' },
  { name: 'written with an escape', body: 'return String(\\u0073elf)', written: '\\u0073elf' }
]

const NO_USES = [
  { name: 'a link in a comment', body: '/** {@link self} */\nconst a = 1\nreturn String(a)' },
  { name: 'an annotation', body: 'const a: self = 1\nreturn String(a)' },
  { name: 'a type argument', body: 'const a = new Set<self>()\nreturn String(a)' },
  { name: 'implements', body: 'class A implements self {}\nreturn String(A)' },
  { name: 'an interface', body: 'interface A extends self { b: self }\nreturn heading' },
  { name: 'a type', body: 'type A = self\nreturn heading' },
  { name: 'typeof as a type', body: 'let a: typeof self\nreturn String(a)' },
  { name: 'a type argument of extends', body: 'class A extends Array<self> {}\nreturn String(A)' },
  { name: 'new.target', body: 'function f () { return new.target }\nreturn String(f)' },
  { name: 'import.meta', body: 'return String(import.meta)' },
  { name: 'the name of a member of an object', body: 'return { self: 1 }' },
  { name: 'the names of members of a class', body: 'class A { self = 1; static self () { return 1 } }\nreturn String(A)' },
  { name: 'the name of a member of an enum', body: 'enum A { self }\nreturn String(A.self)' },
  { name: 'the name of a member in an access', body: 'return String(passthrough.self) + String(passthrough?.self)' },
  { name: 'the name of a member in a pattern', body: 'const { self: other } = passthrough\nreturn String(other)' },
  { name: 'a label and the name after break', body: 'self: for (;;) { break self }\nreturn heading' },
  { name: 'the name after continue', body: 'let i = 0\nself: while (i < 1) { i++; continue self }\nreturn heading' }
]

const LEAVING_NOTHING = [
  { name: 'declare const', declaration: 'declare const self: any' },
  { name: 'declare function', declaration: 'declare function self (): void' },
  { name: 'declare class', declaration: 'declare class self {}' },
  { name: 'declare enum', declaration: 'declare enum self { a }' },
  { name: 'a function without a body', declaration: 'function self (): void' },
  { name: 'an interface', declaration: 'interface self {}' },
  { name: 'a type', declaration: 'type self = string' },
  { name: 'an import of a type', declaration: "import type { self } from 'x'" }
]

const HIDDEN_FROM_OTHER_RULES = [
  { name: 'eval, declared', body: 'declare const eval: any\nreturn String(eval)', at: 'eval', platform: 'web-esmodule', refused: evaluates },
  { name: 'eval, in the short form', body: 'return { eval }', at: 'eval', platform: 'web-esmodule', refused: evaluates },
  { name: 'fetch, declared', body: 'declare const fetch: any\nreturn String(fetch)', at: 'fetch', platform: 'web-esmodule', refused: reachesNetwork },
  { name: 'fetch, in the short form', body: 'return { fetch }', at: 'fetch', platform: 'web-esmodule', refused: reachesNetwork },
  { name: 'window for wasm, declared', body: 'declare const window: i32\nconst x = window\nreturn passthrough', at: 'window', platform: 'wasm', refused: reachesEnvironment },
  { name: 'window for wasm, in the short form', body: 'const x = { window }\nreturn passthrough', at: 'window', platform: 'wasm', refused: reachesEnvironment }
]

const OWN_IN_SCOPE = [
  { name: 'const', body: 'const self = 1\nreturn { self, value: String(self) }' },
  { name: 'let', body: 'let self = 1\nreturn String(self)' },
  { name: 'var', body: 'var self = 1\nreturn String(self)' },
  { name: 'a function', body: 'function self () { return 1 }\nreturn String(self())' },
  { name: 'a class', body: 'class self {}\nreturn String(self)' },
  { name: 'an enum', body: 'enum self { a }\nreturn String(self.a)' },
  { name: 'a parameter', body: 'const same = (self: string) => self\nreturn same(heading)' },
  { name: 'a catch variable', body: 'try { String(heading) } catch (self) { return String(self) }\nreturn heading' },
  { name: 'a loop variable', body: 'for (const self of [1]) { String(self) }\nreturn heading' },
  { name: 'a name from a pattern', body: 'const { a: self } = passthrough\nreturn String(self)' }
]

const OWN_OUTSIDE_SCOPE = [
  { name: 'const', body: '{ const self = 1 }\nreturn String(self)' },
  { name: 'let', body: '{ let self = 1 }\nreturn String(self)' },
  { name: 'var', body: 'function holds () { var self = 1; return self }\nreturn String(self)' },
  { name: 'a function', body: 'function holds () { function self () {} return self }\nreturn String(self)' },
  { name: 'a function in a block', body: '{ function self () {} }\nreturn String(self)' },
  { name: 'a class', body: '{ class self {} }\nreturn String(self)' },
  { name: 'an enum', body: '{ enum self { a } }\nreturn String(self)' },
  { name: 'a parameter', body: 'const same = (self: string) => self\nreturn String(self)' },
  { name: 'a catch variable', body: 'try { String(heading) } catch (self) {}\nreturn String(self)' },
  { name: 'a loop variable', body: 'for (const self of [1]) {}\nreturn String(self)' },
  { name: 'a name from a pattern', body: '{ const [self] = [1] }\nreturn String(self)' }
]

const OF_EACH_TYPE = shapeOf([
  ['self', 'boolean'], ['top', 'number'], ['location', 'string'], ['history', 'text'], ['opener', 'markdown'],
  ['frames', 'link'], ['caches', 'storageResource'], ['alert', 'documentReference'], ['parent', 'components'],
  ['require', 'string']
])

const PARAMETERS_USED = [
  'const values = [self, top, location, history, opener, frames, caches, alert, parent]',
  "const node = dom.element('div')",
  'const answer = bridge.fetch(location)',
  'return { values, node, answer, given: passthrough.locale }'
].join('\n')

const DEMO_NAMES = words('siteCountdown siteFareEstimator siteVoyageTracker siteOpenNow')

const demoOf = (name: string) => {
  const component = COMPONENTS.find(one => one.name === name)
  if (component?.body === undefined) throw new Error(`no demo component ${name}`)
  const source = new URL(`../../../core/demo/site/dynamic/${component.body}.body`, import.meta.url)
  return {
    body: readFileSync(source, 'utf8'),
    shape: shapeOf(component.attributes.map(one => [one.name, one.type]))
  }
}

const WASM_OWN_NAMES = [
  'const a: i32 = i32.MAX_VALUE\nreturn passthrough',
  'const b = U32.MAX_VALUE\nreturn passthrough'
]

const inWasm = (name: string): string => `const x = ${name}\nreturn passthrough`

const wasmPlace = (name: string): Place => lastPlaceOf(inWasm(name), name)

const WASM_REFUSED = [
  ...EVALUATORS.map(name => ({ name, expected: evaluates(name, wasmPlace(name)) })),
  ...NETWORK.map(name => ({ name, expected: reachesNetwork(name, wasmPlace(name)) })),
  ...words('globalThis window global process localStorage document navigator arguments')
    .map(name => ({ name, expected: reachesEnvironment(name, wasmPlace(name)) }))
]

const WASM_CASES = [
  ...WASM_OWN_NAMES.map(body => ({ body, expected: [] as unknown[] })),
  ...WASM_REFUSED.map(({ name, expected }) => ({ body: inWasm(name), expected: [expected] }))
]

describe('the names a component may use', () => {
  it.each(named(ALLOWED))('COMPONENTS.CODE-11: each name of the list can be used: $name', async ({ name }) => {
    expect(await analyzed(mentioning(name))).toEqual([])
  })

  it.each(named(REFUSED))('COMPONENTS.CODE-11: any other name is refused: $name', async ({ name }) => {
    expect(await analyzed(mentioning(name))).toEqual([notAllowed(name, mentionPlace(name))])
  })

  it.each(OTHER_RULES)('COMPONENTS.CODE-11: the names other rules answer for: $name', async ({ body, expected }) => {
    expect(byRule(await analyzed(body))).toEqual(expected)
  })

  it.each(['web-esmodule', 'wasm'] as const)('COMPONENTS.CODE-11: compiling refuses a call of require too: %s', async platform => {
    const built = await adapter.compileBundle({
      body: REQUIRE_CALL, shape: HEADING, platform, fetchOrigins: [], ceilings: CEILINGS
    })

    expect(built.executableCode).toBeUndefined()
    expect(byRule(built.diagnostics)).toEqual(loads('"os"', lastPlaceOf(REQUIRE_CALL, 'require')))
  })

  it.each(REQUIRE_MENTIONED)('COMPONENTS.CODE-11: the names other rules answer for: $name', async ({ body, expected }) => {
    expect(byRule(await analyzed(body))).toEqual(expected)
  })
})

describe('what a use of a name is', () => {
  it.each(PLACES)('COMPONENTS.CODE-11: a use is found wherever it stands: $name', async ({ body, written = 'self' }) => {
    expect(await analyzed(body)).toEqual([notAllowed('self', firstPlaceOf(body, written))])
  })

  it.each(NO_USES)('COMPONENTS.CODE-11: what is no use is left alone: $name', async ({ body }) => {
    expect(await analyzed(body)).toEqual([])
  })

  it.each(LEAVING_NOTHING)('COMPONENTS.CODE-11: a declaration that leaves nothing declares nothing: $name', async ({ declaration }) => {
    const body = `${declaration}\nreturn String(self)`

    expect(await analyzed(body)).toEqual([notAllowed('self', lastPlaceOf(body, 'self'))])
  })

  it.each(HIDDEN_FROM_OTHER_RULES)('COMPONENTS.CODE-11: no rule is misled by it: $name', async ({ body, at, platform, refused }) => {
    expect(await analyzed(body, HEADING, platform)).toEqual([refused(at, lastPlaceOf(body, at))])
  })

  it.each(OWN_IN_SCOPE)('COMPONENTS.CODE-11: what the body declares is its own: $name, in its scope', async ({ body }) => {
    expect(await analyzed(body)).toEqual([])
  })

  it.each(OWN_OUTSIDE_SCOPE)('COMPONENTS.CODE-11: what the body declares is its own: $name, outside it', async ({ body }) => {
    expect(await analyzed(body)).toEqual([notAllowed('self', lastPlaceOf(body, 'self'))])
  })

  it('COMPONENTS.CODE-11: the parameters need no entry', async () => {
    expect(await analyzed(PARAMETERS_USED, OF_EACH_TYPE)).toEqual([])
  })

  it('COMPONENTS.CODE-11: the parameters need no entry', async () => {
    expect(await analyzed('return require("os")', OF_EACH_TYPE)).toEqual([])
  })

  it('COMPONENTS.CODE-11: compiling accepts a parameter named require', async () => {
    const built = await adapter.compileBundle({
      body: 'return require("os")', shape: OF_EACH_TYPE, platform: 'web-esmodule', fetchOrigins: [], ceilings: CEILINGS
    })

    expect(built.diagnostics).toEqual([])
    expect(built.executableCode).toEqual(expect.any(String))
  })

  it('COMPONENTS.CODE-11: each use is reported', async () => {
    const body = 'const a = self\nreturn String(self)'

    expect(byLine(await analyzed(body))).toEqual([
      notAllowed('self', { line: 1, column: 11 }),
      notAllowed('self', { line: 2, column: 15 })
    ])
  })
})

describe('the list and what it is for', () => {
  it.each(named(DEMO_NAMES))('COMPONENTS.CODE-11: the demo components can be published: $name', async ({ name }) => {
    const { body, shape } = demoOf(name)

    const diagnostics = await analyzed(body, shape)

    expect(diagnostics.filter(one => one.severity === 'fatal')).toEqual([])
  })

  it.each(WASM_CASES)('COMPONENTS.CODE-11, WASM.SOURCE-2: the list is not for wasm', async ({ body, expected }) => {
    expect(await analyzed(body, HEADING, 'wasm')).toEqual(expected)
  })

  it('COMPONENTS.CODE-11: a request without a platform', async () => {
    const body = mentioning('self')

    const diagnostics = await diagnosticsOf({ body, shape: HEADING, fetchOrigins: [] })

    expect(diagnostics).toEqual([notAllowed('self', mentionPlace('self'))])
  })
})
