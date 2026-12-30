import { describe, it, expect, afterEach, vi } from 'vitest'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadConfig, clearLoadCache } from './index.js'
import { ConfigError, type ConfigIssue } from '../errors.js'
import { makeProject, baseConfig, configSource, fakeAdapters, adapterPackage, THROWING_RUNTIME, type ProjectSpec } from '../testing/fixtures.js'

const cleanups: Array<() => void> = []
afterEach(() => {
  clearLoadCache()
  while (cleanups.length > 0) cleanups.pop()?.()
})

function project (spec: Partial<ProjectSpec> & { config: string }) {
  const created = makeProject({ packages: fakeAdapters(), ...spec })
  cleanups.push(created.cleanup)
  return created
}

const silent = (): void => {}

async function issuesOf (config: unknown, mode: 'development' | 'production' = 'development', extra: Partial<ProjectSpec> = {}): Promise<ConfigIssue[]> {
  const { root } = project({ config: configSource(config), ...extra })
  try {
    await loadConfig({ root, mode, onWarning: silent })
  } catch (error) {
    if (error instanceof ConfigError) return [...error.issues]
    throw error
  }
  return []
}

const codesAt = (issues: ConfigIssue[]): string[] => issues.map(issue => `${issue.code} ${issue.path}`)

describe('loading a valid config', () => {
  it('CONFIG.LOADER-16, CONFIG.LOADER-17: produces one adapter record per distinct descriptor, without loading any runtime', async () => {
    const { root } = project({ config: configSource(baseConfig()) })
    const manifest = await loadConfig({ root, mode: 'development' })
    expect(Object.keys(manifest.adapters).sort()).toEqual(['fake-auth', 'fake-database', 'fake-deployment', 'fake-language', 'fake-secrets', 'fake-storage'])
    expect(manifest.adapters['fake-storage']).toEqual({
      kind: 'storage', runtime: 'fake-storage/runtime', secretOptions: { credentials: 'json' }, developmentOnly: false, package: 'fake-storage', version: '4.5.6'
    })
    expect(manifest.adapters['fake-deployment'].runtime).toBeUndefined()
    expect(manifest.config.storage.providers.gcs.options).toEqual({ projectId: 'p', credentials: { $secret: 'GCS_SA' } })
  })

  it('CONFIG.FILE-1: finds genoa.config/development.ts when genoa.config.ts is absent, and prefers genoa.config.ts', async () => {
    const nested = project({ config: configSource(baseConfig()), configName: 'genoa.config/development.ts' })
    expect((await loadConfig({ root: nested.root, mode: 'production', onWarning: silent })).mode).toBe('production')

    const both = project({ config: configSource(baseConfig()), files: { 'genoa.config/development.ts': 'throw new Error("the directory form must lose")' } })
    await expect(loadConfig({ root: both.root, mode: 'development' })).resolves.toBeDefined()
  })

  it('CONFIG.FILE-1: does not take index.ts or production.ts in genoa.config/ as the default', async () => {
    // A production config is always named explicitly, so the lookup must never land on one.
    for (const configName of ['genoa.config/index.ts', 'genoa.config/production.ts']) {
      const { root } = project({ config: configSource(baseConfig()), configName })
      await expect(loadConfig({ root, mode: 'development' })).rejects.toMatchObject({ code: 'config/not-found' })
    }
  })

  it('CONFIG.FILE-2, CONFIG.LOADER-17: records the config file and everything it imports, in development only', async () => {
    const { root, file } = project({
      config: [
        "import credentials from './credentials.json' with { type: 'json' }",
        "import { roles } from './shared/roles'",
        `const config = ${JSON.stringify(baseConfig())}`,
        'config.authentication.providers.array.options.credentials = { $inline: credentials }',
        'config.authorization.roles = roles',
        'export default config'
      ].join('\n'),
      files: {
        'credentials.json': '[{ "subject": "s", "email": "e", "password": "p" }]',
        'shared/roles.ts': "export const roles = { Administrator: [{ permission: '*', resource: '*' }] }\n"
      }
    })
    const manifest = await loadConfig({ root, mode: 'development' })
    expect(manifest.source?.dependencies).toEqual(expect.arrayContaining([file, join(root, 'credentials.json'), join(root, 'shared/roles.ts')]))
    expect(manifest.source?.dependencies[0]).toBe(file)
    expect(manifest.config.authentication.providers.array.options).toEqual({ credentials: { $inline: [{ subject: 's', email: 'e', password: 'p' }] } })

    clearLoadCache()
    expect((await loadConfig({ root, mode: 'production', onWarning: silent })).source).toBeUndefined()
  })

  it('CONFIG.FILE-2: erases a type-only import of an adapter module', async () => {
    const packages = { ...fakeAdapters(), 'typed-adapter': adapterPackage(THROWING_RUNTIME) }
    const { root } = project({ config: `import type {} from 'typed-adapter'\n${configSource(baseConfig())}`, packages })
    await expect(loadConfig({ root, mode: 'development' })).resolves.toBeDefined()
  })

  it('CONFIG.FILE-2, CONFIG.FILE-4: evaluates helpers imported from @genoacms/config', async () => {
    const source = [
      "import { defineConfig, secret, env, inline } from '@genoacms/config'",
      `const config = ${JSON.stringify(baseConfig())}`,
      "config.storage.providers.gcs.options.credentials = secret('GCS_SA')",
      "config.authentication.providers.array.options.credentials = inline([])",
      "config.deployment.targets.local.options.credentials = env('DEPLOY_SA')",
      'export default defineConfig(config)'
    ].join('\n')
    const { root } = project({ config: source, linkConfigPackage: true })
    const manifest = await loadConfig({ root, mode: 'development' })
    expect(manifest.config.storage.providers.gcs.options.credentials).toEqual({ $secret: 'GCS_SA' })
    expect(manifest.config.authentication.providers.array.options.credentials).toEqual({ $inline: [] })
    expect(manifest.config.deployment?.targets.local.options).toEqual({ credentials: { $env: 'DEPLOY_SA' } })
  })
})

describe('file-level failures', () => {
  it('CONFIG.FILE-1: reports a missing config file', async () => {
    const { root } = project({ config: '', configName: 'not-a-config.ts' })
    await expect(loadConfig({ root, mode: 'development' })).rejects.toMatchObject({ code: 'config/not-found' })
  })

  it('CONFIG.FILE-2: reports a config that throws while evaluating', async () => {
    const { root } = project({ config: "throw new Error('boom')" })
    await expect(loadConfig({ root, mode: 'development' })).rejects.toMatchObject({ code: 'config/evaluation-failed' })
  })

  it('CONFIG.FILE-2: reports a config whose default export is not an object', async () => {
    const { root } = project({ config: 'export default 42' })
    await expect(loadConfig({ root, mode: 'development' })).rejects.toMatchObject({ code: 'config/not-an-object' })
  })

  it('CONFIG.LOADER-16: reports a descriptor that is not installed, naming it', async () => {
    const config = baseConfig()
    config.storage.providers.gcs.adapter = 'not-installed/storage'
    const issues = await issuesOf(config)
    expect(codesAt(issues)).toContain('config/descriptor-not-found storage.providers.gcs.adapter')
    expect(issues.find(issue => issue.code === 'config/descriptor-not-found')?.message).toContain('not-installed/storage')
  })
})

describe('loader rules', () => {
  it('CONFIG.LOADER-1: requires every stanza', async () => {
    const config = baseConfig()
    delete config.security
    expect(codesAt(await issuesOf(config))).toContain('config/missing-stanza security')
  })

  it('CONFIG.LOADER-1: refuses a malformed provider entry', async () => {
    const config = baseConfig()
    config.storage.providers.gcs = { adapter: 'fake-storage' }
    expect(codesAt(await issuesOf(config))).toContain('config/invalid-provider-entry storage.providers.gcs')
  })

  it('CONFIG.LOADER-2: refuses values that do not survive JSON, including undefined properties', async () => {
    const source = [
      `const config = ${JSON.stringify(baseConfig())}`,
      'config.security.fetchOrigins = undefined',
      'config.security.extra = () => 1',
      'config.security.when = new Date(0)',
      'export default config'
    ].join('\n')
    const { root } = project({ config: source })
    const error = await loadConfig({ root, mode: 'development' }).catch(e => e)
    expect(codesAt(error.issues)).toEqual(expect.arrayContaining([
      'config/not-serializable security.fetchOrigins',
      'config/not-serializable security.extra',
      'config/not-serializable security.when'
    ]))
    expect(error.issues[0].message).toContain('remove the key')
  })

  it('CONFIG.LOADER-3: refuses an adapter configured under the wrong service', async () => {
    const config = baseConfig()
    config.database.providers.db.adapter = 'fake-storage'
    config.database.providers.db.options = { projectId: 'p' }
    expect(codesAt(await issuesOf(config))).toContain('config/kind-mismatch database.providers.db.adapter')
  })

  it("CONFIG.LOADER-4: reports each of the descriptor's validation reasons", async () => {
    const config = baseConfig()
    delete config.storage.providers.gcs.options.projectId
    const issues = await issuesOf(config)
    expect(issues).toContainEqual({ code: 'config/invalid-options', path: 'storage.providers.gcs.options', message: 'projectId is required' })
  })

  it('CONFIG.LOADER-5: refuses a bare value in a credential field', async () => {
    const config = baseConfig()
    config.storage.providers.gcs.options.credentials = { client_email: 'e' }
    expect(codesAt(await issuesOf(config))).toContain('config/bare-secret storage.providers.gcs.options.credentials')
  })

  it('CONFIG.LOADER-6: refuses references outside declared credential fields', async () => {
    const config = baseConfig()
    config.security.maxFuel = { $env: 'FUEL' }
    config.storage.providers.gcs.options.projectId = { $env: 'PROJECT' }
    expect(codesAt(await issuesOf(config))).toEqual(expect.arrayContaining([
      'config/misplaced-reference storage.providers.gcs.options.projectId',
      'config/misplaced-reference security.maxFuel'
    ]))
  })

  it('CONFIG.LOADER-7: refuses secret() in the secrets provider', async () => {
    const config = baseConfig()
    config.secrets.providers.local.options.credentials = { $secret: 'STORE_SA' }
    const codes = codesAt(await issuesOf(config))
    expect(codes).toContain('config/bootstrap-secret secrets.providers.local.options.credentials')
    expect(codes.filter(code => code.startsWith('config/misplaced-reference'))).toEqual([])
  })

  it('CONFIG.LOADER-8: refuses a secret key outside the portable pattern', async () => {
    const config = baseConfig()
    config.storage.providers.gcs.options.credentials = { $secret: 'gcs-sa' }
    expect(codesAt(await issuesOf(config))).toContain('config/invalid-secret-key storage.providers.gcs.options.credentials')
  })

  it('CONFIG.LOADER-9: requires exactly one secrets provider', async () => {
    const config = baseConfig()
    config.secrets.providers.second = { adapter: 'fake-secrets', options: {} }
    expect(codesAt(await issuesOf(config))).toContain('config/secrets-provider-count secrets.providers')
  })

  it('CONFIG.LOADER-1, CONFIG.LOADER-9: empty secrets and authentication stanzas are refused', async () => {
    const noProvider = (stanza: string) => ({ code: 'config/missing-providers', path: `${stanza}.providers`, message: 'at least one provider is required' })
    for (const emptied of [{}, { providers: {} }, { providers: 'none' }]) {
      clearLoadCache()
      const config = baseConfig()
      config.authentication = { cookieName: '__session', ...emptied }
      config.secrets = emptied
      expect(await issuesOf(config)).toEqual([
        noProvider('authentication'),
        { code: 'config/secrets-provider-count', path: 'secrets.providers', message: 'exactly one provider is allowed, found 0' }
      ])
    }

    clearLoadCache()
    const missing = baseConfig()
    delete missing.authentication
    delete missing.languages
    delete missing.secrets
    const missingCodes = (await issuesOf(missing)).map(issue => issue.code)
    expect(missingCodes).toEqual(['config/missing-stanza', 'config/missing-stanza', 'config/missing-stanza'])
    expect(missingCodes).not.toContain('config/missing-providers')
    expect(missingCodes).not.toContain('config/secrets-provider-count')
  })

  it('CONFIG.LOADER-2: -0 and own symbol-keyed properties on objects and arrays are refused as not serializable', async () => {
    const source = [
      `const config = ${JSON.stringify(baseConfig())}`,
      'config.security.maxFuel = -0',
      "config.security.tagged = { kept: 1, [Symbol('inner')]: 2 }",
      "config.security.list = Object.assign([1], { [Symbol('listed')]: 2 })",
      "config[Symbol('outer')] = true",
      'export default config'
    ].join('\n')
    const { root } = project({ config: source })
    const error = await loadConfig({ root, mode: 'development' }).catch(e => e)
    const symbolKey = (path: string) => ({ code: 'config/not-serializable', path, message: 'has a symbol key, which JSON cannot represent' })
    expect(error.issues).toEqual([
      symbolKey('Symbol(outer)'),
      { code: 'config/not-serializable', path: 'security.maxFuel', message: 'is -0, which JSON cannot represent' },
      symbolKey('security.tagged.Symbol(inner)'),
      symbolKey('security.list.Symbol(listed)')
    ])

    clearLoadCache()
    const withZero = baseConfig()
    withZero.security.maxFuel = 0
    expect(await issuesOf(withZero)).toEqual([])
  })

  it('ACTIVITY.LOG-4: a config without the logging stanza loads', async () => {
    const { root } = project({ config: configSource(baseConfig()) })
    const manifest = await loadConfig({ root, mode: 'development' })
    expect(Object.hasOwn(manifest.config, 'logging')).toBe(false)
  })

  it.each([
    ['a stanza of null', null, 0],
    ['an empty stanza', {}, 0],
    ['providers: null', { providers: null }, 0],
    ['no provider', { providers: {} }, 0],
    ['two providers', { providers: { a: { adapter: 'fake-logging', options: {} }, b: { adapter: 'fake-logging', options: {} } } }, 2]
  ])('ACTIVITY.LOG-4: exactly one logging provider (%s)', async (_case, logging, found) => {
    const config = { ...baseConfig(), logging }
    const counts = (await issuesOf(config)).filter(issue => issue.code === 'config/logging-provider-count')
    expect(counts).toEqual([expect.objectContaining({ path: 'logging.providers', message: `exactly one provider is allowed, found ${found}` })])
  })

  it('ACTIVITY.LOG-4, CONFIG.LOADER-3: a logging provider must be a logging adapter', async () => {
    const config = { ...baseConfig(), logging: { providers: { log: { adapter: 'fake-storage', options: { projectId: 'p' } } } } }
    const issues = await issuesOf(config)
    expect(issues).toContainEqual(expect.objectContaining({
      code: 'config/kind-mismatch', path: 'logging.providers.log.adapter', message: 'fake-storage is a storage adapter, configured under logging'
    }))
  })

  it('CONFIG.LOADER-16: logging is a service kind', async () => {
    const accepted = { ...baseConfig(), logging: { providers: { log: { adapter: 'fake-logging', options: {} } } } }
    expect(codesAt(await issuesOf(accepted))).toEqual([])
    const refused = await issuesOf({ ...baseConfig(), logging: { providers: { log: { adapter: 'fake-logger', options: {} } } } }, 'development', {
      packages: { ...fakeAdapters(), 'fake-logger': adapterPackage("export default { kind: 'logger', runtime: 'fake-logger/runtime' }\n") }
    })
    expect(refused).toContainEqual(expect.objectContaining({ code: 'config/descriptor-invalid' }))
    expect(refused.find(issue => issue.code === 'config/descriptor-invalid')?.message).toContain('kind "logger" is not a service kind')
  })

  it('CONFIG.LOADER-17: the manifest records a logging adapter', async () => {
    const { root } = project({ config: configSource({ ...baseConfig(), logging: { providers: { log: { adapter: 'fake-logging', options: {} } } } }) })
    const manifest = await loadConfig({ root, mode: 'development' })
    expect(manifest.adapters['fake-logging']).toMatchObject({ kind: 'logging', runtime: 'fake-logging/runtime' })
  })

  it('ACTIVITY.LOG-4, CONFIG.LOADER-17: the manifest carries the logging stanza', async () => {
    const providers = { log: { adapter: 'fake-logging', options: {} } }
    const { root } = project({ config: configSource({ ...baseConfig(), logging: { providers } }) })
    const manifest = await loadConfig({ root, mode: 'development' })
    expect((manifest.config as { logging?: unknown }).logging).toEqual({ providers })
  })

  it('CONFIG.LOADER-10: refuses references to providers and targets that do not exist', async () => {
    const config = baseConfig()
    config.storage.buckets.genoacms.provider = 'gcs-typo'
    config.database.databases.main.provider = 'db-typo'
    config.deployment.default = 'nowhere'
    expect(codesAt(await issuesOf(config))).toEqual(expect.arrayContaining([
      'config/unknown-provider storage.buckets.genoacms.provider',
      'config/unknown-provider database.databases.main.provider',
      'config/unknown-provider deployment.default'
    ]))
  })

  it('CONFIG.LOADER-11: requires the default bucket to be a declared bucket', async () => {
    const config = baseConfig()
    config.storage.defaultBucket = 'elsewhere'
    expect(codesAt(await issuesOf(config))).toContain('config/unknown-bucket storage.defaultBucket')
  })

  it('CONFIG.LOADER-12: refuses integer-like keys', async () => {
    const config = baseConfig()
    config.authentication.providers = { 1: config.authentication.providers.array }
    expect(codesAt(await issuesOf(config))).toContain('config/integer-key authentication.providers.1')
  })

  it('CONFIG.LOADER-13: refuses a development-only adapter in production only', async () => {
    const config = baseConfig()
    config.secrets.providers.local.adapter = 'fake-dev-secrets'
    expect(codesAt(await issuesOf(config, 'production'))).toContain('config/development-only secrets.providers.local.adapter')
    clearLoadCache()
    expect(await issuesOf(config, 'development')).toEqual([])
  })

  it('CONFIG.LOADER-14: warns per inline value in production, never for deployment targets, and refuses under forbidInline', async () => {
    const config = baseConfig()
    config.deployment.targets.local.options.credentials = { $inline: { key: 'deploy' } }
    const { root } = project({ config: configSource(config) })

    const production: ConfigIssue[] = []
    await loadConfig({ root, mode: 'production', onWarning: warning => production.push(warning) })
    expect(codesAt(production)).toEqual(['config/inline authentication.providers.array.options.credentials'])

    const development: ConfigIssue[] = []
    await loadConfig({ root, mode: 'development', onWarning: warning => development.push(warning) })
    expect(development).toEqual([])

    await expect(loadConfig({ root, mode: 'production', forbidInline: true, onWarning: silent }))
      .rejects.toMatchObject({ issues: [expect.objectContaining({ code: 'config/inline-forbidden' })] })
  })

  it('ACCESS.DECLARATION-1: loadConfig rejects provider keys named agent or containing :, unknown providers in assignments, and undeclared roles in assignments', async () => {
    const agentKey = baseConfig()
    agentKey.authentication.providers.agent = agentKey.authentication.providers.array
    const colonKey = baseConfig()
    colonKey.authentication.providers['a:b'] = colonKey.authentication.providers.array
    const unknownProvider = baseConfig()
    unknownProvider.authorization.assignments = { 'ghost:u1': ['Administrator'] }
    const bareSubject = baseConfig()
    bareSubject.authorization.assignments = { u1: ['Administrator'] }
    const emptySubject = baseConfig()
    emptySubject.authorization.assignments = { 'array:': ['Administrator'] }
    const undeclaredRole = baseConfig()
    undeclaredRole.authorization.assignments = { 'array:u1': ['StoredOnly'] }
    const valid = baseConfig()
    valid.authorization.assignments = { 'array:idp:sub:with:colon': ['Administrator'] }

    expect(codesAt(await issuesOf(agentKey))).toContain('authentication/provider-key authentication.providers.agent')
    expect(codesAt(await issuesOf(colonKey))).toContain('authentication/provider-key authentication.providers.a:b')
    expect(codesAt(await issuesOf(unknownProvider))).toContain('authorization/unknown-provider authorization.assignments.ghost:u1')
    expect(codesAt(await issuesOf(bareSubject))).toContain('authorization/principal-key authorization.assignments.u1')
    expect(codesAt(await issuesOf(emptySubject))).toContain('authorization/principal-key authorization.assignments.array:')
    expect(codesAt(await issuesOf(undeclaredRole))).toContain('authorization/undeclared-role authorization.assignments.array:u1')
    expect(await issuesOf(valid)).toEqual([])
  })

  it('CONFIG.LOADER-15: reports every problem at once', async () => {
    const config = baseConfig()
    config.storage.defaultBucket = 'elsewhere'
    config.secrets.providers.second = { adapter: 'fake-secrets', options: {} }
    delete config.security
    const codes = (await issuesOf(config)).map(issue => issue.code)
    expect(codes).toEqual(expect.arrayContaining(['config/missing-stanza', 'config/secrets-provider-count', 'config/unknown-bucket']))
  })
})

describe('memoization', () => {
  it('CONFIG.LOADER-18: returns the same promise per file and mode until the cache is cleared', async () => {
    const { root } = project({ config: configSource(baseConfig()) })
    const first = loadConfig({ root, mode: 'development' })
    expect(loadConfig({ root, mode: 'development' })).toBe(first)
    await first
    clearLoadCache()
    const second = loadConfig({ root, mode: 'development' })
    expect(second).not.toBe(first)
    await second
  })

  it('CONFIG.LOADER-18: forgets a failed load, so a fixed config loads', async () => {
    const { root, file } = project({ config: "throw new Error('not yet')" })
    await expect(loadConfig({ root, mode: 'development' })).rejects.toBeInstanceOf(ConfigError)
    writeFileSync(file, configSource(baseConfig()))
    await expect(loadConfig({ root, mode: 'development' })).resolves.toBeDefined()
  })

  it('CONFIG.LOADER-15, CONFIG.LOADER-18: prints warnings once per load, not once per call', async () => {
    const { root } = project({ config: configSource(baseConfig()) })
    const warn = vi.fn()
    await loadConfig({ root, mode: 'production', onWarning: warn })
    await loadConfig({ root, mode: 'production', onWarning: warn })
    expect(warn).toHaveBeenCalledTimes(1)
  })
})

describe('the secrets prefix', () => {
  const PREFIX_TEXT = 'must match ^[A-Za-z][A-Za-z0-9]*(_[A-Za-z0-9]+)*$ and be at most 64 characters'

  function withPrefix (prefix: unknown) {
    const config = baseConfig()
    config.secrets.prefix = prefix
    return config
  }

  it('CONFIG.LOADER-22: a prefix of the portable form loads and reaches the manifest', async () => {
    for (const prefix of ['SHOP', 'shop_2', 'A1_B2', `A${'b'.repeat(63)}`]) {
      clearLoadCache()
      const { root } = project({ config: configSource(withPrefix(prefix)) })
      const manifest = await loadConfig({ root, mode: 'development' })
      expect((manifest.config.secrets as { prefix?: unknown }).prefix).toBe(prefix)
    }
  })

  it('CONFIG.LOADER-22: an absent prefix loads', async () => {
    const { root } = project({ config: configSource(baseConfig()) })
    const manifest = await loadConfig({ root, mode: 'development' })
    expect(Object.hasOwn(manifest.config.secrets, 'prefix')).toBe(false)
  })

  it('CONFIG.LOADER-22: any other prefix is an issue', async () => {
    for (const prefix of ['', '_A', 'A_', 'A__B', '1A', 'A-B', 'Á', `A${'b'.repeat(64)}`, 42, null]) {
      clearLoadCache()
      expect(await issuesOf(withPrefix(prefix))).toEqual([
        { code: 'config/invalid-secrets-prefix', path: 'secrets.prefix', message: PREFIX_TEXT }
      ])
    }
  })
})

describe('the webhooks stanza', () => {
  function withWebhooks (webhooks: unknown) {
    const config = baseConfig() as Record<string, unknown>
    config.webhooks = webhooks
    return config
  }

  const invalid = (path: string, message: string): ConfigIssue => ({ code: 'config/invalid-webhooks', path, message })

  it('CONFIG.LOADER-23: a webhooks stanza within the bounds loads', async () => {
    const { root } = project({ config: configSource(withWebhooks({ attempts: 5, budgetSeconds: 1 })) })

    const manifest = await loadConfig({ root, mode: 'development', onWarning: silent })

    expect((manifest.config as { webhooks?: unknown }).webhooks).toEqual({ attempts: 5, budgetSeconds: 1 })
  })

  it('CONFIG.LOADER-23: a webhooks stanza that is not an object, has an unknown member or a value out of bounds is refused', async () => {
    const cases: Array<[unknown, ConfigIssue[]]> = [
      [3, [invalid('webhooks', 'must be an object')]],
      [null, [invalid('webhooks', 'must be an object')]],
      [[], [invalid('webhooks', 'must be an object')]],
      [{ budget: 10 }, [invalid('webhooks.budget', 'is not a webhook setting')]],
      [{ attempts: 0 }, [invalid('webhooks.attempts', 'must be an integer from 1 to 5')]],
      [{ attempts: 2.5 }, [invalid('webhooks.attempts', 'must be an integer from 1 to 5')]],
      [{ backoffMilliseconds: 10001 }, [invalid('webhooks.backoffMilliseconds', 'must be an integer from 0 to 10000')]],
      [{ attemptTimeoutSeconds: 0 }, [invalid('webhooks.attemptTimeoutSeconds', 'must be an integer from 1 to 30')]],
      [{ attemptTimeoutSeconds: 31 }, [invalid('webhooks.attemptTimeoutSeconds', 'must be an integer from 1 to 30')]],
      [{ budgetSeconds: 0 }, [invalid('webhooks.budgetSeconds', 'must be an integer from 1 to 120')]],
      [{ budgetSeconds: 121 }, [invalid('webhooks.budgetSeconds', 'must be an integer from 1 to 120')]]
    ]

    for (const [webhooks, issues] of cases) {
      clearLoadCache()
      expect(await issuesOf(withWebhooks(webhooks)), JSON.stringify(webhooks)).toEqual(issues)
    }
  })
})

const INVALID_LABEL = 'must be 1 to 64 characters on one line, without surrounding whitespace'
const INTEGER_KEY = 'integer-like keys are reordered by JavaScript, which would change the order providers are offered in; use a name'
const LINE_BREAKS = ['\n', '\r', '\u2028', '\u2029']
const VALID_LABELS = ['A', 'a'.repeat(64), '😀'.repeat(64)]
const INVALID_LABELS: unknown[] = ['', 'a'.repeat(65), ...LINE_BREAKS.map(lineBreak => `Staff${lineBreak}account`), ' Guest', 'Guest ', 5, null]

function labelled (label: unknown): Record<string, any> {
  const config = baseConfig()
  config.authentication.providers.array.label = label
  return config
}

describe('a provider\'s label', () => {
  it('CONFIG.FILE-4: authenticationProvider carries a label, and none when none is given', async () => {
    const source = [
      "import { authenticationProvider, inline } from '@genoacms/config'",
      `const config = ${JSON.stringify(baseConfig())}`,
      'const options = () => ({ credentials: inline([]) })',
      'config.authentication.providers = {',
      "  guest: authenticationProvider('fake-auth', options(), { label: 'Guest' }),",
      "  empty: authenticationProvider('fake-auth', options(), {}),",
      "  plain: authenticationProvider('fake-auth', options())",
      '}',
      'export default config'
    ].join('\n')
    const { root } = project({ config: source, linkConfigPackage: true })

    const { providers } = (await loadConfig({ root, mode: 'development', onWarning: silent })).config.authentication as { providers: Record<string, object> }

    expect(providers.guest).toHaveProperty('label', 'Guest')
    expect(Object.keys(providers.empty)).not.toContain('label')
    expect(Object.keys(providers.plain)).not.toContain('label')
  })

  it('CONFIG.LOADER-24, CONFIG.LOADER-17: a valid label reaches the manifest', async () => {
    for (const label of VALID_LABELS) {
      clearLoadCache()
      const { root } = project({ config: configSource(labelled(label)) })

      const manifest = await loadConfig({ root, mode: 'development', onWarning: silent })

      expect(manifest.config.authentication.providers.array, label).toHaveProperty('label', label)
    }
  })

  it('CONFIG.LOADER-24: any other label is refused', async () => {
    for (const label of INVALID_LABELS) {
      clearLoadCache()

      expect(await issuesOf(labelled(label)), JSON.stringify(label)).toEqual([
        { code: 'config/invalid-label', path: 'authentication.providers.array.label', message: INVALID_LABEL }
      ])
    }
  })

  it('CONFIG.LOADER-12: the message says that providers are offered in key order', async () => {
    const config = baseConfig()
    config.authentication.providers = { 1: config.authentication.providers.array }

    expect(await issuesOf(config)).toContainEqual({ code: 'config/integer-key', path: 'authentication.providers.1', message: INTEGER_KEY })
  })
})

const INVALID_ORIGIN = 'must be the origin people open the CMS at, such as https://cms.example.com'
const PASSKEY_ORIGINS = ['https://cms.example.com', 'https://cms.example.com:8443', 'http://localhost:5173', 'https://localhost']
const REFUSED_ORIGINS: Array<{ origin: unknown }> = [
  undefined,
  '',
  5,
  'https://cms.example.com/',
  'https://cms.example.com/admin',
  'https://CMS.example.com',
  'https://cms.example.com:443',
  'http://cms.example.com',
  'ftp://cms.example.com',
  'https://192.0.2.1',
  'https://[2001:db8::1]'
].map(origin => ({ origin }))

function withPasskeys (passkeys: unknown): Record<string, any> {
  const config = baseConfig()
  config.authentication.passkeys = passkeys
  return config
}

const invalidPasskeys = (path: string, message: string): ConfigIssue => ({ code: 'config/invalid-passkeys', path, message })

describe('the passkeys stanza', () => {
  it.each(PASSKEY_ORIGINS.map(origin => ({ origin })))('CONFIG.LOADER-25, CONFIG.LOADER-17: a passkeys stanza reaches the manifest: $origin', async ({ origin }) => {
    for (const passkeys of [{ origin }, { origin, label: 'Security key' }]) {
      clearLoadCache()
      const { root } = project({ config: configSource(withPasskeys(passkeys)) })

      const manifest = await loadConfig({ root, mode: 'development', onWarning: silent })

      expect((manifest.config.authentication as { passkeys?: unknown }).passkeys).toEqual(passkeys)
    }
  })

  it.each(REFUSED_ORIGINS)('CONFIG.LOADER-25: an origin people could not use passkeys at is refused: $origin', async ({ origin }) => {
    expect(await issuesOf(withPasskeys({ origin }))).toEqual([invalidPasskeys('authentication.passkeys.origin', INVALID_ORIGIN)])
  })

  it('CONFIG.LOADER-25: a stanza that is no object, a wrong label and an unknown member are refused, each at its path', async () => {
    const origin = 'https://cms.example.com'
    const notAnObject = invalidPasskeys('authentication.passkeys', 'must be an object')
    const cases: Array<[unknown, ConfigIssue]> = [
      [true, notAnObject],
      [null, notAnObject],
      [[], notAnObject],
      ...['', 'a'.repeat(65), 'Pass\nkey', 'Passkey ', ' Passkey'].map((label): [unknown, ConfigIssue] =>
        [{ origin, label }, invalidPasskeys('authentication.passkeys.label', INVALID_LABEL)]),
      [{ origin, rpId: 'cms.example.com' }, invalidPasskeys('authentication.passkeys.rpId', 'is not a passkey setting')]
    ]

    for (const [passkeys, issue] of cases) {
      clearLoadCache()
      expect(await issuesOf(withPasskeys(passkeys)), JSON.stringify(passkeys)).toEqual([issue])
    }
  })

  it('CONFIG.LOADER-1: with passkeys the authentication providers may be empty, but not absent', async () => {
    const passkeys = { origin: 'https://cms.example.com' }
    const missing = { code: 'config/missing-providers', path: 'authentication.providers', message: 'at least one provider is required' }
    const withAuthentication = (authentication: object) => ({ ...baseConfig(), authentication: { cookieName: '__session', ...authentication } })

    expect(await issuesOf(withAuthentication({ providers: {}, passkeys }))).toEqual([])
    clearLoadCache()
    expect(await issuesOf(withAuthentication({ providers: {} }))).toEqual([missing])
    clearLoadCache()
    expect(await issuesOf(withAuthentication({ passkeys }))).toEqual([missing])
    clearLoadCache()
    expect(await issuesOf({ ...withPasskeys(passkeys), languages: { providers: [] } }))
      .toEqual([{ ...missing, path: 'languages.providers' }])
  })

  it('ACCESS.DECLARATION-1: a declared person may sign in with a passkey only when the config has passkeys', async () => {
    const assignments = { 'passkey:filip': ['Administrator'] }
    const declaring = withPasskeys({ origin: 'https://cms.example.com' })
    declaring.authorization.assignments = assignments
    const without = baseConfig()
    without.authorization.assignments = assignments

    expect(await issuesOf(declaring)).toEqual([])
    clearLoadCache()
    expect(codesAt(await issuesOf(without))).toEqual(['authorization/unknown-provider authorization.assignments.passkey:filip'])
  })

  it('ACCESS.DECLARATION-1: no authentication provider may be named passkey', async () => {
    const reserved = {
      code: 'authentication/provider-key',
      path: 'authentication.providers.passkey',
      message: 'authentication/provider-key: passkey is reserved for the passkeys of GenoaCMS itself; rename the provider.'
    }

    for (const config of [withPasskeys({ origin: 'https://cms.example.com' }), baseConfig()]) {
      clearLoadCache()
      config.authentication.providers.passkey = config.authentication.providers.array
      expect(await issuesOf(config)).toEqual([reserved])
    }
  })
})

const TYPESCRIPT = { adapter: 'fake-language', options: {} }
const LIQUID = { adapter: 'fake-liquid-language', options: {} }

function withLanguages (providers: unknown): Record<string, any> {
  return { ...baseConfig(), languages: { providers } }
}

const PLATFORMS_REASON = 'platforms must be a non-empty array of distinct non-empty strings'

const languagePackage = (descriptor: string): Partial<ProjectSpec> => ({
  packages: { ...fakeAdapters(), 'fake-other-language': adapterPackage(`export default ${descriptor}\n`) }
})

describe('the languages stanza', () => {
  it('CONFIG.LOADER-1, CONFIG.LOADER-17: languages are a list, and the manifest has the language each adapter declares', async () => {
    const { root } = project({ config: configSource(withLanguages([TYPESCRIPT, LIQUID])) })

    const manifest = await loadConfig({ root, mode: 'development', onWarning: silent })

    expect(manifest.config.languages.providers).toEqual([TYPESCRIPT, LIQUID])
    const declared = Object.entries(manifest.adapters)
      .filter(([, record]) => Object.hasOwn(record, 'language'))
      .map(([specifier, record]) => [specifier, (record as { language?: string }).language])
    expect(Object.fromEntries(declared)).toEqual({ 'fake-language': 'typescript', 'fake-liquid-language': 'liquid' })
  })

  it.each([
    { name: 'absent', languages: {} },
    { name: 'an empty list', languages: { providers: [] } }
  ])('CONFIG.LOADER-1: a languages stanza without a provider is refused: $name', async ({ languages }) => {
    expect(await issuesOf({ ...baseConfig(), languages })).toEqual([
      { code: 'config/missing-providers', path: 'languages.providers', message: 'at least one provider is required' }
    ])
  })

  it('CONFIG.LOADER-1, CONFIG.LOADER-2: a languages stanza without a provider is refused: undefined', async () => {
    const { root } = project({
      config: `const config = ${JSON.stringify(baseConfig())}\nconfig.languages = { providers: undefined }\nexport default config\n`
    })

    await expect(loadConfig({ root, mode: 'development', onWarning: silent })).rejects.toMatchObject({
      issues: [
        { code: 'config/missing-providers', path: 'languages.providers', message: 'at least one provider is required' },
        { code: 'config/not-serializable', path: 'languages.providers', message: 'is undefined: remove the key or give it a value' }
      ]
    })
  })

  it.each([
    { name: 'the record of before', providers: { typescript: TYPESCRIPT } },
    { name: 'an empty record', providers: {} },
    { name: 'a text', providers: 'fake-language' },
    { name: 'null', providers: null }
  ])('CONFIG.LOADER-1: languages that are no list are refused: $name', async ({ providers }) => {
    expect(await issuesOf(withLanguages(providers))).toEqual([{
      code: 'config/invalid-providers',
      path: 'languages.providers',
      message: 'must be an array of languageProvider() entries: each adapter declares its own language'
    }])
  })

  it('CONFIG.LOADER-1, CONFIG.LOADER-3, CONFIG.LOADER-4: an issue of a language names its index', async () => {
    const picky = languagePackage("{ kind: 'language', language: 'picky', platforms: ['web-esmodule'], runtime: 'fake-other-language/runtime', validate: () => ['target must be a non-empty string'] }")
    const second = async (entry: unknown): Promise<string[]> => {
      clearLoadCache()
      return codesAt(await issuesOf(withLanguages([TYPESCRIPT, entry]), 'development', picky))
    }

    expect(await second({ adapter: 'fake-liquid-language' })).toEqual(['config/invalid-provider-entry languages.providers[1]'])
    expect(await second({ adapter: 'fake-storage', options: { projectId: 'p' } })).toEqual(['config/kind-mismatch languages.providers[1].adapter'])
    expect(await second({ adapter: 'fake-other-language', options: {} })).toEqual(['config/invalid-options languages.providers[1].options'])
  })

  it("CONFIG.LOADER-12: a language's place in the list is no integer key", async () => {
    expect(await issuesOf(withLanguages([TYPESCRIPT, LIQUID]))).toEqual([])
  })

  const RUNTIME_REASON = 'runtime must be a non-empty bare specifier'
  const LANGUAGE_REASON = 'language must be a non-empty string'

  it.each([
    { name: 'absent', descriptor: "{ kind: 'language', platforms: ['web-esmodule'], runtime: 'fake-other-language/runtime' }", reasons: LANGUAGE_REASON },
    { name: 'empty', descriptor: "{ kind: 'language', platforms: ['web-esmodule'], language: '', runtime: 'fake-other-language/runtime' }", reasons: LANGUAGE_REASON },
    { name: 'a number', descriptor: "{ kind: 'language', platforms: ['web-esmodule'], language: 5, runtime: 'fake-other-language/runtime' }", reasons: LANGUAGE_REASON },
    { name: 'absent, and no runtime either', descriptor: "{ kind: 'language', platforms: ['web-esmodule'] }", reasons: `${RUNTIME_REASON}; ${LANGUAGE_REASON}` },
    { name: 'absent, and no platforms either', descriptor: "{ kind: 'language', runtime: 'fake-other-language/runtime' }", reasons: `${LANGUAGE_REASON}; ${PLATFORMS_REASON}` }
  ])('CONFIG.LOADER-16: a language descriptor without its language is refused: $name', async ({ descriptor, reasons }) => {
    const config = withLanguages([{ adapter: 'fake-other-language', options: {} }])

    expect(await issuesOf(config, 'development', languagePackage(descriptor))).toEqual([{
      code: 'config/descriptor-invalid',
      path: 'languages.providers[0].adapter',
      message: `fake-other-language: ${reasons}`
    }])
  })

  it('CONFIG.LOADER-26: two adapters for one language are refused', async () => {
    const second = languagePackage("{ kind: 'language', platforms: ['web-esmodule'], language: 'typescript', runtime: 'fake-other-language/runtime' }")
    const config = withLanguages([TYPESCRIPT, { adapter: 'fake-other-language', options: {} }, TYPESCRIPT])
    const duplicate = (index: number, specifier: string): ConfigIssue => ({
      code: 'config/duplicate-language',
      path: `languages.providers[${index}].adapter`,
      message: `${specifier} is for 'typescript', and so is languages.providers[0]`
    })

    expect(await issuesOf(config, 'development', second)).toEqual([duplicate(1, 'fake-other-language'), duplicate(2, 'fake-language')])
  })
})

const platformDescriptor = (platforms: string): string =>
  `{ kind: 'language', language: 'other', ${platforms}runtime: 'fake-other-language/runtime' }`

describe('the platforms of a language descriptor', () => {
  it.each([
    { name: 'none', platforms: '' },
    { name: 'an empty list', platforms: 'platforms: [], ' },
    { name: 'an empty string in it', platforms: "platforms: ['web-esmodule', ''], " },
    { name: 'one twice', platforms: "platforms: ['wasm', 'wasm'], " },
    { name: 'a string', platforms: "platforms: 'wasm', " }
  ])('CONFIG.LOADER-16: a language descriptor needs platforms: $name', async ({ platforms }) => {
    const config = withLanguages([{ adapter: 'fake-other-language', options: {} }])

    expect(await issuesOf(config, 'development', languagePackage(platformDescriptor(platforms)))).toEqual([{
      code: 'config/descriptor-invalid',
      path: 'languages.providers[0].adapter',
      message: `fake-other-language: ${PLATFORMS_REASON}`
    }])
  })

  it("CONFIG.LOADER-17: the manifest holds a language's platforms", async () => {
    const config = withLanguages([{ adapter: 'fake-other-language', options: {} }])
    const { root } = project({ config: configSource(config), ...languagePackage(platformDescriptor("platforms: ['second', 'first'], ")) })

    const manifest = await loadConfig({ root, mode: 'development', onWarning: silent })

    expect((manifest.adapters['fake-other-language'] as { platforms?: unknown }).platforms).toEqual(['second', 'first'])
  })
})
