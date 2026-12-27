import { describe, it, expect, vi, afterEach } from 'vitest'
import { compileBundle } from '@genoacms/language-adapter-ts/runtime'
import type { Attribute, AttributeType, ComponentHeaderAttributes } from '@genoacms/internal/attributes'
import type { ComponentShape } from '@genoacms/internal/languageAdapter'
import { handModule, base64Of, wasmNode, DEFAULT_CEILINGS } from '../../test/wasmModules.js'
import { prebuiltNode, dynamicNode } from '../../test/compositions.js'

const ENTRY = './index.js'
const BUILDING_MS = 60_000

interface Failure { component: string, reason: string }

interface Options {
  components?: Record<string, (props: Record<string, unknown>) => unknown>
  passthrough?: Uint8Array
  onfailure?: (failure: Failure) => void
}

const runWasm = async (node: unknown, options?: Options): Promise<Uint8Array> => {
  const entry = await import(/* @vite-ignore */ ENTRY) as { runWasm: (...args: unknown[]) => Promise<Uint8Array> }
  return await entry.runWasm(node, options)
}

const EACH_VALUE = `const out = new Array<u8>()
const which = passthrough.length > 0 ? passthrough[0] : 0 as u8
let words = ''
if (which == 0) out.push(flag ? 1 : 0)
if (which == 1) {
  const eight = new Uint8Array(8)
  new DataView(eight.buffer).setFloat64(0, amount, true)
  for (let i = 0; i < 8; i++) out.push(eight[i])
}
if (which == 2) words = title
if (which == 3) words = summary
if (which == 4) words = article
if (which == 5) words = links.length.toString() + ':' + links.join('|')
if (which == 6) words = files.length.toString() + ':' + files.join('|')
if (which == 7) {
  words = related.length.toString() + ':'
  for (let i = 0; i < related.length; i++) words += related[i].collection + '/' + related[i].id + ';'
}
if (which == 8) {
  words = cards.length.toString() + ':'
  for (let i = 0; i < cards.length; i++) words += String.UTF8.decode(cards[i].buffer) + ';'
}
const encoded = Uint8Array.wrap(String.UTF8.encode(words))
for (let i = 0; i < encoded.length; i++) out.push(encoded[i])
const result = new Uint8Array(out.length)
for (let i = 0; i < out.length; i++) result[i] = out[i]
return result`

const SAY = 'return Uint8Array.wrap(String.UTF8.encode(word))'

const JOIN = `let size = 0
for (let i = 0; i < cards.length; i++) size += cards[i].length
const joined = new Uint8Array(size)
let at = 0
for (let i = 0; i < cards.length; i++) {
  joined.set(cards[i], at)
  at += cards[i].length
}
return joined`

const ECHO = `const out = new Array<u8>()
out.push(passthrough.length as u8)
for (let i = 0; i < passthrough.length; i++) out.push(passthrough[i])
for (let i = 0; i < cards.length; i++) {
  for (let j = 0; j < cards[i].length; j++) out.push(cards[i][j])
}
const result = new Uint8Array(out.length)
for (let i = 0; i < out.length; i++) result[i] = out[i]
return result`

const ENDLESS = `while (true) {}
return new Uint8Array(0)`

const DEEP = `function down (n: i32): i32 { return down(n + 1) + 1 }
const result = new Uint8Array(1)
result[0] = down(0) as u8
return result`

const PAST_END = `const none = new Uint8Array(0)
const result = new Uint8Array(1)
result[0] = none[passthrough.length]
return result`

const GROWING = `const room = new Uint8Array(500000)
room[room.length - 1] = 7
const encoded = Uint8Array.wrap(String.UTF8.encode(word))
const result = new Uint8Array(encoded.length + 1)
result.set(encoded, 0)
result[encoded.length] = room[room.length - 1]
return result`

const COUNTING = `class Seen {
  static times: u8 = 0
}
Seen.times++
const result = new Uint8Array(1)
result[0] = Seen.times
return result`

type Declared = [name: string, type: AttributeType]

const shapeOf = (declared: Declared[]): ComponentShape => {
  const attributes: ComponentHeaderAttributes = {}
  declared.forEach(([name, type], index) => {
    attributes[`a${index}`] = { uid: `a${index}`, name, type, schema: { title: name, description: '', required: false } } as Attribute
  })
  return { attributes, attributeOrder: declared.map((_, index) => `a${index}`) }
}

/** The module the TypeScript adapter builds for `wasm`, in base64. */
const built = async (body: string, declared: Declared[] = [], ceilings = DEFAULT_CEILINGS): Promise<string> => {
  const { executableCode, diagnostics } = await compileBundle({
    body,
    shape: shapeOf(declared),
    platform: 'wasm',
    ceilings: { fuel: ceilings.maxFuel, depth: ceilings.maxDepth, allocation: ceilings.maxAllocation },
    fetchOrigins: []
  })
  const code: unknown = executableCode
  if (!(code instanceof Uint8Array)) {
    throw new Error(`the adapter built no module: ${diagnostics.map(one => `${one.rule}: ${one.message}`).join('; ')}`)
  }
  return base64Of(code)
}

const WORD: Declared[] = [['word', 'string']]
const CARDS: Declared[] = [['cards', 'components']]

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text)
const textOf = (bytes: Uint8Array): string => new TextDecoder().decode(bytes)

const failureOf = async (running: Promise<unknown>): Promise<Error> => {
  const failure = await running.then(() => { throw new Error('the run succeeded') }, (error: unknown) => error)
  expect(failure).toBeInstanceOf(Error)
  return failure as Error
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const EVERY: Declared[] = [
  ['flag', 'boolean'], ['amount', 'number'], ['title', 'string'], ['summary', 'text'], ['article', 'markdown'],
  ['links', 'link'], ['files', 'storageResource'], ['related', 'documentReference'], ['cards', 'components']
]

const float64 = (value: number): number[] => {
  const bytes = new Uint8Array(8)
  new DataView(bytes.buffer).setFloat64(0, value, true)
  return [...bytes]
}

const full = async (): Promise<unknown[]> => {
  const say = await built(SAY, WORD)
  const card = (word: string) => wasmNode(say, { values: [word] })
  return [
    true, -1.5, 'Žluť', 'long\ntext', '<p>x</p>', ['https://a', 'https://b'], ['https://f'],
    [{ collection: 'posts', id: '1' }], [card('one'), card('two')]
  ]
}

const empty = async (): Promise<unknown[]> => [false, 0, '', '', '', [], [], [], []]

describe('running a WebAssembly build', () => {
  it.each([
    { type: 'boolean', which: 0, values: full, expected: [1] },
    { type: 'number', which: 1, values: full, expected: float64(-1.5) },
    { type: 'string', which: 2, values: full, expected: [...utf8('Žluť')] },
    { type: 'text', which: 3, values: full, expected: [...utf8('long\ntext')] },
    { type: 'markdown', which: 4, values: full, expected: [...utf8('<p>x</p>')] },
    { type: 'link', which: 5, values: full, expected: [...utf8('2:https://a|https://b')] },
    { type: 'storageResource', which: 6, values: full, expected: [...utf8('1:https://f')] },
    { type: 'documentReference', which: 7, values: full, expected: [...utf8('1:posts/1;')] },
    { type: 'components', which: 8, values: full, expected: [...utf8('2:one;two;')] },
    { type: 'an empty link', which: 5, values: empty, expected: [...utf8('0:')] },
    { type: 'an empty storageResource', which: 6, values: empty, expected: [...utf8('0:')] },
    { type: 'an empty documentReference', which: 7, values: empty, expected: [...utf8('0:')] },
    { type: 'empty components', which: 8, values: empty, expected: [...utf8('0:')] }
  ])('SDK.RENDER-5, WASM.MODULE-2: a module gets each value: $type', async ({ which, values, expected }) => {
    const node = wasmNode(await built(EACH_VALUE, EVERY), { values: await values(), slots: [8] })

    const bytes = await runWasm(node, { passthrough: new Uint8Array([which]) })

    expect([...bytes]).toEqual(expected)
  }, BUILDING_MS)

  it('SDK.RENDER-5: children run first, in the order of the slot', async () => {
    const say = await built(SAY, WORD)
    const inner = prebuiltNode('Frame', { inner: [wasmNode(say, { values: ['a'] })] }, ['inner'])
    const node = wasmNode(await built(JOIN, CARDS), { values: [[inner, wasmNode(say, { values: ['b'] })]], slots: [0] })
    const Frame = ({ inner }: Record<string, unknown>) =>
      utf8(`[${(inner as Uint8Array[]).map(textOf).join('')}]`)

    const bytes = await runWasm(node, { components: { Frame } })

    expect(textOf(bytes)).toBe('[a]b')
  }, BUILDING_MS)

  it('SDK.RENDER-5: a prebuilt component gets its slots as bytes', async () => {
    const leaf = wasmNode(await built(SAY, WORD), { values: ['x'] })
    const Score = vi.fn((_props: Record<string, unknown>) => utf8('scored'))
    const node = prebuiltNode('Score', { title: 'Hi', body: [leaf] }, ['body'])

    const bytes = await runWasm(node, { components: { Score } })

    expect(textOf(bytes)).toBe('scored')
    expect(Score).toHaveBeenCalledTimes(1)
    expect(Score).toHaveBeenCalledWith({ title: 'Hi', body: [utf8('x')] })
  }, BUILDING_MS)

  it('SDK.RENDER-5: passthrough reaches every module, and is empty when absent', async () => {
    const code = await built(ECHO, CARDS)
    const node = wasmNode(code, { values: [[wasmNode(code, { values: [[]], slots: [0] })]], slots: [0] })

    const given = await runWasm(node, { passthrough: new Uint8Array([7, 8]) })
    const absent = await runWasm(node)

    expect([...given]).toEqual([2, 7, 8, 2, 7, 8])
    expect([...absent]).toEqual([0, 0])
  }, BUILDING_MS)

  const limited = (over: Partial<typeof DEFAULT_CEILINGS>) => ({ ...DEFAULT_CEILINGS, ...over })

  const compiled = async (body: string, ceilings = DEFAULT_CEILINGS) =>
    wasmNode(await built(body, [], ceilings), { ceilings })

  const written = (module: Parameters<typeof handModule>[0]) => wasmNode(base64Of(handModule(module)))

  const score = () => prebuiltNode('Score')

  const FAULTS: Array<{ name: string, node: () => Promise<unknown> | unknown, components?: Options['components'], reason: RegExp }> = [
    { name: 'out of fuel', node: () => compiled(ENDLESS, limited({ maxFuel: 1000 })), reason: /^guard-exhausted: fuel \(limit 1000\)$/ },
    { name: 'too deep', node: () => compiled(DEEP, limited({ maxDepth: 10 })), reason: /^guard-exhausted: depth \(limit 10\)$/ },
    { name: 'no base64', node: () => wasmNode('not base64!'), reason: /^module-evaluation-failed: ./ },
    { name: 'no module', node: () => wasmNode(base64Of(utf8('nothing'))), reason: /^module-evaluation-failed: ./ },
    { name: 'an import', node: () => written({ importing: true }), reason: /^module-evaluation-failed: ./ },
    { name: 'a lacking export', node: () => written({ without: 'run' }), reason: /^module-evaluation-failed: ./ },
    { name: 'a stop with exhausted 0', node: () => compiled(PAST_END), reason: /^component-threw: RuntimeError: ./ },
    { name: 'a stop while the instance is made', node: () => written({ startTraps: true }), reason: /^component-threw: RuntimeError: ./ },
    { name: 'a stop with an exhausted that cannot be read', node: () => written({ run: 'stops', unreadable: true }), reason: /^component-threw: RuntimeError: ./ },
    { name: 'an address outside the memory', node: () => written({ input: 65534 }), reason: /^component-threw: ./ },
    { name: 'a throwing prebuilt component', node: score, components: { Score: () => { throw new Error('boom') } }, reason: /^component-threw: Error: boom$/ },
    { name: 'another platform', node: () => dynamicNode('Web'), reason: /^unsupported-platform: web-esmodule$/ },
    { name: 'a prebuilt component not supplied', node: score, components: {}, reason: /^component-not-supplied: 'Score'$/ },
    { name: 'no bytes', node: score, components: { Score: () => 'bytes' }, reason: /^component-returned-no-bytes: 'Score'$/ }
  ]

  it.each(FAULTS)('SDK.RENDER-5: a fault of the outer node: $name', async ({ node, components, reason }) => {
    const running = runWasm(await node(), { components })

    expect((await failureOf(running)).message).toMatch(reason)
  }, BUILDING_MS)

  it('SDK.RENDER-5: a fault below leaves that node out', async () => {
    const say = await built(SAY, WORD)
    const ceilings = limited({ maxFuel: 1000 })
    const endless = wasmNode(await built(ENDLESS, [], ceilings), { name: 'Endless', ceilings })
    const cards = [wasmNode(say, { values: ['a'] }), endless, wasmNode(say, { values: ['b'] })]
    const node = wasmNode(await built(JOIN, CARDS), { values: [cards], slots: [0] })
    const onfailure = vi.fn()

    const bytes = await runWasm(node, { onfailure })

    expect(textOf(bytes)).toBe('ab')
    expect(onfailure).toHaveBeenCalledTimes(1)
    expect(onfailure).toHaveBeenCalledWith({ component: 'Endless', reason: 'guard-exhausted: fuel (limit 1000)' })
  }, BUILDING_MS)

  it.each([
    { name: 'input beyond the end', module: { input: 65534 } },
    { name: 'output beyond the end', module: { run: 4, output: 65534 } },
    { name: 'a length beyond the end', module: { run: 70_000 } },
    { name: 'a negative address', module: { run: 4, output: -8 } },
    { name: 'one of a module that claims to be exhausted', module: { run: 'claims-fuel' as const, output: 65534 } }
  ])('SDK.RENDER-5: an address outside the memory is refused: $name', async ({ module }) => {
    const running = runWasm(written(module))

    expect((await failureOf(running)).message).toMatch(/^component-threw: ./)
  })

  it('SDK.RENDER-5: the memory is taken anew when it grew', async () => {
    const value = 'x'.repeat(200_000)
    const node = wasmNode(await built(GROWING, WORD), { values: [value] })

    const bytes = await runWasm(node)

    expect(bytes).toHaveLength(value.length + 1)
    expect(textOf(bytes.slice(0, -1))).toBe(value)
    expect(bytes.at(-1)).toBe(7)
  }, BUILDING_MS)

  const countedCompilations = (): { count: () => number } => {
    const real = WebAssembly
    let count = 0
    const counting = <F extends (...args: never[]) => unknown>(compile: F, isCompilation: (first: unknown) => boolean): F =>
      new Proxy(compile, {
        apply: (target, self, args: unknown[]) => {
          if (isCompilation(args[0])) count += 1
          return Reflect.apply(target, self, args)
        }
      })
    const Module = new Proxy(real.Module, {
      construct: (target, args) => {
        count += 1
        return Reflect.construct(target, args) as object
      }
    })
    vi.stubGlobal('WebAssembly', Object.assign(Object.create(real) as typeof WebAssembly, {
      Module,
      compile: counting(real.compile, () => true),
      instantiate: counting(real.instantiate as (...args: never[]) => unknown, first => !(first instanceof real.Module))
    }))
    return { count: () => count }
  }

  it('SDK.RENDER-5: a module is compiled once for each publication', async () => {
    const say = await built(SAY, WORD)
    const placed = (publicationId: string, word: string) =>
      wasmNode(say, { uid: 'counted', publicationId, values: [word] })
    const node = prebuiltNode('Row', { body: [placed('first', 'a'), placed('first', 'b'), placed('first', 'c'), placed('second', 'd')] }, ['body'])
    const Row = ({ body }: Record<string, unknown>) => utf8((body as Uint8Array[]).map(textOf).join(''))
    const compilations = countedCompilations()

    const first = await runWasm(node, { components: { Row } })
    const again = await runWasm(node, { components: { Row } })

    expect([textOf(first), textOf(again)]).toEqual(['abcd', 'abcd'])
    expect(compilations.count()).toBe(2)
  }, BUILDING_MS)

  it('SDK.RENDER-5: a compilation that failed is tried again', async () => {
    const real = WebAssembly.compile
    vi.spyOn(WebAssembly, 'compile').mockRejectedValueOnce(new Error('no memory')).mockImplementation(real)
    const node = written({ run: 0 })

    expect((await failureOf(runWasm(node))).message).toBe('module-evaluation-failed: Error: no memory')
    expect(await runWasm(node)).toHaveLength(0)
  })

  it('SDK.RENDER-5, WASM.MODULE-1: a result of no bytes is not asked for', async () => {
    expect(await runWasm(written({ run: 0, output: 'stops' }))).toHaveLength(0)
  })

  it('SDK.RENDER-5: a run does not see the one before', async () => {
    const node = wasmNode(await built(COUNTING))

    const first = await runWasm(node)
    const second = await runWasm(node)

    expect([...first]).toEqual([1])
    expect([...second]).toEqual([1])
  }, BUILDING_MS)
})
