import { describe, it, expect, vi } from 'vitest'
import { encodeValues, instantiate } from '../../testing/runModule.js'
import { moduleOf } from '../../testing/build.js'
import type { Ceilings } from '../../testing/build.js'

vi.setConfig({ testTimeout: 60_000 })

const lines = (...each: string[]): string => each.join('\n')

const built = async (body: string, ceilings?: Partial<Ceilings>) =>
  await instantiate(await moduleOf(body, undefined, ceilings))

const ran = async (body: string, ceilings?: Partial<Ceilings>, passthrough: number[] = []) =>
  (await built(body, ceilings)).call(encodeValues([], new Uint8Array(passthrough)))

const RESULT = { stopped: false, result: expect.any(Uint8Array) }
const stopped = (exhausted: number) => ({ stopped: true, exhausted })

const NODES = lines(
  'class Node { next: Node | null = null; constructor() {} }',
  'const first = new Node()',
  'let last = first',
  'for (let i = 0; i < 199; i++) { const node = new Node(); last.next = node; last = node }',
  'last.next = first',
  'return passthrough'
)

const DOWN = 'function down(n: i32): i32 { return n > 1 ? down(n - 1) + 1 : 1 }'

describe('what a module counts', () => {
  it.each([
    { name: 'for', count: 5, body: lines('for (let i = 0; i < 4; i++) {}', 'return passthrough') },
    { name: 'while', count: 5, body: lines('let i = 0', 'while (i < 4) { i++ }', 'return passthrough') },
    { name: 'do', count: 5, body: lines('let i = 0', 'do { i++ } while (i < 4)', 'return passthrough') },
    { name: 'a loop without a block', count: 5, body: lines('let i = 0', 'for (; i < 4;) i++', 'return passthrough') },
    { name: 'a callback', count: 4, body: lines('const a = [1, 2, 3]', 'a.forEach((x: i32): void => {})', 'return passthrough') },
    { name: 'a method', count: 4, body: lines('class A { constructor() {} m(): void {} }', 'const a = new A()', 'a.m()', 'a.m()', 'return passthrough') },
    { name: 'an accessor', count: 4, body: lines('class A { constructor() {} get v(): i32 { return 1 } }', 'const a = new A()', 'return new Uint8Array(a.v + a.v)') },
    { name: 'one of a generic class', count: 4, body: lines('class A<T> { constructor() {} get v(): i32 { return 1 } }', 'const a = new A<u8>()', 'return new Uint8Array(a.v + a.v)') },
    { name: 'a constructor', count: 3, body: lines('class A { constructor() {} }', 'new A()', 'new A()', 'return passthrough') },
    { name: 'a constant default', count: 3, body: lines('function f(a: i32 = 3): i32 { return a }', 'return new Uint8Array(f() + f())') }
  ])('WASM.MODULE-5, WASM.MODULE-3: each turn and each call counts one: $name', async ({ body, count }) => {
    expect(await ran(body, { fuel: count })).toEqual(RESULT)
    expect(await ran(body, { fuel: count - 1 })).toEqual(stopped(1))
  })

  it('WASM.MODULE-5: reading and writing a field counts nothing', async () => {
    const touched = Array.from({ length: 10 }, () => 'box.count = box.count + 1; box.bytes = box.bytes; box.value = box.value + 1')
    const body = lines(
      'class Box<T> {',
      '  count: i32 = 0',
      '  bytes: Uint8Array = new Uint8Array(1)',
      '  constructor (public value: T) {}',
      '}',
      'const box = new Box<i32>(1)',
      ...touched,
      'return passthrough'
    )

    expect(await ran(body, { fuel: 2 })).toEqual(RESULT)
  })

  it('WASM.MODULE-5: tidying up counts nothing', async () => {
    const instance = await built(NODES, { fuel: 400, allocation: 1_000_000 })
    const wrong: number[] = []

    for (let call = 0; call < 1000; call++) {
      if (instance.call(encodeValues([])).stopped) wrong.push(call)
    }

    expect(wrong).toEqual([])
  })
})

describe('where a module stops', () => {
  it.each([
    { name: 'a loop', exhausted: 1, body: lines('while (true) {}', 'return passthrough') },
    { name: 'the component itself', exhausted: 2, body: 'return component(passthrough)' },
    { name: 'two functions in turn', exhausted: 2, body: lines('function a(): void { b() }', 'function b(): void { a() }', 'a()', 'return passthrough') },
    { name: 'a method', exhausted: 2, body: lines('class A { constructor() {} m(): void { this.m() } }', 'new A().m()', 'return passthrough') },
    {
      name: 'an arrow in a static field',
      exhausted: 2,
      body: lines(
        'class Held { static step: ((n: i32) => void) | null = null }',
        'function start(): void { Held.step = (n: i32): void => { const again = Held.step; if (again !== null) again(n) }; Held.step!(0) }',
        'start()',
        'return passthrough'
      )
    },
    {
      name: 'an arrow written as the value of a static field',
      exhausted: 2,
      body: lines(
        'class Held { static step: (() => void) | null = null }',
        'class A { static f: () => void = (): void => { const again = Held.step; if (again !== null) { again(); again() } } }',
        'Held.step = A.f',
        'A.f()',
        'return passthrough'
      )
    },
    { name: 'an overridden method', exhausted: 2, body: lines('class A { constructor() {} m(): void {} }', 'class B extends A { constructor() { super() } m(): void { this.m() } }', 'const a: A = new B()', 'a.m()', 'return passthrough') },
    { name: 'a default', exhausted: 2, body: lines('function deep(): i32 { return deep() }', 'function f(n: i32 = deep()): i32 { return n }', 'return new Uint8Array(f())') },
    { name: 'a field that makes its class', exhausted: 2, body: lines('class A { next: A = new A() }', 'new A()', 'return passthrough') },
    { name: 'a generic accessor', exhausted: 2, body: lines('class A<T> { constructor() {} get v(): i32 { return this.v } }', 'const a = new A<u8>()', 'return new Uint8Array(a.v)') },
    { name: 'an operator', exhausted: 2, body: lines('class A { constructor() {} @operator("+") add(other: A): A { return this + other } }', 'new A() + new A()', 'return passthrough') }
  ])('WASM.MODULE-3: endless code stops: $name', async ({ body, exhausted }) => {
    expect(await ran(body)).toEqual(stopped(exhausted))
  })

  it.each([
    { name: 'a function that calls itself', body: lines(DOWN, 'down(passthrough[0])', 'return passthrough') },
    { name: 'a method that calls itself', body: lines('class A { constructor() {} down(n: i32): i32 { return n > 1 ? this.down(n - 1) + 1 : 1 } }', 'new A().down(passthrough[0])', 'return passthrough') },
    { name: 'siblings one after the other', body: lines(DOWN, 'for (let i = 0; i < 100; i++) down(passthrough[0])', 'return passthrough') }
  ])('WASM.MODULE-3: how deep calls nest: $name', async ({ body }) => {
    const code = await moduleOf(body, undefined, { depth: 8 })
    const calledWith = async (nested: number) => (await instantiate(code)).call(encodeValues([], new Uint8Array([nested])))

    expect(await calledWith(7)).toEqual(RESULT)
    expect(await calledWith(8)).toEqual(stopped(2))
    expect(await calledWith(7)).toEqual(RESULT)
  })

  it('WASM.MODULE-3: memory grows to its ceiling', async () => {
    const body = lines('const held = new Array<Uint8Array>()', 'while (true) held.push(new Uint8Array(65536))', 'return passthrough')
    const instance = await built(body, { allocation: 1_000_000 })

    expect(instance.call(encodeValues([]))).toEqual(stopped(0))
    expect(instance.pages()).toBeLessThanOrEqual(1 + Math.ceil(1_000_000 / 65_536))
  })

  it.each([
    { name: 'an endless loop', body: lines('class A { static x: i32 = spin() }', 'function spin(): i32 { while (true) {} return 0 }', 'return new Uint8Array(A.x)') },
    { name: 'endless calls', body: lines('class A { static x: i32 = deep() }', 'function deep(): i32 { return deep() }', 'return new Uint8Array(A.x)') }
  ])('WASM.MODULE-3: what runs while the instance is made is limited too: $name', async ({ body }) => {
    const code = await moduleOf(body)

    await expect(instantiate(code)).rejects.toThrow(WebAssembly.RuntimeError)
  })

  it('WASM.MODULE-3: the count is anew for each run', async () => {
    const instance = await built(lines('for (let i = 0; i < 100; i++) {}', 'return passthrough'), { fuel: 150 })

    for (let run = 0; run < 3; run++) expect(instance.call(encodeValues([]))).toEqual(RESULT)
  })

  it('WASM.MODULE-3: a run forgets why the one before it stopped', async () => {
    const instance = await built(lines('if (passthrough[0] == 1) { while (true) {} }', 'return new Uint8Array(passthrough[5])'), { fuel: 100 })
    const calledWith = (first: number) => instance.call(encodeValues([], new Uint8Array([first])))

    expect(calledWith(1)).toEqual(stopped(1))
    expect(calledWith(0)).toEqual(stopped(0))
  })

  it('WASM.MODULE-3: a fault stops with exhausted 0', async () => {
    const body = lines('const a = new Uint8Array(1)', 'return new Uint8Array(a[passthrough.length + 5])')

    expect(await ran(body)).toEqual(stopped(0))
  })
})
