import { describe, it, expect, vi } from 'vitest'
import type { AttributeType } from '@genoacms/internal/attributes'
import { encodeValues, instantiate } from '../../testing/runModule.js'
import type { Value, ValueType, Written } from '../../testing/runModule.js'
import { moduleOf, shapeOf } from '../../testing/build.js'

vi.setConfig({ testTimeout: 60_000 })

const utf8 = (value: string): Uint8Array => new TextEncoder().encode(value)

const returned = async (code: Uint8Array, values: Uint8Array): Promise<Uint8Array> => {
  const outcome = (await instantiate(code)).call(values)
  if (outcome.stopped) throw new Error(`stopped with exhausted ${outcome.exhausted}`)
  return outcome.result
}

const WRITERS = `
function word (out: u8[], value: u32): void { for (let i: u32 = 0; i < 4; i++) out.push(<u8>(value >> (8 * i))) }
function raw (out: u8[], value: Uint8Array): void { for (let i = 0; i < value.length; i++) out.push(value[i]) }
function sized (out: u8[], value: Uint8Array): void { word(out, value.length); raw(out, value) }
function text (out: u8[], value: string): void { sized(out, Uint8Array.wrap(String.UTF8.encode(value))) }
function float (out: u8[], value: f64): void {
  const bytes = new Uint8Array(8)
  new DataView(bytes.buffer).setFloat64(0, value, true)
  raw(out, bytes)
}
`

const writerOf = (type: ValueType, name: string): string => {
  switch (type) {
    case 'boolean': return `out.push(${name} ? 1 : 0)`
    case 'number': return `float(out, ${name})`
    case 'string':
    case 'text':
    case 'markdown':
      return `text(out, ${name})`
    case 'link':
    case 'storageResource':
      return `word(out, ${name}.length); for (let i = 0; i < ${name}.length; i++) text(out, ${name}[i])`
    case 'documentReference':
      return `word(out, ${name}.length); for (let i = 0; i < ${name}.length; i++) { text(out, ${name}[i].collection); text(out, ${name}[i].id) }`
    case 'components':
      return `word(out, ${name}.length); for (let i = 0; i < ${name}.length; i++) sized(out, ${name}[i])`
    case 'passthrough': return `sized(out, ${name})`
  }
}

const echoOf = (types: AttributeType[]): Promise<Uint8Array> => {
  const names = types.map((_, index) => `a${index}`)
  const body = [
    WRITERS,
    'const out = new Array<u8>()',
    ...types.map((type, index) => writerOf(type, names[index])),
    writerOf('passthrough', 'passthrough'),
    'const result = new Uint8Array(out.length)',
    'for (let i = 0; i < result.length; i++) result[i] = out[i]',
    'return result'
  ].join('\n')
  return moduleOf(body, shapeOf(types.map((type, index) => [names[index], type])))
}

const references = [{ collection: 'authors', id: 'ada' }, { collection: '', id: '' }, { collection: 'čísla', id: '𝄞' }]
const many = Array.from({ length: 1000 }, (_, index) => `item-${index}`)
const texts = ['', 'plain', '𝄞 outside 😀 the basic plane', 'x'.repeat(100_000)]
const lists = [[], [''], ['https://a.test/1', '', 'https://a.test/čaj?q=😀'], many]

const VALUES: Array<{ type: AttributeType, values: Value[] }> = [
  { type: 'boolean', values: [false, true] },
  { type: 'number', values: [0, 1.5, -0, Number.NaN, Number.MAX_VALUE, Number.MIN_VALUE, -Infinity] },
  { type: 'string', values: texts },
  { type: 'text', values: texts },
  { type: 'markdown', values: ['', '<p>A <em>word</em></p>', '<p>😀</p>'] },
  { type: 'link', values: lists },
  { type: 'storageResource', values: lists },
  { type: 'documentReference', values: [[], references.slice(0, 1), references, many.map(id => ({ collection: 'items', id }))] },
  { type: 'components', values: [[], [new Uint8Array(0)], [utf8('a'), new Uint8Array([0, 255, 128])], many.map(utf8), [new Uint8Array(100_000).fill(7)]] }
]

const seeded = (seed: number) => {
  let state = seed
  return (below: number): number => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0
    return (state >>> 8) % below
  }
}

type Random = ReturnType<typeof seeded>

const several = <Item>(random: Random, item: () => Item): Item[] => Array.from({ length: random(5) }, item)

const randomText = (random: Random): string =>
  several(random, () => ['a', ' ', '\n', '\0', 'č', '€', '😀'][random(7)]).join('')

const randomBytes = (random: Random): Uint8Array => new Uint8Array(several(random, () => random(256)))

const randomNumber = (random: Random): number => (random(2) === 0 ? 1 : -1) * random(1_000_000) / (random(100) + 1)

const randomValue = (random: Random, type: AttributeType): Value => {
  switch (type) {
    case 'boolean': return random(2) === 0
    case 'number': return randomNumber(random)
    case 'string':
    case 'text':
    case 'markdown':
      return randomText(random)
    case 'link':
    case 'storageResource':
      return several(random, () => randomText(random))
    case 'documentReference': return several(random, () => ({ collection: randomText(random), id: randomText(random) }))
    case 'components': return several(random, () => randomBytes(random))
  }
}

describe('a module for wasm', () => {
  it.fails('WASM.MODULE-1: a module exports what a program calls, and imports nothing', async () => {
    const module = new WebAssembly.Module(new Uint8Array(await moduleOf('return passthrough')))
    const exported = WebAssembly.Module.exports(module).map(({ name, kind }) => `${name} ${kind}`).sort()

    expect(exported).toEqual(['exhausted global', 'input function', 'memory memory', 'output function', 'run function'])
    expect(WebAssembly.Module.imports(module)).toEqual([])
  })

  it.fails.each([{ length: 0 }, { length: 1 }, { length: 65_536 }, { length: 300_000 }])(
    'WASM.MODULE-1: a result of any length is read back: $length',
    async ({ length }) => {
      const body = 'const out = new Uint8Array(<i32>size)\nfor (let i = 0; i < out.length; i++) out[i] = <u8>(i % 251)\nreturn out'
      const code = await moduleOf(body, shapeOf([['size', 'number']]))

      const result = await returned(code, encodeValues([{ type: 'number', value: length }]))

      expect(result).toEqual(Uint8Array.from({ length }, (_, index) => index % 251))
    }
  )

  it.fails('WASM.MODULE-1: an instance is called many times', async () => {
    const body = [
      'const held = new Array<Uint8Array>()',
      'for (let i = 0; i < 16; i++) held.push(new Uint8Array(64))',
      'held[15][0] = passthrough[0]',
      'return held[15]'
    ].join('\n')
    const instance = await instantiate(await moduleOf(body))
    const wrong: number[] = []
    let early = 0

    for (let call = 1; call <= 10_000; call++) {
      const outcome = instance.call(encodeValues([], new Uint8Array([call % 256])))
      if (outcome.stopped || outcome.result.length !== 64 || outcome.result[0] !== call % 256) wrong.push(call)
      if (call === 100) early = instance.pages()
    }

    expect(wrong).toEqual([])
    expect(instance.pages()).toBe(early)
  })

  it.fails('WASM.MODULE-1: equal values give a new instance an equal result', async () => {
    const body = [
      'class Counter { static runs: u8 = 0 }',
      'Counter.runs++',
      'const out = new Uint8Array(1)',
      'out[0] = Counter.runs',
      'return out'
    ].join('\n')
    const code = await moduleOf(body)
    const twice = async () => {
      const instance = await instantiate(code)
      return [instance.call(encodeValues([])), instance.call(encodeValues([]))]
    }

    const one = await twice()
    const other = await twice()

    expect(one).toEqual(other)
    expect(one[1]).not.toEqual(one[0])
  })
})

describe('the values of a module', () => {
  it.fails.each(VALUES)('WASM.MODULE-2: $type arrives as it was written', async ({ type, values }) => {
    const code = await echoOf([type])

    for (const value of values) {
      const written = encodeValues([{ type, value }], utf8('pass'))
      expect(await returned(code, written)).toEqual(written)
    }
  })

  it.fails('WASM.MODULE-2: the values stand in the attribute order, passthrough last', async () => {
    const body = 'return Uint8Array.wrap(String.UTF8.encode(name + ":" + count.toString() + ":" + flag.toString() + ":" + passthrough[0].toString()))'
    const values: Record<string, Written> = {
      name: { type: 'string', value: 'x' },
      count: { type: 'number', value: 3 },
      flag: { type: 'boolean', value: true }
    }

    for (const order of [['name', 'count', 'flag'], ['flag', 'name', 'count']]) {
      const code = await moduleOf(body, shapeOf(order.map(name => [name, values[name].type as AttributeType])))
      const written = encodeValues(order.map(name => values[name]), new Uint8Array([7]))

      expect(new TextDecoder().decode(await returned(code, written))).toBe('x:3.0:true:7')
    }
  })

  it.fails.each<{ name: string, type: AttributeType, values: number[] }>([
    { name: 'nothing', type: 'string', values: [] },
    { name: 'half a length', type: 'string', values: [1, 0] },
    { name: 'a length beyond the end', type: 'string', values: [100, 0, 0, 0, 97, 98, 99] },
    { name: 'a count of 2^32 - 1', type: 'link', values: [255, 255, 255, 255] }
  ])('WASM.MODULE-2: values that end too early stop the module: $name', async ({ type, values }) => {
    const instance = await instantiate(await moduleOf('return passthrough', shapeOf([['value', type]])))
    instance.load(new Uint8Array(values))
    const pages = instance.pages()

    expect(instance.run()).toEqual({ stopped: true, exhausted: 0 })
    expect(instance.pages()).toBe(pages)
  })

  it.fails('WASM.MODULE-2: a component in a component', async () => {
    const leaf = await moduleOf('return Uint8Array.wrap(String.UTF8.encode(name))', shapeOf([['name', 'string']]))
    const parent = await moduleOf([
      'let length = 0',
      'for (let i = 0; i < children.length; i++) length += children[i].length',
      'const out = new Uint8Array(length)',
      'let at = 0',
      'for (let i = 0; i < children.length; i++) { out.set(children[i], at); at += children[i].length }',
      'return out'
    ].join('\n'), shapeOf([['children', 'components']]))
    const named = (value: string) => returned(leaf, encodeValues([{ type: 'string', value }]))
    const holding = (children: Uint8Array[]) => returned(parent, encodeValues([{ type: 'components', value: children }]))

    const inner = await holding([await named('a'), await named('b')])
    const outer = await holding([inner, await named('c')])

    expect(outer).toEqual(utf8('abc'))
  })
})

describe('any values', () => {
  it.fails('WASM.MODULE-2: any values arrive as they were written', async () => {
    const random = seeded(98)
    const types = VALUES.map(({ type }) => type)

    for (let shape = 0; shape < 4; shape++) {
      const chosen = Array.from({ length: random(6) + 1 }, () => types[random(types.length)])
      const code = await echoOf(chosen)
      for (let round = 0; round < 20; round++) {
        const written = encodeValues(chosen.map(type => ({ type, value: randomValue(random, type) })), randomBytes(random))
        expect(await returned(code, written), `shape ${chosen.join(', ')}, round ${round}`).toEqual(written)
      }
    }
  })
})
