import { describe, it, expect, vi, afterEach } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHost, type RuntimeLoader } from './index.js'
import { createSecretCache } from './secretCache.js'
import type { RuntimeManifest, AdapterRecord } from '../manifest.js'

const record = (kind: AdapterRecord['kind'], runtime: string, secretOptions: AdapterRecord['secretOptions'] = {}): AdapterRecord =>
  ({ kind, runtime, secretOptions, developmentOnly: false, package: runtime.split('/')[0], version: '1.0.0' })

function manifest (): RuntimeManifest {
  return {
    version: 1,
    mode: 'production',
    adapters: {
      'mem/storage': record('storage', 'mem/storage/runtime', { credentials: 'json' }),
      'mem/database': record('database', 'mem/database/runtime'),
      'mem/auth': record('authentication', 'mem/auth/runtime', { token: 'string' }),
      'mem/secrets': record('secrets', 'mem/secrets/runtime', { credentials: 'json' }),
      'mem/language': record('language', 'mem/language/runtime'),
      'mem/logging': record('logging', 'mem/logging/runtime', { credentials: 'json' })
    },
    config: {
      authentication: {
        cookieName: '__session',
        providers: {
          first: { adapter: 'mem/auth', options: { token: { $inline: 'one' } } },
          second: { adapter: 'mem/auth', options: { token: { $inline: 'two' } } }
        }
      },
      database: {
        providers: { db: { adapter: 'mem/database', options: {} } },
        databases: {
          content: { provider: 'db', collections: [{ name: 'articles' } as any] },
          archive: { provider: 'db', collections: [{ name: 'articles' } as any, { name: 'old' } as any] }
        }
      },
      storage: {
        providers: {
          a: { adapter: 'mem/storage', options: { region: 'eu', credentials: { $secret: 'SHARED_SA' } } },
          b: { adapter: 'mem/storage', options: { region: 'us', credentials: { $secret: 'SHARED_SA' } } }
        },
        buckets: { content: { provider: 'a' }, public: { provider: 'a' }, archive: { provider: 'b' } },
        defaultBucket: 'content'
      },
      secrets: { providers: { store: { adapter: 'mem/secrets', options: {} } } },
      languages: { providers: [{ adapter: 'mem/language', options: {} }] },
      authorization: { roles: { Administrator: [{ permission: '*', resource: '*' }] } },
      security: { maxFuel: 5 }
    }
  }
}

/** Records every create call; each instance echoes what it was built from. */
function runtimes (secretValues: Record<string, string | undefined> = { SHARED_SA: '{"k":"v"}' }) {
  const creates: Array<{ specifier: string, options: unknown, ctx: unknown }> = []
  const getSecret = vi.fn(async (key: string) => secretValues[key])
  const echo = (specifier: string) => ({
    create: (options: unknown, ctx: any) => {
      creates.push({ specifier, options, ctx })
      return { options, ctx, language: 'typescript' }
    }
  })
  const modules: Record<string, { create: (options: any, ctx: any) => unknown }> = {
    'mem/storage/runtime': echo('mem/storage/runtime'),
    'mem/database/runtime': echo('mem/database/runtime'),
    'mem/auth/runtime': echo('mem/auth/runtime'),
    'mem/language/runtime': echo('mem/language/runtime'),
    'mem/logging/runtime': echo('mem/logging/runtime'),
    'mem/secrets/runtime': { create: () => ({ getSecret, setSecret: vi.fn(), deleteSecret: vi.fn(), setSecretIfAbsent: vi.fn() }) }
  }
  const load = vi.fn(async (specifier: string) => ({ default: modules[specifier] })) as unknown as RuntimeLoader & ReturnType<typeof vi.fn>
  return { creates, getSecret, load, modules }
}

afterEach(() => { vi.useRealTimers() })

const after = async <T>(ms: number, value: T): Promise<T> => await new Promise(resolve => setTimeout(() => { resolve(value) }, ms))
const never = async (): Promise<never> => await new Promise<never>(() => {})

function hostWithStoreBuiltBy (create: () => unknown) {
  const { load, modules } = runtimes()
  modules['mem/secrets/runtime'].create = create
  return createHost({ manifest: manifest(), load, secretTimeoutMs: 1000 })
}

describe('host construction', () => {
  it('HOST.SERVICE-1: performs no I/O when created', () => {
    const { load, creates } = runtimes()
    createHost({ manifest: manifest(), load })
    expect(load).not.toHaveBeenCalled()
    expect(creates).toEqual([])
  })

  it('HOST.SERVICE-2, HOST.SERVICE-3: builds two instances of one adapter, each with its own options and resources, and caches by name', async () => {
    const { load, creates } = runtimes()
    const host = createHost({ manifest: manifest(), load })
    const a = await host.storage('a') as any
    const b = await host.storage('b') as any
    await host.storage('a')
    expect(creates.filter(c => c.specifier === 'mem/storage/runtime')).toHaveLength(2)
    expect(a).not.toBe(b)
    expect(a.options).toEqual({ region: 'eu', credentials: { k: 'v' } })
    expect(a.ctx).toMatchObject({ name: 'a', resources: ['content', 'public'] })
    expect(b.ctx).toMatchObject({ name: 'b', resources: ['archive'] })
  })

  it('HOST.SERVICE-2: shares one construction between concurrent first calls', async () => {
    const { load, creates } = runtimes()
    const host = createHost({ manifest: manifest(), load })
    await Promise.all([host.storage('a'), host.storage('a'), host.storage('a')])
    expect(creates.filter(c => c.specifier === 'mem/storage/runtime')).toHaveLength(1)
  })

  it('HOST.SERVICE-2: retries a construction that failed', async () => {
    const { load, modules } = runtimes()
    const create = modules['mem/database/runtime'].create
    let attempts = 0
    modules['mem/database/runtime'].create = (options, ctx) => {
      attempts++
      if (attempts === 1) throw new Error('transient')
      return create(options, ctx)
    }
    const host = createHost({ manifest: manifest(), load })
    await expect(host.database('db')).rejects.toThrow('transient')
    await expect(host.database('db')).resolves.toBeDefined()
    expect(attempts).toBe(2)
  })

  it('HOST.SERVICE-6: webhooks is the manifest\'s stanza, or {} when absent', () => {
    const { load } = runtimes()
    const declaring = manifest()
    const config = declaring.config as unknown as Record<string, unknown>
    config.webhooks = { attempts: 2 }
    const webhooksOf = (target: unknown): unknown => (target as { webhooks?: unknown }).webhooks
    const declared = createHost({ manifest: declaring, load })
    const absent = createHost({ manifest: manifest(), load })

    expect(webhooksOf(declared)).toEqual({ attempts: 2 })
    expect(webhooksOf(absent)).toEqual({})
    config.webhooks = { attempts: 4 }
    expect(webhooksOf(declared)).toEqual({ attempts: 4 })
  })

  it('HOST.SERVICE-6: passkeys is the manifest\'s stanza, or undefined when absent', () => {
    const { load } = runtimes()
    const declaring = manifest()
    const authentication = declaring.config.authentication as unknown as Record<string, unknown>
    authentication.passkeys = { origin: 'https://cms.example.com' }
    const passkeysOf = (target: unknown): unknown => (target as { passkeys?: unknown }).passkeys
    const declared = createHost({ manifest: declaring, load })
    const absent = createHost({ manifest: manifest(), load })

    expect(passkeysOf(declared)).toEqual({ origin: 'https://cms.example.com' })
    expect(passkeysOf(absent)).toBeUndefined()
    authentication.passkeys = { origin: 'https://admin.example.com', label: 'Security key' }
    expect(passkeysOf(declared)).toEqual({ origin: 'https://admin.example.com', label: 'Security key' })
  })

  it('HOST.SERVICE-7: close() forgets constructed providers', async () => {
    const { load, creates } = runtimes()
    const host = createHost({ manifest: manifest(), load })
    await host.storage('a')
    await host.close()
    await host.storage('a')
    expect(creates.filter(c => c.specifier === 'mem/storage/runtime')).toHaveLength(2)
  })
})

describe('reference resolution', () => {
  it('SECRETS.REFERENCE-2, SECRETS.REFERENCE-3: passes inline values through, reads env() and secret(), and decodes declared JSON only', async () => {
    const { load, getSecret } = runtimes({ SHARED_SA: '{"k":"v"}', PLAIN: '{"not":"decoded"}' })
    const host = createHost({ manifest: manifest(), load, environment: { JSON_VAR: '{"from":"env"}', TEXT_VAR: '{"raw"' } })
    expect(await host.resolve({ credentials: { $inline: '{"stays":"a string"}' } }, { credentials: 'json' }, 'x')).toEqual({ credentials: '{"stays":"a string"}' })
    expect(await host.resolve({ credentials: { $env: 'JSON_VAR' } }, { credentials: 'json' }, 'x')).toEqual({ credentials: { from: 'env' } })
    expect(await host.resolve({ token: { $env: 'TEXT_VAR' } }, { token: 'string' }, 'x')).toEqual({ token: '{"raw"' })
    expect(await host.resolve({ token: { $secret: 'PLAIN' }, other: 1 }, { token: 'string' }, 'x')).toEqual({ token: '{"not":"decoded"}', other: 1 })
    expect(getSecret).toHaveBeenCalledWith('PLAIN')
  })

  it('SECRETS.REFERENCE-2, SECRETS.REFERENCE-3, SECRETS.REFERENCE-6: reports missing values and invalid JSON without echoing the value', async () => {
    const sentinel = 'SENTINEL-do-not-print'
    const { load } = runtimes({ BAD_JSON: `{${sentinel}` })
    const host = createHost({ manifest: manifest(), load, environment: {} })
    await expect(host.resolve({ c: { $env: 'UNSET' } }, { c: 'string' }, 'p')).rejects.toMatchObject({ code: 'secrets/env-missing' })
    await expect(host.resolve({ c: { $secret: 'ABSENT' } }, { c: 'string' }, 'p')).rejects.toMatchObject({ code: 'secrets/missing' })
    const error = await host.resolve({ c: { $secret: 'BAD_JSON' } }, { c: 'json' }, 'p').catch(e => e)
    expect(error.code).toBe('secrets/invalid-json')
    expect(error.message).not.toContain(sentinel)
  })

  it('SECRETS.REFERENCE-4, SECRETS.REFERENCE-5: times out a slow secret store, and does not cache that failure', async () => {
    const { load, getSecret } = runtimes()
    getSecret.mockImplementationOnce(async () => await new Promise(() => {}))
    const host = createHost({ manifest: manifest(), load, secretTimeoutMs: 20 })
    await expect(host.storage('a')).rejects.toMatchObject({ code: 'provider/secret-unavailable' })
    await expect(host.storage('a')).resolves.toBeDefined()
  })

  it('SECRETS.REFERENCE-5: a missing secret is not cached and a later resolution sees a secret added afterwards', async () => {
    const held: Record<string, string> = {}
    const { load, getSecret } = runtimes(held)
    const host = createHost({ manifest: manifest(), load })
    const missing = await Promise.allSettled([host.storage('a'), host.storage('b')])
    expect(missing).toMatchObject([{ reason: { code: 'secrets/missing' } }, { reason: { code: 'secrets/missing' } }])
    expect(getSecret).toHaveBeenCalledTimes(1)
    held.SHARED_SA = '{"k":"v"}'
    await expect(host.storage('a')).resolves.toBeDefined()
    await expect(host.storage('b')).resolves.toBeDefined()
    expect(getSecret).toHaveBeenCalledTimes(2)
  })

  it('SECRETS.REFERENCE-4: slow store construction does not consume secretTimeoutMs while a hung store fails with provider/secrets-unavailable', async () => {
    vi.useFakeTimers()
    const slow = hostWithStoreBuiltBy(async () => await after(800, { getSecret: async () => await after(800, '{"k":"v"}') }))
    const built = expect(slow.storage('a')).resolves.toBeDefined()
    await vi.advanceTimersByTimeAsync(1600)
    await built

    const hung = hostWithStoreBuiltBy(never)
    const refused = expect(hung.storage('a')).rejects.toMatchObject({
      code: 'provider/secrets-unavailable',
      message: 'provider/secrets-unavailable: secrets store did not initialize within 1000 ms'
    })
    await vi.advanceTimersByTimeAsync(1000)
    await refused

    const silent = hostWithStoreBuiltBy(async () => await after(800, { getSecret: never }))
    const unanswered = expect(silent.storage('a')).rejects.toMatchObject({
      message: 'provider/secret-unavailable: storage.providers.a.options.credentials → SHARED_SA: no answer within 1000 ms'
    })
    await vi.advanceTimersByTimeAsync(1800)
    await unanswered
  })

  it('SECRETS.REFERENCE-5: fetches a secret shared by two providers once', async () => {
    const { load, getSecret } = runtimes()
    const host = createHost({ manifest: manifest(), load })
    await Promise.all([host.storage('a'), host.storage('b')])
    expect(getSecret).toHaveBeenCalledTimes(1)
  })

  it('SECRETS.REFERENCE-7: refuses secret() in the secrets provider without asking any store', async () => {
    const { load, getSecret } = runtimes()
    const m = manifest()
    ;(m.config.secrets.providers.store.options as any).credentials = { $secret: 'STORE_SA' }
    const host = createHost({ manifest: m, load })
    await expect(host.secrets()).rejects.toMatchObject({ code: 'config/bootstrap-secret' })
    expect(getSecret).not.toHaveBeenCalled()
  })
})

function prefixed (prefix: string | undefined): RuntimeManifest {
  const m = manifest()
  m.adapters['mem/storage'] = record('storage', 'mem/storage/runtime', { credentials: 'string' })
  m.config.storage.providers.a.options = { region: 'eu', credentials: { $secret: 'DB' } }
  if (prefix !== undefined) Object.assign(m.config.secrets, { prefix })
  return m
}

describe('the secrets prefix', () => {
  it('SECRETS.REFERENCE-9: with a prefix, host.secrets() asks the store for the prefixed key', async () => {
    const { load } = runtimes({ SHOP__X: 'a', X: 'b' })
    const host = createHost({ manifest: prefixed('SHOP'), load })
    expect(await (await host.secrets()).getSecret('X')).toBe('a')
  })

  it('SECRETS.REFERENCE-9, SECRETS.REFERENCE-2: a secret() option resolves the prefixed key', async () => {
    const { load } = runtimes({ SHOP__DB: 'p', DB: 'q' })
    const host = createHost({ manifest: prefixed('SHOP'), load })
    const a = await host.storage('a') as unknown as { options: { credentials: unknown } }
    expect(a.options.credentials).toBe('p')
  })

  it('SECRETS.REFERENCE-9, SECRETS.REFERENCE-2: a missing secret names its stored name', async () => {
    const { load } = runtimes({})
    const host = createHost({ manifest: prefixed('SHOP'), load })
    await expect(host.storage('a')).rejects.toMatchObject({
      code: 'secrets/missing',
      message: "secrets/missing: storage.providers.a.options.credentials points at 'DB', which the configured secret store does not hold. Set it before starting GenoaCMS. It is stored as 'SHOP__DB'."
    })
  })

  it('SECRETS.REFERENCE-9: env() is never prefixed', async () => {
    const { load } = runtimes({})
    const host = createHost({ manifest: prefixed('SHOP'), load, environment: { VAR: 'v' } })
    expect(await host.resolve({ token: { $env: 'VAR' } }, { token: 'string' }, 'x')).toEqual({ token: 'v' })
  })

  it('SECRETS.REFERENCE-9: without a prefix, keys reach the store as given', async () => {
    const { load, getSecret } = runtimes({})
    const host = createHost({ manifest: prefixed(undefined), load })
    await (await host.secrets()).getSecret('X')
    expect(getSecret).toHaveBeenCalledWith('X')
    const error = await host.storage('a').catch(e => e)
    expect(error.code).toBe('secrets/missing')
    expect(error.message).toBe("secrets/missing: storage.providers.a.options.credentials points at 'DB', which the configured secret store does not hold. Set it before starting GenoaCMS.")
    expect(error.message).not.toContain('It is stored as')
  })
})

describe('the logging provider', () => {
  const withLogging = (providers: Record<string, unknown>): RuntimeManifest => {
    const configured = manifest()
    return { ...configured, config: { ...configured.config, logging: { providers } } as RuntimeManifest['config'] }
  }

  it('HOST.SERVICE-9: logging() is undefined without the stanza', async () => {
    const { load } = runtimes()
    const host = createHost({ manifest: manifest(), load })
    expect(await host.logging()).toBeUndefined()
    expect(load).not.toHaveBeenCalled()
  })

  it('HOST.SERVICE-9: logging() constructs the one adapter once', async () => {
    const { load, creates } = runtimes()
    const host = createHost({ manifest: withLogging({ audit: { adapter: 'mem/logging', options: {} } }), load })
    const [first, second] = await Promise.all([host.logging(), host.logging()])
    expect(first).toBe(second)
    expect(creates.filter(create => create.specifier === 'mem/logging/runtime')).toEqual([
      expect.objectContaining({ ctx: expect.objectContaining({ name: 'audit', resources: [] }) })
    ])
  })

  it('HOST.SERVICE-9: logging() refuses a provider count other than one', async () => {
    const { load } = runtimes()
    const two = { a: { adapter: 'mem/logging', options: {} }, b: { adapter: 'mem/logging', options: {} } }
    const host = createHost({ manifest: withLogging(two), load })
    await expect(host.logging()).rejects.toMatchObject({
      name: 'HostError', message: 'logging/provider-count: exactly one logging provider is allowed, found 2'
    })
  })

  it('HOST.SERVICE-9: a logging stanza or providers that is not an object counts as no provider', async () => {
    const { load } = runtimes()
    const configured = manifest()
    for (const logging of [null, 'audit', { providers: null }, { providers: 'audit' }, { providers: ['audit'] }]) {
      const host = createHost({ manifest: { ...configured, config: { ...configured.config, logging } as unknown as RuntimeManifest['config'] }, load })
      await expect(host.logging()).rejects.toMatchObject({
        name: 'HostError', message: 'logging/provider-count: exactly one logging provider is allowed, found 0'
      })
    }
    expect(load).not.toHaveBeenCalled()
  })

  it("HOST.SERVICE-9: a logging provider's credentials resolve through the secrets store", async () => {
    const { load, creates } = runtimes({ LOG_KEY: '{"client_email":"e"}' })
    const host = createHost({ manifest: withLogging({ audit: { adapter: 'mem/logging', options: { credentials: { $secret: 'LOG_KEY' } } } }), load })
    await host.logging()
    expect(creates.find(create => create.specifier === 'mem/logging/runtime')?.options).toEqual({ credentials: { client_email: 'e' } })
  })

  it('HOST.SERVICE-9, HOST.SERVICE-2: a logging construction that rejects is tried again', async () => {
    const { load, modules } = runtimes()
    const create = modules['mem/logging/runtime'].create
    let attempts = 0
    modules['mem/logging/runtime'].create = (options, ctx) => {
      attempts++
      if (attempts === 1) throw new Error('transient')
      return create(options, ctx)
    }
    const host = createHost({ manifest: withLogging({ audit: { adapter: 'mem/logging', options: {} } }), load })
    await expect(host.logging()).rejects.toThrow('transient')
    await expect(host.logging()).resolves.toBeDefined()
    expect(attempts).toBe(2)
  })

  it('HOST.SERVICE-9, HOST.SERVICE-7: close() discards the logging adapter', async () => {
    const { load, creates } = runtimes()
    const host = createHost({ manifest: withLogging({ audit: { adapter: 'mem/logging', options: {} } }), load })
    await host.logging()
    await host.close()
    await host.logging()
    expect(creates.filter(create => create.specifier === 'mem/logging/runtime')).toHaveLength(2)
  })

  it('HOST.SERVICE-9, HOST.SERVICE-3: a failing logging option reports its path', async () => {
    const { load } = runtimes({})
    const host = createHost({ manifest: withLogging({ audit: { adapter: 'mem/logging', options: { credentials: { $secret: 'LOG_KEY' } } } }), load })
    await expect(host.logging()).rejects.toMatchObject({
      code: 'secrets/missing',
      message: expect.stringContaining('logging.providers.audit.options.credentials')
    })
  })

  it('SECRETS.REFERENCE-5: a stale in-flight miss or failure does not evict a newer cached value after clear()', async () => {
    const cache = createSecretCache()
    let finishFirst!: (value: string | undefined) => void
    const first = cache.get('K', async () => await new Promise(resolve => { finishFirst = resolve }))
    cache.clear()
    let calls = 0
    expect(await cache.get('K', async () => { calls++; return 'v2' })).toBe('v2')
    finishFirst(undefined)
    expect(await first).toBeUndefined()
    expect(await cache.get('K', async () => { calls++; return 'v3' })).toBe('v2')
    expect(calls).toBe(1)
  })
})

describe('routing and reads', () => {
  it('HOST.SERVICE-4: routes buckets and collections to providers', async () => {
    const { load } = runtimes()
    const host = createHost({ manifest: manifest(), load })
    expect(((await host.storageForBucket('archive')) as any).ctx.name).toBe('b')
    await expect(host.storageForBucket('nowhere')).rejects.toMatchObject({ code: 'bucket/not-found' })
    expect(((await host.databaseForCollection('old')) as any).ctx.resources).toEqual(['content', 'archive'])
    await expect(host.databaseForCollection('nowhere')).rejects.toMatchObject({ code: 'database/not-found' })
  })

  it('HOST.SERVICE-4: databaseNamed constructs the provider of the named database, and refuses a name the config lacks', async () => {
    const { load, creates } = runtimes()
    const host = createHost({ manifest: manifest(), load })
    const adapter = await host.databaseNamed('archive')
    expect((adapter as any).ctx.name).toBe('db')
    expect(adapter).toBe(await host.database('db'))
    await expect(host.databaseNamed('nowhere')).rejects.toMatchObject({ code: 'database/not-found' })
    expect(creates.map(c => c.specifier)).toEqual(['mem/database/runtime'])
  })

  it('HOST.SERVICE-6: reads data stanzas from the manifest on every access', () => {
    const { load } = runtimes()
    const m = manifest()
    const host = createHost({ manifest: m, load })
    expect(host.pathDelimiter).toBe('|->')
    expect(host.cookieName).toBe('__session')
    expect(host.defaultBucket).toBe('content')
    expect(host.buckets).toEqual(['content', 'public', 'archive'])
    expect(host.databases).toEqual(['content', 'archive'])
    expect(host.collections.map(c => c.name)).toEqual(['articles', 'articles', 'old'])
    expect(host.security).toEqual({ maxFuel: 5 })
    ;(m.config.authorization as any).roles = { Editor: [] }
    expect(host.authorization.roles).toEqual({ Editor: [] })
  })

  it('HOST.SERVICE-6: a provider\'s label is the config\'s, or its key', async () => {
    const { load, creates } = runtimes()
    const loaded: string[] = []
    const m = manifest()
    ;(m.config.authentication as any).providers.first.label = 'Company account'
    const host = createHost({ manifest: m, load: async (specifier) => { loaded.push(specifier); return await load(specifier) } })

    expect((host as unknown as { authenticationProviderLabels: unknown }).authenticationProviderLabels).toEqual({ first: 'Company account', second: 'second' })
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(loaded).toEqual([])
    expect(creates).toEqual([])
  })

  it('HOST.SERVICE-6: lists the authentication provider keys in config key order, constructing nothing', async () => {
    const { load } = runtimes()
    const loaded: string[] = []
    const m = manifest()
    const { first, second } = (m.config.authentication as any).providers
    ;(m.config.authentication as any).providers = { third: first, second, first }
    const host = createHost({ manifest: m, load: async (specifier) => { loaded.push(specifier); return await load(specifier) } })
    expect(host.authenticationProviderKeys).toEqual(['third', 'second', 'first'])
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(loaded).toEqual([])
  })
})

type LanguageProvider = { adapter: string, options: Record<string, unknown> }

const declaring = (language: string, runtime: string, secretOptions: AdapterRecord['secretOptions'] = {}): AdapterRecord =>
  ({ ...record('language', runtime, secretOptions), language } as AdapterRecord)

const TYPESCRIPT: LanguageProvider = { adapter: 'mem/language', options: {} }
const LIQUID: LanguageProvider = { adapter: 'mem/liquid', options: {} }

function multilingual (providers: LanguageProvider[] = [TYPESCRIPT, LIQUID]): RuntimeManifest {
  const configured = manifest()
  return {
    ...configured,
    adapters: {
      ...configured.adapters,
      'mem/language': declaring('typescript', 'mem/language/runtime'),
      'mem/liquid': declaring('liquid', 'mem/liquid/runtime', { token: 'string' })
    },
    config: { ...configured.config, languages: { providers } } as unknown as RuntimeManifest['config']
  }
}

function languageRuntimes () {
  const loaded = runtimes()
  loaded.modules['mem/liquid/runtime'] = {
    create: (options: unknown, ctx: unknown) => {
      loaded.creates.push({ specifier: 'mem/liquid/runtime', options, ctx })
      return { options, ctx, language: 'liquid' }
    }
  }
  return loaded
}

const configuredLanguages = (host: object): unknown => (host as { languages?: unknown }).languages

describe('languages', () => {
  it('HOST.SERVICE-5, HOST.SERVICE-2: a language is found by what its adapter declares', async () => {
    const { load, creates } = languageRuntimes()
    const host = createHost({ manifest: multilingual(), load })

    const first = await host.language('liquid')
    const second = await host.language('liquid')

    expect(second).toBe(first)
    expect(first).toMatchObject({ language: 'liquid', ctx: { name: 'liquid', resources: [] } })
    expect(creates.map(create => create.specifier)).toEqual(['mem/liquid/runtime'])
    expect(load.mock.calls).toEqual([['mem/liquid/runtime']])
  })

  it('HOST.SERVICE-5: explains an unconfigured language', async () => {
    const { load } = languageRuntimes()
    const refusal = (rest: string) => ({
      name: 'HostError',
      code: 'language/not-configured',
      message: `language/not-configured: No language adapter is configured for 'kotlin'. ${rest}`
    })

    await expect(createHost({ manifest: multilingual(), load }).language('kotlin'))
      .rejects.toMatchObject(refusal('Configured languages: typescript, liquid.'))
    await expect(createHost({ manifest: multilingual([]), load }).language('kotlin'))
      .rejects.toMatchObject(refusal('No language adapters are configured at all.'))
    expect(load).not.toHaveBeenCalled()
  })

  it('HOST.SERVICE-5: refuses a runtime for another language than its descriptor declares', async () => {
    const { load, modules } = languageRuntimes()
    modules['mem/language/runtime'].create = () => ({ language: 'kotlin' })

    await expect(createHost({ manifest: multilingual(), load }).language('typescript')).rejects.toMatchObject({
      name: 'HostError',
      code: 'language/mismatch',
      message: "language/mismatch: languages.providers[0].adapter: mem/language declares 'typescript', and its runtime is for 'kotlin'"
    })
  })

  it('HOST.SERVICE-5, HOST.SERVICE-2: a refused runtime is constructed again at the next call', async () => {
    const { load, modules } = languageRuntimes()
    const host = createHost({ manifest: multilingual(), load })
    modules['mem/language/runtime'].create = () => ({ language: 'kotlin' })
    await expect(host.language('typescript')).rejects.toMatchObject({ code: 'language/mismatch' })

    modules['mem/language/runtime'].create = () => ({ language: 'typescript' })

    expect(await host.language('typescript')).toEqual({ language: 'typescript' })
  })

  it("HOST.SERVICE-3, HOST.SERVICE-5: a failure names the language's place in the config", async () => {
    const { load } = languageRuntimes()
    const unresolvable = { adapter: 'mem/liquid', options: { token: { $env: 'UNSET' } } }
    const host = createHost({ manifest: multilingual([TYPESCRIPT, unresolvable]), load, environment: {} })

    await expect(host.language('liquid')).rejects.toMatchObject({
      code: 'secrets/env-missing',
      message: expect.stringContaining('languages.providers[1].options')
    })
  })

  it('HOST.SERVICE-10: languages are what the adapters declare, in the order of the config, and reading them constructs nothing', async () => {
    const { load, creates } = languageRuntimes()
    const host = createHost({ manifest: multilingual(), load })

    expect(configuredLanguages(host)).toEqual(['typescript', 'liquid'])
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(load).not.toHaveBeenCalled()
    expect(creates).toEqual([])
  })

  it('HOST.SERVICE-10: a changed manifest shows at the next read', () => {
    const { load } = languageRuntimes()
    const providers = [TYPESCRIPT]
    const host = createHost({ manifest: multilingual(providers), load })
    expect(configuredLanguages(host)).toEqual(['typescript'])

    providers.push(LIQUID)

    expect(configuredLanguages(host)).toEqual(['typescript', 'liquid'])
  })
})

describe('import hygiene', () => {
  it('HOST.SERVICE-8: the host imports nothing that cannot ship inside a server bundle', () => {
    const here = dirname(fileURLToPath(import.meta.url))
    const sources = readdirSync(here).filter(file => file.endsWith('.ts') && !file.endsWith('.test.ts'))
    for (const file of sources) {
      const text = readFileSync(join(here, file), 'utf-8')
      for (const forbidden of ["from 'vite'", "from 'node:fs'", "from 'node:path'", 'import-meta-resolve', "'../load/"]) {
        expect(text, `${file} must not import ${forbidden}`).not.toContain(forbidden)
      }
    }
  })
})

const platformsOf = (host: object, language: string): unknown =>
  (host as { platformsOf: (language: string) => unknown }).platformsOf(language)

function compilingFor (platforms: string[]): RuntimeManifest {
  const base = multilingual([TYPESCRIPT])
  const record = { ...declaring('typescript', 'mem/language/runtime'), platforms }
  return { ...base, adapters: { ...base.adapters, 'mem/language': record as AdapterRecord } }
}

const unloadable = () => vi.fn(async (specifier: string): Promise<never> => { throw new Error(`${specifier} must not be loaded`) })

describe('the platforms of a language', () => {
  it.fails('HOST.SERVICE-10: the platforms of a language are read without constructing its adapter', () => {
    const load = unloadable()
    const host = createHost({ manifest: compilingFor(['wasm', 'web-esmodule']), load })

    expect(platformsOf(host, 'typescript')).toEqual(['wasm', 'web-esmodule'])
    expect(load).not.toHaveBeenCalled()
  })

  it.fails('HOST.SERVICE-10: the platforms of a language that is not configured', () => {
    const host = createHost({ manifest: compilingFor(['web-esmodule']), load: unloadable() })

    expect(() => platformsOf(host, 'kotlin')).toThrow(
      "language/not-configured: No language adapter is configured for 'kotlin'. Configured languages: typescript."
    )
  })
})
