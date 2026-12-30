import { describe, it, expect, vi, afterEach } from 'vitest'
import type { ChildProcess, ForkOptions } from 'node:child_process'
import { createRequire } from 'node:module'
import type { AttributeType } from '@genoacms/internal/attributes'
import type { ComponentShape, Diagnostic } from '@genoacms/internal/languageAdapter'
import adapter from '../index.js'
import { encodeValues, instantiate } from '../../testing/runModule.js'
import { buildForWasm, moduleOf, shapeOf } from '../../testing/build.js'

const processes = vi.hoisted(() => ({
  started: [] as Array<{ child: unknown, options: unknown }>,
  changed: (argument: string): string => argument
}))

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  const fork = (path: string, args: string[], options: ForkOptions): ChildProcess => {
    const child = actual.fork(path, args, { ...options, execArgv: options.execArgv?.map(one => processes.changed(one)) })
    processes.started.push({ child, options })
    return child
  }
  return { ...actual, fork, default: { ...actual, fork } }
})

vi.setConfig({ testTimeout: 60_000 })

afterEach(() => {
  processes.changed = argument => argument
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

const lines = (...each: string[]): string => each.join('\n')

const onThirdLine = (line: string): string => lines('const a0 = 1', 'const b0 = 2', line, 'return passthrough')

const COLOR = shapeOf([['color', 'string']])

const analyzed = async (body: string, shape: ComponentShape = COLOR) => {
  const request = { body, shape, platform: 'wasm', fetchOrigins: [] }
  return await adapter.analyze(request)
}

const signatureFor = async (shape: ComponentShape, platform: string) => {
  const request = { shape, platform }
  return await (adapter.emitSignature as unknown as (asked: typeof request) => Promise<{ text: string, diagnostics: Diagnostic[] }>)(request)
}

const resultOf = async (body: string, shape?: ComponentShape, values: Uint8Array = encodeValues([])) => {
  const outcome = (await instantiate(await moduleOf(body, shape))).call(values)
  if (outcome.stopped) throw new Error(`stopped with exhausted ${outcome.exhausted}`)
  return outcome.result
}

const fatal = (rule: string, message: string) => ({ type: 'language-rule', severity: 'fatal', rule, message })

const compilationFailed = (message: string, line: number, column: number) =>
  ({ ...fatal('compilation-failed', message), line, column })

const UNSAFE = 'Operation is unsafe.'

const EVERY_TYPE: Array<[string, AttributeType]> = [
  ['flag', 'boolean'], ['amount', 'number'], ['label', 'string'], ['story', 'text'], ['prose', 'markdown'],
  ['links', 'link'], ['images', 'storageResource'], ['related', 'documentReference'], ['children', 'components']
]

const SIGNATURE = lines(
  'export default function component (',
  '  flag: bool,',
  '  amount: f64,',
  '  label: string,',
  '  story: string,',
  '  prose: string,',
  '  links: string[],',
  '  images: string[],',
  '  related: DocumentReference[],   // { collection: string, id: string }',
  '  children: Uint8Array[],',
  '  passthrough: Uint8Array',
  '): Uint8Array {'
)

const reservedName = (name: string) => fatal('reserved-parameter-name', `The prop name "${name}" is reserved and cannot name a parameter. Choose another prop name.`)
const reservedWord = (name: string) => fatal('reserved-parameter-name', `The prop name "${name}" is a reserved word in TypeScript and cannot name a parameter. Choose another prop name.`)

const REFUSED_PROP_NAMES = [
  { name: 'an empty one', props: [''], refusal: fatal('unnameable-attribute', 'One attribute has no prop name yet. Set one in the registrar, and it becomes a parameter.') },
  { name: 'one of invalid syntax', props: ['a-b'], refusal: fatal('unnameable-attribute', 'The prop name "a-b" cannot be a parameter name. A prop name must start with an ASCII letter and contain only ASCII letters, digits, or underscores.') },
  { name: 'a reserved one', props: ['key'], refusal: reservedName('key') },
  { name: 'dom', props: ['dom'], refusal: reservedName('dom') },
  { name: 'bridge', props: ['bridge'], refusal: reservedName('bridge') },
  { name: 'a reserved word', props: ['class'], refusal: reservedWord('class') },
  { name: 'one taken before', props: ['title', 'title'], refusal: fatal('colliding-attribute-names', 'More than one attribute has the prop name "title". Each attribute must have a unique prop name.') },
  { name: 'of', props: ['of'], refusal: reservedWord('of') }
]

const twiceShaped = (props: string[]): ComponentShape => {
  const shape = shapeOf(props.map((_, index) => [`p${index}`, 'string']))
  props.forEach((prop, index) => { shape.attributes[`uid-p${index}`].name = prop })
  return shape
}

describe('the signature for wasm', () => {
  it('WASM.SOURCE-1: the signature of a body for wasm', async () => {
    expect(await signatureFor(shapeOf(EVERY_TYPE), 'wasm')).toEqual({ text: SIGNATURE, diagnostics: [] })
  })

  it.each(REFUSED_PROP_NAMES)('WASM.SOURCE-1, COMPONENTS.CODE-3: a prop name that cannot be a parameter: $name', async ({ props, refusal }) => {
    const signature = await signatureFor(twiceShaped(props), 'wasm')

    expect(signature.text).toContain('): Uint8Array {')
    expect(signature.diagnostics).toEqual([refusal])
    if (props[0] === 'of') expect((await signatureFor(twiceShaped(props), 'web-esmodule')).diagnostics).toEqual([])
  })

  it.each([
    {
      name: 'two functions that use each other before they stand',
      expected: [1, 1],
      body: lines(
        'const out = new Uint8Array(2)',
        'out[0] = even(4) ? 1 : 0',
        'out[1] = odd(3) ? 1 : 0',
        'return out',
        'function even(n: i32): bool { return n == 0 ? true : odd(n - 1) }',
        'function odd(n: i32): bool { return n == 0 ? false : even(n - 1) }'
      )
    },
    {
      name: 'a class',
      expected: [7],
      body: lines('class Box { value: u8; constructor(value: u8) { this.value = value } }', 'function boxed(): Box { return new Box(7) }', 'const out = new Uint8Array(1)', 'out[0] = boxed().value', 'return out')
    },
    {
      name: 'an enum',
      expected: [1],
      body: lines('enum Side { Left, Right }', 'function right(): Side { return Side.Right }', 'const out = new Uint8Array(1)', 'out[0] = <u8>right()', 'return out')
    },
    {
      name: 'a type and an interface',
      expected: [4],
      body: lines(
        'interface Shape { area(): u8 }',
        'type Area = u8',
        'class Square implements Shape { area(): u8 { return 4 } }',
        'function areaOf(shape: Shape): Area { return shape.area() }',
        'const out = new Uint8Array(1)',
        'out[0] = areaOf(new Square())',
        'return out'
      )
    },
    {
      name: 'a generic function',
      expected: [5],
      body: lines('function same<T>(value: T): T { return value }', 'function five(): u8 { return same<u8>(5) }', 'const out = new Uint8Array(1)', 'out[0] = five()', 'return out')
    },
    {
      name: 'each kind of const',
      expected: [16, 4, 1, 254],
      body: lines(
        'const SIZE = 16',
        "const NAME = 'skin'",
        'const ON = true',
        'const LOW = -2',
        'function read(at: i32): u8 { return <u8>(at == 0 ? SIZE : at == 1 ? NAME.length : at == 2 ? i32(ON) : LOW) }',
        'const out = new Uint8Array(4)',
        'for (let i = 0; i < 4; i++) out[i] = read(i)',
        'return out'
      )
    }
  ])('WASM.SOURCE-1: declarations of the body belong to the module: $name', async ({ body, expected }) => {
    expect(await resultOf(body)).toEqual(new Uint8Array(expected))
  })

  it('WASM.SOURCE-1: a declaration does not see an attribute', async () => {
    const body = lines('const a0 = 1', 'function f(): i32 { return color.length }', 'return new Uint8Array(f())')

    const { diagnostics, executableCode } = await buildForWasm(body, COLOR)

    expect(diagnostics).toContainEqual(compilationFailed("Cannot find name 'color'.", 2, 28))
    expect(executableCode).toBeUndefined()
  })
})

describe('what the compiler refuses', () => {
  it.each([
    { name: 'any', line: 'const x: any = 1', message: "Cannot find name 'any'.", column: 10 },
    { name: 'a union type', line: 'const x: i32 | f64 = 1', message: 'Not implemented: union types', column: 16 },
    { name: 'a function that uses a variable around it', line: 'function f(): i32 { return passthrough.length }; f()', message: "Cannot find name 'passthrough'.", column: 28 },
    { name: 'a function inside another that uses a variable', line: 'let q = 1; const f = (): i32 => q', message: 'Not implemented: Closures', column: 33 },
    { name: 'for of', line: 'for (const x of [1, 2]) {}', message: 'Not implemented: Iterators', column: 1 },
    { name: 'load', line: 'const x = load<i32>(8)', message: UNSAFE, column: 11 },
    { name: 'memory', line: 'const x = memory.size()', message: UNSAFE, column: 11 },
    { name: 'unchecked', line: 'const x = unchecked(passthrough[0])', message: UNSAFE, column: 11 },
    { name: 'try and catch', line: 'try {} catch (error) {}', message: 'Not implemented: Exceptions', column: 1 }
  ])('WASM.SOURCE-2: what the compiler refuses is shown at its place: $name', async ({ line, message, column }) => {
    const { diagnostics, executableCode } = await buildForWasm(onThirdLine(line))

    expect(diagnostics).toContainEqual(compilationFailed(message, 3, column))
    expect(executableCode).toBeUndefined()
  })

  it.each([
    { name: 'a counted loop', body: onThirdLine('for (let i = 0; i < 4; i++) { const x: any = i }'), line: 3, column: 40 },
    { name: 'a moved declaration', body: lines('const a0 = 1', 'return new Uint8Array(f())', 'function f(): i32 {', '  const x: any = 1', '  return 0', '}'), line: 4, column: 12 }
  ])('WASM.SOURCE-2: the place is right in a counted loop and in a moved declaration: $name', async ({ body, line, column }) => {
    const { diagnostics } = await buildForWasm(body)

    expect(diagnostics).toContainEqual(compilationFailed("Cannot find name 'any'.", line, column))
  })

  it('WASM.SOURCE-2: a body without a return is refused without a line', async () => {
    const { diagnostics, executableCode } = await buildForWasm('let a = 1')

    expect(diagnostics).toEqual([fatal('compilation-failed', "A function whose declared type is not 'void' must return a value.")])
    expect(executableCode).toBeUndefined()
  })

  it.each([
    { name: 'i32.load', body: onThirdLine('const x = i32.load(8)'), line: 3, column: 11 },
    { name: 'i32.store', body: onThirdLine('i32.store(8, 1)'), line: 3, column: 1 },
    { name: 'memory.copy', body: onThirdLine('memory.copy(8, 0, 4)'), line: 3, column: 1 },
    { name: 'memory above a let memory', body: lines('function f(): i32 { return memory.size() }', 'let memory = 1', 'return new Uint8Array(f())'), line: 1, column: 28 },
    { name: 'changetype in a function below a let changetype', body: lines('let changetype = 1', 'return new Uint8Array(f())', 'function f(): i32 {', '  return i32(changetype<usize>("a"))', '}'), line: 4, column: 14 },
    { name: 'memory.data', body: onThirdLine('const x = memory.data(2000000000)'), line: 3, column: 11 }
  ])('WASM.SOURCE-2: nothing reaches memory by its address: $name', async ({ body, line, column }) => {
    const { diagnostics, executableCode } = await buildForWasm(body)

    expect(diagnostics).toContainEqual(compilationFailed(UNSAFE, line, column))
    expect(executableCode).toBeUndefined()
  })
})

const words = (...rows: string[]): string[] => rows.join(' ').split(' ')

const BUILT_IN = {
  allowed: words(
    'AtomicWaitResult AtomicWaitResult.NOT_EQUAL AtomicWaitResult.OK AtomicWaitResult.TIMED_OUT __data_end __heap_base __stack_pointer abort abs add',
    'alignof assert atomic auto bool bool.MAX_VALUE bool.MIN_VALUE bool.parse ceil clz copysign ctz div eq f32 f32.EPSILON f32.MAX_SAFE_INTEGER',
    'f32.MAX_VALUE f32.MIN_NORMAL_VALUE f32.MIN_SAFE_INTEGER f32.MIN_VALUE f32.NEGATIVE_INFINITY f32.NaN f32.POSITIVE_INFINITY f32.abs f32.add f32.ceil',
    'f32.copysign f32.div f32.eq f32.floor f32.max f32.min f32.mul f32.ne f32.nearest f32.parse f32.reinterpret_i32 f32.sqrt f32.sub f32.trunc f32x4',
    'f32x4.abs f32x4.add f32x4.ceil f32x4.convert_i32x4_s f32x4.convert_i32x4_u f32x4.demote_f64x2_zero f32x4.div f32x4.eq f32x4.extract_lane f32x4.floor',
    'f32x4.ge f32x4.gt f32x4.le f32x4.lt f32x4.max f32x4.min f32x4.mul f32x4.ne f32x4.nearest f32x4.neg f32x4.pmax f32x4.pmin f32x4.relaxed_madd',
    'f32x4.relaxed_max f32x4.relaxed_min f32x4.relaxed_nmadd f32x4.replace_lane f32x4.shuffle f32x4.splat f32x4.sqrt f32x4.sub f32x4.trunc f64 f64.EPSILON',
    'f64.MAX_SAFE_INTEGER f64.MAX_VALUE f64.MIN_NORMAL_VALUE f64.MIN_SAFE_INTEGER f64.MIN_VALUE f64.NEGATIVE_INFINITY f64.NaN f64.POSITIVE_INFINITY f64.abs',
    'f64.add f64.ceil f64.copysign f64.div f64.eq f64.floor f64.max f64.min f64.mul f64.ne f64.nearest f64.parse f64.reinterpret_i64 f64.sqrt f64.sub',
    'f64.trunc f64x2 f64x2.abs f64x2.add f64x2.ceil f64x2.convert_low_i32x4_s f64x2.convert_low_i32x4_u f64x2.div f64x2.eq f64x2.extract_lane f64x2.floor',
    'f64x2.ge f64x2.gt f64x2.le f64x2.lt f64x2.max f64x2.min f64x2.mul f64x2.ne f64x2.nearest f64x2.neg f64x2.pmax f64x2.pmin f64x2.promote_low_f32x4',
    'f64x2.relaxed_madd f64x2.relaxed_max f64x2.relaxed_min f64x2.relaxed_nmadd f64x2.replace_lane f64x2.shuffle f64x2.splat f64x2.sqrt f64x2.sub',
    'f64x2.trunc floor heap i16 i16.MAX_VALUE i16.MIN_VALUE i16.parse i16x8 i16x8.abs i16x8.add i16x8.add_sat_s i16x8.add_sat_u i16x8.all_true i16x8.avgr_u',
    'i16x8.bitmask i16x8.eq i16x8.extadd_pairwise_i8x16_s i16x8.extadd_pairwise_i8x16_u i16x8.extend_high_i8x16_s i16x8.extend_high_i8x16_u',
    'i16x8.extend_low_i8x16_s i16x8.extend_low_i8x16_u i16x8.extmul_high_i8x16_s i16x8.extmul_high_i8x16_u i16x8.extmul_low_i8x16_s',
    'i16x8.extmul_low_i8x16_u i16x8.extract_lane_s i16x8.extract_lane_u i16x8.ge_s i16x8.ge_u i16x8.gt_s i16x8.gt_u i16x8.le_s i16x8.le_u i16x8.lt_s',
    'i16x8.lt_u i16x8.max_s i16x8.max_u i16x8.min_s i16x8.min_u i16x8.mul i16x8.narrow_i32x4_s i16x8.narrow_i32x4_u i16x8.ne i16x8.neg i16x8.q15mulr_sat_s',
    'i16x8.relaxed_dot_i8x16_i7x16_s i16x8.relaxed_laneselect i16x8.relaxed_q15mulr_s i16x8.replace_lane i16x8.shl i16x8.shr_s i16x8.shr_u i16x8.shuffle',
    'i16x8.splat i16x8.sub i16x8.sub_sat_s i16x8.sub_sat_u i31 i31.get i31.new i32 i32.MAX_VALUE i32.MIN_VALUE i32.add i32.clz i32.ctz i32.div_s i32.div_u',
    'i32.eq i32.mul i32.ne i32.parse i32.popcnt i32.reinterpret_f32 i32.rem_s i32.rem_u i32.rotl i32.rotr i32.sub i32x4 i32x4.abs i32x4.add i32x4.all_true',
    'i32x4.bitmask i32x4.dot_i16x8_s i32x4.eq i32x4.extadd_pairwise_i16x8_s i32x4.extadd_pairwise_i16x8_u i32x4.extend_high_i16x8_s',
    'i32x4.extend_high_i16x8_u i32x4.extend_low_i16x8_s i32x4.extend_low_i16x8_u i32x4.extmul_high_i16x8_s i32x4.extmul_high_i16x8_u',
    'i32x4.extmul_low_i16x8_s i32x4.extmul_low_i16x8_u i32x4.extract_lane i32x4.ge_s i32x4.ge_u i32x4.gt_s i32x4.gt_u i32x4.le_s i32x4.le_u i32x4.lt_s',
    'i32x4.lt_u i32x4.max_s i32x4.max_u i32x4.min_s i32x4.min_u i32x4.mul i32x4.ne i32x4.neg i32x4.relaxed_dot_i8x16_i7x16_add_s i32x4.relaxed_laneselect',
    'i32x4.relaxed_trunc_f32x4_s i32x4.relaxed_trunc_f32x4_u i32x4.relaxed_trunc_f64x2_s_zero i32x4.relaxed_trunc_f64x2_u_zero i32x4.replace_lane i32x4.shl',
    'i32x4.shr_s i32x4.shr_u i32x4.shuffle i32x4.splat i32x4.sub i32x4.trunc_sat_f32x4_s i32x4.trunc_sat_f32x4_u i32x4.trunc_sat_f64x2_s_zero',
    'i32x4.trunc_sat_f64x2_u_zero i64 i64.MAX_VALUE i64.MIN_VALUE i64.add i64.clz i64.ctz i64.div_s i64.div_u i64.eq i64.mul i64.ne i64.parse i64.popcnt',
    'i64.reinterpret_f64 i64.rem_s i64.rem_u i64.rotl i64.rotr i64.sub i64x2 i64x2.abs i64x2.add i64x2.all_true i64x2.bitmask i64x2.eq',
    'i64x2.extend_high_i32x4_s i64x2.extend_high_i32x4_u i64x2.extend_low_i32x4_s i64x2.extend_low_i32x4_u i64x2.extmul_high_i32x4_s',
    'i64x2.extmul_high_i32x4_u i64x2.extmul_low_i32x4_s i64x2.extmul_low_i32x4_u i64x2.extract_lane i64x2.ge_s i64x2.gt_s i64x2.le_s i64x2.lt_s i64x2.mul',
    'i64x2.ne i64x2.neg i64x2.relaxed_laneselect i64x2.replace_lane i64x2.shl i64x2.shr_s i64x2.shr_u i64x2.shuffle i64x2.splat i64x2.sub i8 i8.MAX_VALUE',
    'i8.MIN_VALUE i8.parse i8x16 i8x16.abs i8x16.add i8x16.add_sat_s i8x16.add_sat_u i8x16.all_true i8x16.avgr_u i8x16.bitmask i8x16.eq',
    'i8x16.extract_lane_s i8x16.extract_lane_u i8x16.ge_s i8x16.ge_u i8x16.gt_s i8x16.gt_u i8x16.le_s i8x16.le_u i8x16.lt_s i8x16.lt_u i8x16.max_s',
    'i8x16.max_u i8x16.min_s i8x16.min_u i8x16.narrow_i16x8_s i8x16.narrow_i16x8_u i8x16.ne i8x16.neg i8x16.popcnt i8x16.relaxed_laneselect',
    'i8x16.relaxed_swizzle i8x16.replace_lane i8x16.shl i8x16.shr_s i8x16.shr_u i8x16.shuffle i8x16.splat i8x16.sub i8x16.sub_sat_s i8x16.sub_sat_u',
    'i8x16.swizzle idof inline instantiate isArray isArrayLike isBoolean isConstant isDefined isFloat isFunction isInteger isManaged isNullable isReference',
    'isSigned isString isVector isVoid isize isize.MAX_VALUE isize.MIN_VALUE isize.parse lengthof max memory min mul nameof ne nearest offsetof popcnt',
    'reinterpret rem rotl rotr seed select sizeof sqrt sub table trace trunc u16 u16.MAX_VALUE u16.MIN_VALUE u16.parse u32 u32.MAX_VALUE u32.MIN_VALUE',
    'u32.parse u64 u64.MAX_VALUE u64.MIN_VALUE u64.parse u8 u8.MAX_VALUE u8.MIN_VALUE u8.parse usize usize.MAX_VALUE usize.MIN_VALUE usize.parse v128',
    'v128.abs v128.add v128.add_sat v128.all_true v128.and v128.andnot v128.any_true v128.avgr v128.bitmask v128.bitselect v128.ceil v128.convert',
    'v128.convert_low v128.demote_zero v128.div v128.dot v128.eq v128.extadd_pairwise v128.extend_high v128.extend_low v128.extmul_high v128.extmul_low',
    'v128.extract_lane v128.floor v128.ge v128.gt v128.le v128.lt v128.max v128.min v128.mul v128.narrow v128.ne v128.nearest v128.neg v128.not v128.or',
    'v128.pmax v128.pmin v128.popcnt v128.promote_low v128.q15mulr_sat v128.relaxed_dot v128.relaxed_dot_add v128.relaxed_laneselect v128.relaxed_madd',
    'v128.relaxed_max v128.relaxed_min v128.relaxed_nmadd v128.relaxed_q15mulr v128.relaxed_swizzle v128.relaxed_trunc v128.relaxed_trunc_zero',
    'v128.replace_lane v128.shl v128.shr v128.shuffle v128.splat v128.sqrt v128.sub v128.sub_sat v128.swizzle v128.trunc v128.trunc_sat v128.trunc_sat_zero',
    'v128.xor'
  ),
  refused: words(
    'atomic.add atomic.and atomic.cmpxchg atomic.fence atomic.load atomic.notify atomic.or atomic.store atomic.sub atomic.wait atomic.xchg atomic.xor',
    'call_indirect changetype f32.load f32.store f64.load f64.store heap.alloc heap.free heap.realloc heap.reset i32.atomic i32.atomic.load',
    'i32.atomic.load16_u i32.atomic.load8_u i32.atomic.rmw i32.atomic.rmw.add i32.atomic.rmw.and i32.atomic.rmw.cmpxchg i32.atomic.rmw.or',
    'i32.atomic.rmw.sub i32.atomic.rmw.xchg i32.atomic.rmw.xor i32.atomic.rmw16 i32.atomic.rmw16.add_u i32.atomic.rmw16.and_u i32.atomic.rmw16.cmpxchg_u',
    'i32.atomic.rmw16.or_u i32.atomic.rmw16.sub_u i32.atomic.rmw16.xchg_u i32.atomic.rmw16.xor_u i32.atomic.rmw8 i32.atomic.rmw8.add_u',
    'i32.atomic.rmw8.and_u i32.atomic.rmw8.cmpxchg_u i32.atomic.rmw8.or_u i32.atomic.rmw8.sub_u i32.atomic.rmw8.xchg_u i32.atomic.rmw8.xor_u',
    'i32.atomic.store i32.atomic.store16 i32.atomic.store8 i32.load i32.load16_s i32.load16_u i32.load8_s i32.load8_u i32.store i32.store16 i32.store8',
    'i64.atomic i64.atomic.load i64.atomic.load16_u i64.atomic.load32_u i64.atomic.load8_u i64.atomic.rmw i64.atomic.rmw.add i64.atomic.rmw.and',
    'i64.atomic.rmw.cmpxchg i64.atomic.rmw.or i64.atomic.rmw.sub i64.atomic.rmw.xchg i64.atomic.rmw.xor i64.atomic.rmw16 i64.atomic.rmw16.add_u',
    'i64.atomic.rmw16.and_u i64.atomic.rmw16.cmpxchg_u i64.atomic.rmw16.or_u i64.atomic.rmw16.sub_u i64.atomic.rmw16.xchg_u i64.atomic.rmw16.xor_u',
    'i64.atomic.rmw32 i64.atomic.rmw32.add_u i64.atomic.rmw32.and_u i64.atomic.rmw32.cmpxchg_u i64.atomic.rmw32.or_u i64.atomic.rmw32.sub_u',
    'i64.atomic.rmw32.xchg_u i64.atomic.rmw32.xor_u i64.atomic.rmw8 i64.atomic.rmw8.add_u i64.atomic.rmw8.and_u i64.atomic.rmw8.cmpxchg_u',
    'i64.atomic.rmw8.or_u i64.atomic.rmw8.sub_u i64.atomic.rmw8.xchg_u i64.atomic.rmw8.xor_u i64.atomic.store i64.atomic.store16 i64.atomic.store32',
    'i64.atomic.store8 i64.load i64.load16_s i64.load16_u i64.load32_s i64.load32_u i64.load8_s i64.load8_u i64.store i64.store16 i64.store32 i64.store8',
    'inline.always load memory.atomic memory.atomic.wait32 memory.atomic.wait64 memory.compare memory.copy memory.data memory.drop memory.fill memory.grow',
    'memory.init memory.repeat memory.size store table.copy table.drop table.init unchecked unreachable v128.load v128.load16_lane v128.load16_splat',
    'v128.load16x4_s v128.load16x4_u v128.load32_lane v128.load32_splat v128.load32_zero v128.load32x2_s v128.load32x2_u v128.load64_lane v128.load64_splat',
    'v128.load64_zero v128.load8_lane v128.load8_splat v128.load8x8_s v128.load8x8_u v128.load_ext v128.load_lane v128.load_splat v128.load_zero v128.store',
    'v128.store16_lane v128.store32_lane v128.store64_lane v128.store8_lane v128.store_lane'
  )
}

const BUILT_IN_FILE = /^~lib\/(builtins|memory|table)\//

const builtInFunctions = async (): Promise<string[]> => {
  const specifier = 'assemblyscript/asc'
  const { default: asc } = await import(/* @vite-ignore */ specifier) as { default: { main: (args: string[], options: object) => Promise<{ error: Error | null }> } }
  const names: string[] = []
  const collect = {
    afterInitialize: (program: { elementsByName: Map<string, unknown> }) => {
      names.push(...[...program.elementsByName.keys()].filter(name => BUILT_IN_FILE.test(name)))
    }
  }
  const { error } = await asc.main(['module.ts'], {
    readFile: (name: string) => name === 'module.ts' ? 'export function nothing (): void {}' : null,
    writeFile: () => {},
    listFiles: () => [],
    transforms: [collect]
  })
  if (error !== null) throw error
  return names.map(name => name.replace(BUILT_IN_FILE, ''))
}

describe('the built-in functions', () => {
  it('WASM.SOURCE-2: each built-in function is known', async () => {
    const installed = await builtInFunctions()
    const known = new Set([...BUILT_IN.allowed, ...BUILT_IN.refused])

    expect(createRequire(import.meta.url)('assemblyscript/package.json')).toMatchObject({ version: '0.28.21' })
    expect(installed.length).toBeGreaterThan(0)
    expect(installed.filter(name => !known.has(name))).toEqual([])
  })
})

describe('what stays refused from the web', () => {
  it.each([
    { name: 'document', rule: 'SAST-02', line: 3, body: onThirdLine('const x = document') },
    { name: 'eval', rule: 'SAST-01', line: 3, body: onThirdLine("eval('1')") },
    { name: 'an import', rule: 'SAST-04', line: 3, body: onThirdLine("import x from 'y'") },
    { name: 'document in a function below', rule: 'SAST-02', line: 3, body: lines('return f()', 'function f(): Uint8Array {', '  return document', '}') },
    { name: 'eval in a function below', rule: 'SAST-01', line: 3, body: lines('return f()', 'function f(): Uint8Array {', "  return eval('1')", '}') },
    { name: 'a dynamic import in a function below', rule: 'SAST-06', line: 3, body: lines('return f()', 'function f(): Uint8Array {', "  return import('y')", '}') }
  ])('WASM.SOURCE-2, WASM.SOURCE-1: the security rules hold: $name', async ({ body, rule, line }) => {
    const { diagnostics } = await analyzed(body)

    expect(diagnostics).toContainEqual(expect.objectContaining({ type: 'security-rule', severity: 'fatal', rule, line }))
  })
})

describe('what the adapter refuses itself', () => {
  it.each([
    { name: '__spend()', used: '__spend', body: lines('__spend()', 'return passthrough') },
    { name: 'a function __spend with @inline', used: '__spend', body: lines('@inline function __spend(): void {}', 'return passthrough') },
    { name: '__x as a variable', used: '__x', body: lines('const __x = 1', 'return passthrough') },
    { name: 'a method __get', used: '__get', body: lines('class A { __get(): void {} }', 'return passthrough') }
  ])('WASM.SOURCE-3: a name a body cannot use: $name', async ({ used, body }) => {
    const refusal = expect.objectContaining({ ...fatal('refused-name', `A body cannot use the name "${used}".`), line: 1 })

    expect((await analyzed(body)).diagnostics).toContainEqual(refusal)
    const built = await buildForWasm(body)
    expect(built.diagnostics).toContainEqual(refusal)
    expect(built.executableCode).toBeUndefined()
  })

  it.each([
    { name: 'a loop', hidden: 'while (true) {}' },
    { name: 'a name of the module', hidden: '__spend();' },
    { name: 'the reserved memory', hidden: 'memory.data(8);' }
  ])('WASM.SOURCE-3, WASM.MODULE-5: code that only the compiler sees is refused: $name', async ({ hidden }) => {
    const body = lines('let a = 1', `if (false) /[/; ${hidden} if (false) /]/;`, 'return passthrough')

    const built = await buildForWasm(body)

    expect(built.executableCode).toBeUndefined()
    expect(built.diagnostics).toEqual([{
      ...fatal('compilation-failed', 'The compiler reads this code otherwise than TypeScript does. Write it another way.'), line: 2, column: 17
    }])
  })

  it.each([
    { name: 'an import', hidden: 'import { HASH } from "~lib/util/hash";' },
    { name: 'a decorator', hidden: '@inline' }
  ])('WASM.SOURCE-3: what only the compiler sees outside the function is refused: $name', async ({ hidden }) => {
    const body = lines(`if (false) /[/; } ${hidden} function f (): void { if (false) /]/;`, 'return passthrough')

    const built = await buildForWasm(body)

    expect(built.executableCode).toBeUndefined()
    expect(built.diagnostics).toEqual([
      compilationFailed('The compiler reads this code otherwise than TypeScript does. Write it another way.', 1, 19)
    ])
  })

  it.each([
    { name: 'inline', body: lines('let a = 1', '@inline function f (): void {}', 'return passthrough'), column: 1 },
    { name: 'inline', body: lines('let a = 1', 'class A { constructor() {} @inline get v (): i32 { return 1 } }', 'return passthrough'), column: 28 },
    { name: 'operator.other', body: lines('let a = 1', 'class A { constructor() {} @operator.other("+") add (o: A): A { return o } }', 'return passthrough'), column: 28 },
    { name: 'unsafe', body: lines('let a = 1', '@unsafe function f (): void {}', 'return passthrough'), column: 1 },
    { name: 'lazy', body: lines('let a = 1', '@lazy const b = 1', 'return passthrough'), column: 1 }
  ])('WASM.SOURCE-3: a decorator a body cannot use: $name, column $column', async ({ name, body, column }) => {
    const refusal = { ...fatal('refused-decorator', `A body cannot use the decorator "@${name}".`), line: 2, column }

    const built = await buildForWasm(body)

    expect((await analyzed(body)).diagnostics).toEqual([refusal])
    expect(built.diagnostics).toEqual([refusal])
    expect(built.executableCode).toBeUndefined()
  })

  it('WASM.SOURCE-3: an attribute can be named memory', async () => {
    const result = await resultOf(
      'return Uint8Array.wrap(String.UTF8.encode(memory))',
      shapeOf([['memory', 'string']]),
      encodeValues([{ type: 'string', value: 'kept' }])
    )

    expect(new TextDecoder().decode(result)).toBe('kept')
  })

  it.each([
    { name: 'Math.random()', imported: 'env.seed', line: 'const x = Math.random()' },
    { name: 'Date.now()', imported: 'env.Date.now', line: 'const x = Date.now()' },
    { name: 'console.log', imported: 'env.console.log', line: "console.log('a')" },
    { name: 'trace', imported: 'env.trace', line: "trace('a')" },
    { name: 'a declared external function', imported: 'component.outside', line: 'declare function outside(): void; outside()' }
  ])('WASM.MODULE-4, WASM.SOURCE-3: a body that would import is refused: $name', async ({ imported, line }) => {
    const { diagnostics, executableCode } = await buildForWasm(onThirdLine(line))

    expect(diagnostics).toContainEqual(fatal('wasm-import', `A component cannot import. "${imported}" would have to come from the program that runs it.`))
    expect(executableCode).toBeUndefined()
  })

  it('WASM.MODULE-4, CONTRACT.LANGUAGE-2: a build for wasm is bound to nothing', async () => {
    expect((await buildForWasm('return passthrough')).platformBound).toBe(false)
    expect((await buildForWasm('const x: any = 1')).platformBound).toBe(false)
  })

  it('WASM.MODULE-3: a build has its own ceilings', async () => {
    const body = lines('for (let i = 0; i < <i32>passthrough[0]; i++) {}', 'return passthrough')
    const low = await moduleOf(body, undefined, { fuel: 11 })
    const high = await moduleOf(body, undefined, { fuel: 21 })
    const stoppedAfter = async (code: Uint8Array, turns: number) =>
      (await instantiate(code)).call(encodeValues([], new Uint8Array([turns]))).stopped

    expect([await stoppedAfter(low, 10), await stoppedAfter(low, 11)]).toEqual([false, true])
    expect([await stoppedAfter(high, 20), await stoppedAfter(high, 21)]).toEqual([false, true])
  })

  it('WASM.SOURCE-2: the same body gives the same bytes', async () => {
    const body = lines(
      'const counts = new Map<string, i32>()',
      "counts.set('a', 1)",
      'const sorted = [3, 1, 2]',
      'sorted.sort()',
      "return Uint8Array.wrap(String.UTF8.encode(sorted.join(',') + counts.size.toString() + Math.sin(1).toString()))"
    )

    expect(await moduleOf(body)).toEqual(await moduleOf(body))
  })
})

const stoppedCompiler = (why: string) => fatal('compiler-stopped', `The compiler was stopped: ${why}.`)

const ENDLESS_TYPES = lines(
  'class B<T> { v: T | null = null }',
  'function f<T>(n: i32): i32 { return n > 0 ? f<B<T>>(n - 1) : 0 }',
  'return new Uint8Array(f<B<string>>(3))'
)

const forked = async (before: number, build: Promise<unknown>): Promise<void> => {
  const state = { settled: false }
  build.finally(() => { state.settled = true }).catch(() => {})
  while (!state.settled && processes.started.length === before) await new Promise(resolve => { setImmediate(resolve) })
}

describe('the process of the compiler', () => {
  it('WASM.SOURCE-3: a compiler that does not end is stopped', async () => {
    const [endless, other] = await Promise.all([buildForWasm(ENDLESS_TYPES), buildForWasm('return passthrough')])

    expect(endless.diagnostics).toEqual([stoppedCompiler('it could not finish this body')])
    expect(endless.executableCode).toBeUndefined()
    expect(other.diagnostics).toEqual([])
    expect(other.executableCode).toBeInstanceOf(Uint8Array)
  })

  it.each([
    { name: 'a default that calls its own function without its argument', body: lines('function f(a: i32 = f()): i32 { return a }', 'return new Uint8Array(f())') },
    { name: 'a heap that is too small', body: 'return passthrough', changed: (argument: string) => argument.replace(/^(--max-old-space-size=)\d+$/, '$18') }
  ])('WASM.SOURCE-3: a compiler that fails, or takes too long: $name', async ({ body, changed }) => {
    if (changed !== undefined) processes.changed = changed

    const { diagnostics, executableCode } = await buildForWasm(body)

    expect(diagnostics).toEqual([stoppedCompiler('it could not finish this body')])
    expect(executableCode).toBeUndefined()
  })

  it('WASM.SOURCE-3: a compiler that fails, or takes too long: a limit that is reached', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const before = processes.started.length
    const build = buildForWasm('return passthrough')

    await forked(before, build)
    await vi.advanceTimersByTimeAsync(20_000)

    expect((await build).diagnostics).toEqual([stoppedCompiler('it took over 20 seconds')])
  })

  it('WASM.SOURCE-3: nothing of the CMS reaches the compiler', async () => {
    vi.stubEnv('GENOA_TEST_SECRET', 'kept-from-the-compiler')
    const before = processes.started.length

    await moduleOf('return passthrough')

    const started = processes.started.slice(before) as Array<{ child: ChildProcess, options: ForkOptions }>
    expect(started).toHaveLength(1)
    expect(started[0].options.env).toEqual({})
    await expect.poll(() => started[0].child.exitCode !== null || started[0].child.signalCode !== null).toBe(true)
  })
})
