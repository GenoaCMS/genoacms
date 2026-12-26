/**
 * Type-level tests, checked by `tsc` (`pnpm run check`). A line after `@ts-expect-error` must fail to
 * compile; if it ever compiles, `tsc` reports the directive as unused and the check fails.
 */
import { defineConfig, storageProvider, secretsProvider, loggingProvider, databaseProvider, authenticationProvider, languageProvider, deploymentTarget, secret, inline } from '@genoacms/config'
import type { Secret, BootstrapSecret } from '@genoacms/contracts'

declare module '@genoacms/contracts' {
  interface StorageAdapters { 'a/storage': { projectId: string, credentials?: Secret<{ k: string }> } }
  interface SecretsAdapters { 'a/secrets': { credentials?: BootstrapSecret<{ k: string }> } }
  interface LoggingAdapters { 'a/logging': { projectId: string } }
}

const stanzas = {
  authentication: { cookieName: '__session', providers: { array: authenticationProvider('unregistered/auth', { anything: [1, 2] }) } },
  database: { providers: { db: databaseProvider('unregistered/db', {}) }, databases: { main: { provider: 'db' as const, collections: [] } } },
  languages: { providers: [languageProvider('unregistered/lang', {})] },
  authorization: {},
  security: {}
}

// Positive: registered adapters with references, an unregistered adapter with arbitrary options.
defineConfig({
  ...stanzas,
  secrets: { providers: { store: secretsProvider('a/secrets', {}) } },
  storage: {
    providers: { gcs: storageProvider('a/storage', { projectId: 'p', credentials: inline({ k: 'x' }) }) },
    buckets: { b: { provider: 'gcs' } },
    defaultBucket: 'b'
  },
  deployment: { targets: { local: deploymentTarget('unregistered/node', {}) }, default: 'local' }
})

// Negative: a bucket naming a provider that does not exist.
defineConfig({
  ...stanzas,
  secrets: { providers: { store: secretsProvider('a/secrets', {}) } },
  storage: {
    providers: { gcs: storageProvider('a/storage', { projectId: 'p' }) },
    // @ts-expect-error
    buckets: { b: { provider: 'typo' } },
    defaultBucket: 'b'
  }
})

// Negative: a bare object in a Secret field.
// @ts-expect-error
storageProvider('a/storage', { projectId: 'p', credentials: { k: 'x' } })

// Negative: secret() in the secrets provider (the bootstrap rule).
// @ts-expect-error
secretsProvider('a/secrets', { credentials: secret('K') })

// Negative: deployment.default naming a missing target.
defineConfig({
  ...stanzas,
  secrets: { providers: { store: secretsProvider('a/secrets', {}) } },
  storage: { providers: { gcs: storageProvider('a/storage', { projectId: 'p' }) }, buckets: { b: { provider: 'gcs' } }, defaultBucket: 'b' },
  // @ts-expect-error
  deployment: { targets: { local: deploymentTarget('unregistered/node', {}) }, default: 'nowhere' }
})

// Positive: an instance prefix for the secrets store (SECRETS.REFERENCE-9).
defineConfig({
  ...stanzas,
  secrets: { prefix: 'SHOP', providers: { store: secretsProvider('a/secrets', {}) } },
  storage: { providers: { gcs: storageProvider('a/storage', { projectId: 'p' }) }, buckets: { b: { provider: 'gcs' } }, defaultBucket: 'b' }
})

// Negative: a prefix that is not a string.
defineConfig({
  ...stanzas,
  // @ts-expect-error
  secrets: { prefix: 1, providers: { store: secretsProvider('a/secrets', {}) } },
  storage: { providers: { gcs: storageProvider('a/storage', { projectId: 'p' }) }, buckets: { b: { provider: 'gcs' } }, defaultBucket: 'b' }
})

// Positive: a logging provider (activity.md ACTIVITY.LOG-4).
defineConfig({
  ...stanzas,
  secrets: { providers: { store: secretsProvider('a/secrets', {}) } },
  storage: { providers: { gcs: storageProvider('a/storage', { projectId: 'p' }) }, buckets: { b: { provider: 'gcs' } }, defaultBucket: 'b' },
  logging: { providers: { audit: loggingProvider('unregistered/logging', { projectId: 'p' }) } }
})

// Negative: providers that are not a record.
defineConfig({
  ...stanzas,
  secrets: { providers: { store: secretsProvider('a/secrets', {}) } },
  storage: { providers: { gcs: storageProvider('a/storage', { projectId: 'p' }) }, buckets: { b: { provider: 'gcs' } }, defaultBucket: 'b' },
  // @ts-expect-error
  logging: { providers: 1 }
})

// CONFIG.FILE-4: a registered logging adapter takes its option type.
loggingProvider('a/logging', { projectId: 'p' })
// @ts-expect-error
loggingProvider('a/logging', { projectId: 1 })
// @ts-expect-error
loggingProvider('a/logging', {})

// CONFIG.FILE-3, CONFIG.FILE-4
authenticationProvider('unregistered/auth', {}, { label: 'Staff' })
// @ts-expect-error
authenticationProvider('unregistered/auth', {}, { label: 1 })
// @ts-expect-error
storageProvider('a/storage', { projectId: 'p' }, { label: 'Files' })

// CONFIG.FILE-3, CONFIG.LOADER-25
defineConfig({
  ...stanzas,
  authentication: { cookieName: '__session', providers: {}, passkeys: { origin: 'https://cms.example.com', label: 'Security key' } },
  secrets: { providers: { store: secretsProvider('a/secrets', {}) } },
  storage: { providers: { gcs: storageProvider('a/storage', { projectId: 'p' }) }, buckets: { b: { provider: 'gcs' } }, defaultBucket: 'b' }
})

// CONFIG.LOADER-25
defineConfig({
  ...stanzas,
  authentication: {
    cookieName: '__session',
    providers: {},
    // @ts-expect-error
    passkeys: { label: 'Security key' }
  },
  secrets: { providers: { store: secretsProvider('a/secrets', {}) } },
  storage: { providers: { gcs: storageProvider('a/storage', { projectId: 'p' }) }, buckets: { b: { provider: 'gcs' } }, defaultBucket: 'b' }
})

// CONFIG.FILE-3: languages are a list
defineConfig({
  ...stanzas,
  languages: { providers: [languageProvider('unregistered/lang', {}), languageProvider('unregistered/other-lang', {})] },
  secrets: { providers: { store: secretsProvider('a/secrets', {}) } },
  storage: { providers: { gcs: storageProvider('a/storage', { projectId: 'p' }) }, buckets: { b: { provider: 'gcs' } }, defaultBucket: 'b' }
})

// Negative: the record of languages
defineConfig({
  ...stanzas,
  // @ts-expect-error
  languages: { providers: { typescript: languageProvider('unregistered/lang', {}) } },
  secrets: { providers: { store: secretsProvider('a/secrets', {}) } },
  storage: { providers: { gcs: storageProvider('a/storage', { projectId: 'p' }) }, buckets: { b: { provider: 'gcs' } }, defaultBucket: 'b' }
})
