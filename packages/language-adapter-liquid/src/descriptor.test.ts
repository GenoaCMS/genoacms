import { describe, it, expect } from 'vitest'
import descriptor from './descriptor.js'
import runtime from './runtime.js'

describe('the Liquid language descriptor', () => {
  it('LIQUID.ADAPTER-1: the adapter is configured without options', () => {
    const validate = descriptor.validate as (options: unknown) => string[]

    expect(validate({})).toStrictEqual([])
    expect(validate({ target: 'es5' })).toStrictEqual(["unknown option 'target'"])
  })

  it('LIQUID.ADAPTER-1: it is the adapter of liquid for web-esmodule', async () => {
    const adapter = await runtime.create({}, { name: 'liquid', resources: [] })

    expect((descriptor as { language?: string }).language).toBe('liquid')
    expect(adapter.language).toBe('liquid')
    expect((descriptor as { platforms?: readonly string[] }).platforms).toStrictEqual(['web-esmodule'])
  })
})
