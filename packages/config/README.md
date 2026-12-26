# `@genoacms/config`

GenoaCMS configuration.

- `@genoacms/config`: what a config file imports. `defineConfig`, the per-service provider helpers, `secret()`, `env()` and `inline()`.
- `@genoacms/config/load`: `loadConfig()`. It evaluates a config file, loads each adapter's SDK-free descriptor from the project, applies the loader rules, and returns a JSON **manifest** that every later phase reads instead of the file. Also `resolveKitTarget()`, which gives the Vite config the target's SvelteKit adapter and origin, and `readGenoaEnvironment()`.
- `@genoacms/config/host`: `createHost()`, which constructs providers from a manifest on first use, resolving their secret references just before.
- `@genoacms/config/vite`: the `genoa()` plugin, which serves the runtime manifest as `virtual:genoa/manifest` (types: `@genoacms/config/client`).
- `@genoacms/config/build`: `createRuntimePackage()`, which writes a build artifact's `package.json` from what its server output imports.

The CLI passes six facts into Vite and SvelteKit: `GENOA_PROJECT` (absolute project root),
`GENOA_CONFIG` (absolute config file, optional), `GENOA_TARGET` (deployment target), `GENOA_MODE`
(`development` or `production`), `GENOA_NO_INLINE` (`1` to refuse `inline()` values in a
production build, optional) and `GENOA_SILENT_INLINE` (`1` to suppress duplicate `config/inline`
warnings in Vite and SvelteKit build workers, optional).

## A config file

A config file is a module that must **evaluate to data**. It may import helpers, collection files and
JSON. It never imports an adapter: adapters are named by their descriptor specifier.

```ts
// genoa.config.ts
import { defineConfig, storageProvider, secretsProvider, authenticationProvider, databaseProvider, languageProvider, deploymentTarget, secret, inline } from '@genoacms/config'
import type {} from '@genoacms/adapter-gcp/storage'   // registers the adapter's option types; erased at runtime
import serviceAccount from './serviceAccount.json' with { type: 'json' }
import { collections } from './genoa/collections.js'

export default defineConfig({
  authentication: { cookieName: '__session', providers: { array: authenticationProvider('@genoacms/authentication-adapter-array', { credentials: secret('GENOACMS_ADMIN_CREDENTIALS') }) } },
  secrets: { providers: { local: secretsProvider('@genoacms/adapter-secrets-env', {}) } },
  storage: {
    providers: { gcs: storageProvider('@genoacms/adapter-gcp/storage', { projectId: 'my-project', credentials: inline(serviceAccount) }) },
    buckets: { content: { provider: 'gcs' } },
    defaultBucket: 'content'
  },
  database: { providers: { firestore: databaseProvider('@genoacms/adapter-gcp/database', { projectId: 'my-project' }) }, databases: { main: { provider: 'firestore', collections } } },
  languages: { providers: [languageProvider('@genoacms/language-adapter-ts', {})] },
  deployment: { targets: { local: deploymentTarget('@genoacms/adapter-node', {}) } },
  authorization: { roles: { Administrator: [{ permission: '*', resource: '*' }] } },
  security: {}
})
```

## Credentials

| Where | `secret()` | `env()` | `inline()` | bare value |
| :-- | :-- | :-- | :-- | :-- |
| a credential field of a storage, database, authentication or language provider | yes | yes | yes; a production build warns | refused |
| a credential field of a deployment target | yes, resolved on the operator's machine | yes | yes; never enters the build | refused |
| a credential field of the secrets provider | **refused**: nothing exists yet to resolve it | yes | yes; a production build warns | refused |
| any other field | refused | refused | refused | yes |

## Loading

```ts
import { loadConfig } from '@genoacms/config/load'

const manifest = await loadConfig({ root: process.cwd(), mode: 'production' })
```

`loadConfig` rejects with a `ConfigError` listing every problem at once. Each issue has a stable `code`
and a config `path`, and never includes an option's value. A `languages` stanza without a
provider, for instance, is `config/missing-providers`.

`languages.providers` is a list. Each language adapter declares its language, so you do not name it.
A value that is not a list is `config/invalid-providers`. Two adapters for one language are
`config/duplicate-language`.

An `authentication` provider may carry a label, which the login page lists it by:
`authenticationProvider(adapter, options, { label: 'Company account' })`.

`authentication.passkeys: { origin: 'https://cms.example.com' }` lets GenoaCMS keep people's passkeys
itself. `authentication.providers` may then be `{}`.

See [`docs/architecture/configuration.md`](../../docs/architecture/configuration.md).
