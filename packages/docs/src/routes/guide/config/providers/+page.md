---
title: Providers
---

A **provider** is one configured instance of an adapter: which adapter, and its options. Every
service except authorization is served by providers, and a service may have several: two GCP
projects, a MinIO server beside S3, a Firestore database beside a Postgres one.

## Declaring a provider

Each service has a helper that builds a provider entry from an adapter's specifier and its options:

| Helper | Stanza |
| :--- | :--- |
| `storageProvider(adapter, options)` | `storage.providers` |
| `databaseProvider(adapter, options)` | `database.providers` |
| `authenticationProvider(adapter, options)` | `authentication.providers` |
| `secretsProvider(adapter, options)` | `secrets.providers` |
| `loggingProvider(adapter, options)` | `logging.providers` |
| `languageProvider(adapter, options)` | `languages.providers` |
| `deploymentTarget(adapter, options)` | `deployment.targets` |

```ts
import { storageProvider } from '@genoacms/config'
import type {} from '@genoacms/adapter-gcp/storage'

storageProvider('@genoacms/adapter-gcp/storage', { projectId: 'my-project' })
```

The specifier is a string: GenoaCMS loads the adapter, the config never imports it. The
`import type {}` line registers that adapter's options with TypeScript, so `options` is checked
against what the adapter accepts. Without it the options are accepted unchecked, and the loader still
validates them through the adapter when the config loads.

## Languages are a list

`languages.providers` has no names. It is a list, and each adapter declares its language:

```ts
languages: {
  providers: [
    languageProvider('@genoacms/language-adapter-ts', { target: 'es2020' })
  ]
}
```

A value that is not a list fails the load with `config/invalid-providers`. Two adapters for one
language fail it with `config/duplicate-language`.

## Names are keys

The providers of every other service are records, keyed by a name you choose. A record cannot hold one key twice, so provider
names are unique by construction:

```ts
storage: {
  providers: {
    gcs: storageProvider('@genoacms/adapter-gcp/storage', { projectId: 'my-project' }),
    archive: storageProvider('@genoacms/adapter-gcp/storage', { projectId: 'my-archive-project' })
  },
  buckets: {
    'my-project-cms': { provider: 'gcs' },
    'my-archive': { provider: 'archive' }
  },
  defaultBucket: 'my-project-cms'
}
```

Two providers of one adapter are two independent clients, each with its own options and credentials.
The name appears in log lines and error messages; nothing looks a provider up by it at runtime except
the resources bound to it.

## Binding resources to a provider

Buckets and databases name the provider that serves them, by key:

```ts
database: {
  providers: {
    firestore: databaseProvider('@genoacms/adapter-gcp/database', { projectId: 'my-project' })
  },
  databases: {
    content: { provider: 'firestore', collections }
  }
}
```

Inside `defineConfig`, a `provider` that names no key of the stanza's `providers` is a **type
error**. A config that skips the types fails to load instead, with `config/unknown-provider`. The same
holds for `deployment.default`, which must name a key of `deployment.targets`.

Authentication providers bind no resources: the login page offers them in key order, as
[services](/guide/config/services) describes.

## Labels

With several authentication providers, the login page lists them by name. The third argument of
`authenticationProvider` sets that name; without it, the provider's key is shown:

```ts
authentication: {
  cookieName: '__session',
  providers: {
    staff: authenticationProvider('@genoacms/adapter-gcp/authentication/identity-platform', { projectId: 'acme' }, { label: 'Company account' }),
    guests: authenticationProvider('@genoacms/authentication-adapter-array', { credentials: secret('GENOACMS_CREDENTIALS') }, { label: 'Guest' })
  }
}
```

A label is 1 to 64 characters on one line, without surrounding whitespace. Anything else fails the
load with `config/invalid-label`.

:::note[Check the adapter's options]
Each adapter documents its options in its package. The [example configs](/guide/config/examples)
show complete, checked options for the GCP, AWS, MinIO and Postgres adapters.
:::
