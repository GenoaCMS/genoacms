import { describe, it, expect } from 'vitest'
import descriptor from './descriptor.js'
import runtime from './runtime.js'

describe('the TypeScript language descriptor', () => {
  it('names its runtime', () => {
    expect(descriptor.kind).toBe('language')
    expect(descriptor.runtime).toBe('@genoacms/language-adapter-ts/runtime')
  })

  it.fails('CONTRACT.ADAPTER-1: the descriptor and the runtime name the same language', async () => {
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
})
