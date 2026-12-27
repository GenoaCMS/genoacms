import { describe, it, expectTypeOf } from 'vitest'
import {
  defineDeploymentTarget,
  defineLanguageAdapter,
  defineSecretsAdapter,
  defineStorageAdapter,
  type AdapterContext,
  type AdapterDescriptor,
  type AdapterRuntime,
  type AuthenticationAdapters,
  type BootstrapSecret,
  type DatabaseAdapters,
  type DeployContext,
  type DeploymentDescriptor,
  type DeploymentTargets,
  type DeployProcedure,
  type EnvRef,
  type InlineRef,
  type LanguageAdapters,
  type LanguageDescriptor,
  type LoggingAdapters,
  type OptionsOf,
  type Resolved,
  type ResolvedValue,
  type Secret,
  type SecretEncoding,
  type SecretRef,
  type SecretsAdapters,
  type StorageAdapters,
  type SvelteKitAdapterFactory
} from '@genoacms/contracts'

declare module '@genoacms/contracts' {
  interface StorageAdapters { 'x/storage': { a: number } }
  interface DatabaseAdapters { 'x/database': { a: number } }
  interface AuthenticationAdapters { 'x/authentication': { a: number } }
  interface SecretsAdapters { 'x/secrets': { a: number } }
  interface LoggingAdapters { 'x/logging': { a: number } }
  interface LanguageAdapters { 'x/language': { a: number } }
  interface DeploymentTargets { 'x/deployment': { a: number } }
}

interface Options { credentials?: Secret<{ private_key: string }>, projectId: string }

describe('descriptors and runtimes', () => {
  it('CONTRACT.ADAPTER-1: a service adapter\'s descriptor, context and runtime', () => {
    expectTypeOf<AdapterDescriptor<'storage', Options>>().toEqualTypeOf<{
      readonly kind: 'storage'
      readonly runtime: string
      readonly secretOptions?: { readonly credentials?: SecretEncoding, readonly projectId?: SecretEncoding }
      readonly developmentOnly?: boolean
      readonly validate?: (options: unknown) => string[]
    }>()
    expectTypeOf<AdapterContext>().toEqualTypeOf<{
      readonly name: string
      readonly resources: readonly string[]
      readonly projectRoot?: string
    }>()
    expectTypeOf<AdapterRuntime<Options, number>>().toEqualTypeOf<{
      readonly create: (options: Resolved<Options>, ctx: AdapterContext) => number | Promise<number>
    }>()
  })

  it('CONTRACT.ADAPTER-1: a secretOptions key that is not an option name is a type error', () => {
    defineStorageAdapter<Options>({ runtime: 'x', secretOptions: { credentials: 'json' } })
    // @ts-expect-error
    defineStorageAdapter<Options>({ runtime: 'x', secretOptions: { credential: 'json' } })
  })

  it('CONTRACT.ADAPTER-1: a language descriptor declares its language', () => {
    const declared = defineLanguageAdapter<Options>({ language: 'x', platforms: ['web-esmodule'], runtime: 'x' })
    expectTypeOf(declared).toEqualTypeOf<LanguageDescriptor<Options>>()
    // @ts-expect-error
    defineLanguageAdapter<Options>({ platforms: ['web-esmodule'], runtime: 'x' })
  })

  it('CONTRACT.ADAPTER-1: a language descriptor without platforms is a type error', () => {
    type Refused<Declaration> = Declaration extends Parameters<typeof defineLanguageAdapter<Options>>[0] ? false : true

    expectTypeOf<Refused<{ language: 'x', runtime: 'x' }>>().toEqualTypeOf<true>()
  })

  it('CONTRACT.ADAPTER-2: a deployment target\'s descriptor, context and procedure', () => {
    expectTypeOf<SvelteKitAdapterFactory>().toEqualTypeOf<(options?: Record<string, unknown>) => { name: string, adapt: (builder: never) => unknown }>()
    expectTypeOf<DeploymentDescriptor<Options>>().toEqualTypeOf<{
      readonly kind: 'deployment'
      readonly svelteKitAdapter: () => Promise<{ default: SvelteKitAdapterFactory }>
      readonly svelteKitOptions?: (options: Options, ctx: { outDir: string }) => Record<string, unknown>
      readonly origin?: (options: Options) => string | undefined
      readonly procedure: () => Promise<{ default: DeployProcedure<Options> }>
      readonly secretOptions?: { readonly credentials?: SecretEncoding, readonly projectId?: SecretEncoding }
      readonly validate?: (options: unknown) => string[]
    }>()
    expectTypeOf<DeployContext>().toEqualTypeOf<{
      readonly projectRoot: string
      readonly buildDir: string
      readonly workDir: string
      readonly target: string
    }>()
    expectTypeOf<DeployProcedure<Options>>().toEqualTypeOf<(options: Resolved<Options>, ctx: DeployContext) => Promise<void>>()
  })

  it('CONTRACT.ADAPTER-2: a real SvelteKit adapter, whose adapt takes a Builder, satisfies the factory type', () => {
    const factory: SvelteKitAdapterFactory = () => ({ name: 'x', adapt: (builder: { log: () => void }) => { builder.log() } })
    expectTypeOf(factory).toEqualTypeOf<SvelteKitAdapterFactory>()
    const svelteKitAdapter = async () => ({ default: factory })
    const procedure = async () => ({ default: async () => {} })
    defineDeploymentTarget<Options>({ svelteKitAdapter, procedure, secretOptions: { credentials: 'json' } })
    // @ts-expect-error
    defineDeploymentTarget<Options>({ svelteKitAdapter, procedure, secretOptions: { credential: 'json' } })
  })
})

describe('references and registries', () => {
  it('CONTRACT.ADAPTER-3: the references and what a credential option accepts', () => {
    expectTypeOf<SecretRef>().toEqualTypeOf<{ readonly $secret: string }>()
    expectTypeOf<EnvRef>().toEqualTypeOf<{ readonly $env: string }>()
    expectTypeOf<InlineRef<number>>().toEqualTypeOf<{ readonly $inline: number }>()
    expectTypeOf<Secret>().toEqualTypeOf<SecretRef | EnvRef | InlineRef<string>>()
    expectTypeOf<Secret<number>>().toEqualTypeOf<SecretRef | EnvRef | InlineRef<number>>()
    expectTypeOf<BootstrapSecret>().toEqualTypeOf<EnvRef | InlineRef<string>>()
    expectTypeOf<BootstrapSecret<number>>().toEqualTypeOf<EnvRef | InlineRef<number>>()
    expectTypeOf<SecretEncoding>().toEqualTypeOf<'string' | 'json'>()
  })

  it('CONTRACT.ADAPTER-3: resolved options hold values, at any depth, and optional ones stay optional', () => {
    expectTypeOf<ResolvedValue<Secret<{ key: string }>>>().toEqualTypeOf<{ key: string }>()
    expectTypeOf<ResolvedValue<BootstrapSecret>>().toEqualTypeOf<string>()
    expectTypeOf<ResolvedValue<Array<Secret<number>>>>().toEqualTypeOf<number[]>()
    expectTypeOf<ResolvedValue<ReadonlyArray<Secret<number>>>>().toEqualTypeOf<number[]>()
    expectTypeOf<ResolvedValue<boolean>>().toEqualTypeOf<boolean>()
    expectTypeOf<Resolved<Options>>().toEqualTypeOf<{ credentials?: { private_key: string }, projectId: string }>()
    expectTypeOf<Resolved<{ nested: { token: Secret, list: Secret[] } }>>().toEqualTypeOf<{ nested: { token: string, list: string[] } }>()
    const resolved = {} as Resolved<Options>
    // @ts-expect-error an optional credential stays optional
    const required: string = resolved.credentials?.private_key
    expectTypeOf(required).toEqualTypeOf<string>()
  })

  it('CONTRACT.ADAPTER-4: every registry types a registered specifier and leaves any other unchecked', () => {
    expectTypeOf<OptionsOf<StorageAdapters, 'x/storage'>>().toEqualTypeOf<{ a: number }>()
    expectTypeOf<OptionsOf<DatabaseAdapters, 'x/database'>>().toEqualTypeOf<{ a: number }>()
    expectTypeOf<OptionsOf<AuthenticationAdapters, 'x/authentication'>>().toEqualTypeOf<{ a: number }>()
    expectTypeOf<OptionsOf<SecretsAdapters, 'x/secrets'>>().toEqualTypeOf<{ a: number }>()
    expectTypeOf<OptionsOf<LoggingAdapters, 'x/logging'>>().toEqualTypeOf<{ a: number }>()
    expectTypeOf<OptionsOf<LanguageAdapters, 'x/language'>>().toEqualTypeOf<{ a: number }>()
    expectTypeOf<OptionsOf<DeploymentTargets, 'x/deployment'>>().toEqualTypeOf<{ a: number }>()
    expectTypeOf<OptionsOf<StorageAdapters, 'x/unregistered'>>().toEqualTypeOf<Record<string, unknown>>()
    // @ts-expect-error a registered specifier is checked
    const wronglyTyped: OptionsOf<StorageAdapters, 'x/storage'> = { a: 'one' }
    expectTypeOf(wronglyTyped).toEqualTypeOf<{ a: number }>()
  })
})

describe('the bootstrap rule', () => {
  it('CONTRACT.ADAPTER-6: a secrets adapter takes env() and inline() credentials', () => {
    defineSecretsAdapter<{ credentials?: BootstrapSecret<object>, list: BootstrapSecret[], n: number }>({ runtime: 'x' })
  })

  it('CONTRACT.ADAPTER-6: a secrets adapter whose options accept secret() at any depth does not compile', () => {
    // @ts-expect-error
    defineSecretsAdapter<{ token: Secret }>({ runtime: 'x' })
    // @ts-expect-error
    defineSecretsAdapter<{ token?: Secret }>({ runtime: 'x' })
    // @ts-expect-error
    defineSecretsAdapter<{ token: SecretRef | number }>({ runtime: 'x' })
    // @ts-expect-error
    defineSecretsAdapter<{ auth: { token: Secret } }>({ runtime: 'x' })
    // @ts-expect-error
    defineSecretsAdapter<{ auth?: { nested?: { token?: Secret<object> } } }>({ runtime: 'x' })
    // @ts-expect-error
    defineSecretsAdapter<{ tokens: Secret[] }>({ runtime: 'x' })
    // @ts-expect-error
    defineSecretsAdapter<{ entries: Array<{ token: Secret }> }>({ runtime: 'x' })
  })
})
