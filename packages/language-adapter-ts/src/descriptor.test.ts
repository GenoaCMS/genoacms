import { describe, it, expect, vi } from 'vitest'
import descriptor from './descriptor.js'
import runtime from './runtime.js'

const loaded = vi.hoisted((): string[] => [])

vi.mock('assemblyscript/asc', () => {
  loaded.push('assemblyscript')
  return { default: {} }
})
vi.mock('binaryen', () => {
  loaded.push('binaryen')
  return { default: {} }
})

describe('the TypeScript language descriptor', () => {
  it('names its runtime', () => {
    expect(descriptor.kind).toBe('language')
    expect(descriptor.runtime).toBe('@genoacms/language-adapter-ts/runtime')
  })

  it('CONTRACT.ADAPTER-1: the descriptor and the runtime name the same language', async () => {
    const instance = await runtime.create({}, { name: 'typescript', resources: [] })

    expect(instance.language).toBe('typescript')
    expect((descriptor as { language?: string }).language).toBe('typescript')
  })

  it('accepts no options or a target, and refuses anything else', () => {
    const validate = descriptor.validate as (options: unknown) => string[]
    expect(validate({})).toEqual([])
    expect(validate({ target: 'es2022' })).toEqual([])
    expect(validate({ target: '' })).toHaveLength(1)
    expect(validate({ lowering: 'es5' })).toEqual(["unknown option 'lowering'"])
  })

  it.fails('WASM.SOURCE-1: the TypeScript adapter builds for the web first, and for wasm', () => {
    expect((descriptor as { platforms?: readonly string[] }).platforms).toEqual(['web-esmodule', 'wasm'])
    expect(loaded).toEqual([])
  })
})
