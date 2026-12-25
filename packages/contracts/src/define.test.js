import { describe, it, expect } from 'vitest'
import {
  defineStorageAdapter,
  defineDatabaseAdapter,
  defineAuthenticationAdapter,
  defineSecretsAdapter,
  defineLoggingAdapter,
  defineLanguageAdapter,
  defineDeploymentTarget,
  defineRuntime,
  defineDeployProcedure
} from './index.js'

const stamps = [
  [defineStorageAdapter, 'storage'],
  [defineDatabaseAdapter, 'database'],
  [defineAuthenticationAdapter, 'authentication'],
  [defineSecretsAdapter, 'secrets'],
  [defineLoggingAdapter, 'logging'],
  [defineLanguageAdapter, 'language'],
  [defineDeploymentTarget, 'deployment']
]

describe('define* stamps the service kind', () => {
  it.each(stamps)('CONTRACT.ADAPTER-5: %o stamps %s and keeps every property', (define, kind) => {
    const validate = () => []
    const descriptor = define({ runtime: 'x/runtime', secretOptions: { credentials: 'json' }, validate })
    expect(descriptor).toEqual({ kind, runtime: 'x/runtime', secretOptions: { credentials: 'json' }, validate })
  })

  it.each(stamps)('CONTRACT.ADAPTER-5: %o freezes the descriptor', (define) => {
    expect(Object.isFrozen(define({ runtime: 'x' }))).toBe(true)
  })

  it.each(stamps)('CONTRACT.ADAPTER-5: %o overwrites a kind given in the input', (define, kind) => {
    expect(define({ runtime: 'x', kind: 'something-else' }).kind).toBe(kind)
  })

  it.each(stamps)('CONTRACT.ADAPTER-5: %o leaves the descriptor it is given unchanged', (define) => {
    const given = { runtime: 'x', kind: 'something-else' }
    define(given)
    expect(given).toStrictEqual({ runtime: 'x', kind: 'something-else' })
    expect(Object.isFrozen(given)).toBe(false)
  })
})

describe('identity helpers', () => {
  it('CONTRACT.ADAPTER-5: defineRuntime returns its argument', () => {
    const runtime = { create: () => ({}) }
    expect(defineRuntime(runtime)).toBe(runtime)
  })

  it('CONTRACT.ADAPTER-5: defineDeployProcedure returns its argument', () => {
    const procedure = async () => {}
    expect(defineDeployProcedure(procedure)).toBe(procedure)
  })
})
