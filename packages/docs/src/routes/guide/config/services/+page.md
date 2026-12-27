---
title: Services
---

A config has one stanza per service, plus `authorization` and `security`, which configure GenoaCMS
itself. Every stanza except `deployment` is required. The [example configs](/guide/config/examples)
show each of them filled in.

## Authentication

Checks that users are who they claim to be. GenoaCMS keeps the session itself, as signed tokens in
one cookie; see [identity and sessions](/guide/sessions).

```ts
authentication: {
  providers: Record<string, AuthenticationProvider>
  cookieName: string
}
```

Several providers can serve one instance — an identity platform for editors and a fixed list for a
break-glass administrator, for example. The login page offers them in key order, and the user
[chooses one](/guide/sessions#Choosing-how-to-sign-in). With several, give each a
[label](/guide/config/providers#Labels) the users recognize.

:::info[Ensure cookie name is valid]
Some cloud hosting services strip cookies from requests and allow only specific ones. To avoid
breaking auth, set the cookie name to a value that is not stripped.

On **Firebase Hosting** and behind **Google Cloud CDN**, only a cookie named `__session` reaches the
backend:

```ts
authentication: {
    cookieName: '__session'
}
```

Getting this wrong does not fail loudly. Sign-in works, and then every renewal is dropped, so users
are signed out roughly every `accessTokenMinutes` with nothing in the logs to explain it.

GenoaCMS keeps the whole session — access token, refresh token, and the family it belongs to — in
this **one** cookie, so a host that forwards a single cookie is enough. It stays well inside the
4096-byte limit.
:::

:::note[There is no session secret to configure]
Session tokens are signed with a key derived from the root signing seed, so nothing stores or
configures it. Rotating the root therefore signs everyone out — which is intended, since the root is
rotated when it may have been exposed.
:::

:::note[Authorization is not a service]
Authorization used to be a service with cloud adapters, on the assumption that a deployment could
inherit access control from its cloud platform's IAM. It has been removed. Cloud IAM can grant
"read bucket X"; it cannot express which collections or which fields a principal may reach, it
would require a cloud identity for every copywriter and translator, and permissions such as
`compositions:publish` have no meaning outside GenoaCMS.

Authentication is federated because *"who are you?"* is a standardized question. Authorization
answers *"what may you do in this application?"*, so it is a core module of GenoaCMS with no
adapters and no configuration stanza.
:::

## Database

The databases GenoaCMS edits, and the collections in each.

```ts
database: {
  providers: Record<string, DatabaseProvider>
  databases: Record<string, { provider: string, collections: CollectionReference[] }>
}
```

Each database names its provider by key. Collections describe data that **already exists** in your
database, so GenoaCMS can edit it in place: `genoa init` puts them in `genoa.config/collections.ts`,
which every config imports.

```ts
import type { CollectionReference } from '@genoacms/contracts/database'
import { storageResource } from '@genoacms/contracts/schemas'

export const collections: CollectionReference[] = [
  {
    name: 'authors',
    primaryKey: { key: 'id', schema: { type: 'string' } },
    schema: {
      type: 'object',
      properties: {
        id: { type: 'string', format: 'uuid' },
        name: { type: 'string' },
        photo: storageResource
      }
    }
  }
]
```

- `name` is the collection's or table's name in the database.
- `primaryKey.key` is the field that identifies a document, and `primaryKey.schema` its type. The AWS adapter accepts only string keys.
- `schema` is a [JSON Schema](https://json-schema.org/) object describing a document; the contract types it as `JsonSchema`.
- `uiSchema`, optional, tells the CMS how to show each field and whether it can be searched, keyed by field name: `{ body: { showPreview: false } }` leaves `body` out of the collection listing, and `{ title: { searchable: true } }` lets users [search](#Search) by `title`.

`@genoacms/contracts/schemas` adds fields that point outside the document: `storageResource` and
`nullableStorageResource` for an object in a bucket, and `reference({ collection })` for a document
of another collection.
A reference records its target collection in the `x-reference` keyword, leaving `description` free for
documenting the field; a schema written by hand sets `title: 'reference'` and `'x-reference': '<collection>'`.

:::note[Composed key]
Composed keys are not supported.
:::

### Search

The listing of a collection has one input for each field you mark as searchable, and one for the
document id. The first text field in the schema gets the search box. An `enum` or a boolean is a button
that searches as soon as an option is picked, and the other fields and the document id are under `More`.
The database runs the search over the whole collection, and the listing shows the
matches 50 at a time.

```ts
{
  name: 'posts',
  primaryKey: { key: 'id', schema: { type: 'string' } },
  schema: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      status: { type: 'string', enum: ['draft', 'published'] },
      body: { type: 'string', format: 'markdown' }
    }
  },
  uiSchema: {
    title: { searchable: true },
    status: { searchable: true }
  }
}
```

| Field | Searched by |
| :-- | :-- |
| A string, also of the `text` or `markdown` format | Text, matched as the database can (below) |
| A string of the `uuid` format, an `enum`, a number or a boolean | The equal value |
| The key field | The equal value. It is always searchable, and marking it changes nothing |
| Anything else, such as a list, an object, a file or a reference | Not searchable |

Marking a field that cannot be searched, or a name that is no field of the schema, makes the whole
collection unavailable, not only its search. It fails with
`collection/unsearchable-field: <collection>.<field>`, and a configured collection fails
`genoa build` with it.

A user sees an input only for a field they may read. The search is part of the address, so reloading
the page, going back and sharing a link keep it. The searched text therefore appears in your web
server's access log.

How a text matches depends on the database, and the input says it:

| Database | A text matches | Case | Cost and indexes |
| :-- | :-- | :-- | :-- |
| Firestore | The start of the value | Significant | Reads the matches only. A text searched together with another field, other than the document id, needs a composite index |
| DynamoDB | Any part of the value | Significant | Reads the table until the page is full. No index |
| PostgreSQL | Any part of the value | Ignored | Reads the table, unless the column has a `pg_trgm` index |

On Firestore, `hel` does not find `Hello`, and results are ordered by the searched field.

When a search needs an index the database lacks, the listing shows a message with a reference instead
of the results. The server log holds the database's own error under that reference; on Firestore it
contains the link that creates the index.

:::caution[Long fields on Firestore]
Firestore indexes at most 1500 bytes of a field, and a search on longer values may miss documents.
Do not mark long `text` or `markdown` fields as searchable there.
:::

## Storage

The buckets GenoaCMS reads and writes, one of which holds its own data.

```ts
storage: {
  providers: Record<string, StorageProvider>
  buckets: Record<string, { provider: string }>
  defaultBucket: string
  pathDelimiter?: string   // default '|->'
}
```

Each key of `buckets` is the name of a bucket that already exists, bound to the provider that serves
it. `defaultBucket` names the bucket where GenoaCMS keeps its own data under `.genoacms/` — see
[what GenoaCMS stores](/guide/storage-layout). `pathDelimiter` separates path segments in the storage
browser's URLs.

:::caution[Default bucket should be private]
The default bucket holds authorization data and signed documents. Keep it private, and put public
assets in a second bucket.
:::

## Secrets

Holds what must live neither in the bucket nor in the config: GenoaCMS's signing seeds, and every
credential a config refers to with `secret()`.

```ts
secrets: {
  providers: Record<string, SecretsProvider>   // exactly one
}
```

:::caution[Exactly one provider]
Only one secret store may be configured. A secret store is a single authority: with two, a write has
no defensible target, and a key present in one but not the other would make behavior depend on
lookup order.
:::

:::warning[The local store is for development]
`@genoacms/adapter-secrets-env` keeps secrets in plaintext in `.genoacms/secrets.env`, and a
production build refuses it. Use a secret manager in production; the contract is identical, so only
the configuration changes. How a config refers to a secret is under [secrets](/guide/config/secrets).
:::

### What GenoaCMS stores here

| Key | Purpose |
| :--- | :--- |
| `GENOACMS_ROOT_KEY_SEED` | The root signing key. See below. |
| `GENOACMS_SUBORDINATE_KEY_SEED_…` | One per signing key, named by its key id. |
| `GENOACMS_KEY_REGISTRY_SEQUENCE` | Guards against an old key manifest being restored. A consumer with a server may read it and pass it to the SDK as `minimumRegistrySequence`. Its value is a non-negative integer in decimal, with no leading zeros. |
| `GENOACMS_SECURITY_POLICY_SEQUENCE` | Guards against an old security policy being restored. A policy below it is treated as damaged: sign-in runs on the strictest token lifetimes and publishing is refused until an administrator saves the policy on *Configuration → Security*. |
| `GENOACMS_PASSKEYS_SEQUENCE` | Only with [passkeys](/guide/passkeys). Guards against an old passkey document being restored. A document below it is damaged: nobody signs in with a passkey until `genoa passkey-reset` replaces it. |

GenoaCMS creates all of these itself. Nothing here has to be set by hand.

:::note[Subordinate seeds accumulate]
Keys rotate on an interval, so a new `GENOACMS_SUBORDINATE_KEY_SEED_…` appears each time. A seed is
only needed to *sign*, so seeds for superseded keys can be removed — the public key stays in
`.genoacms/keys/public/{keyId}.json`, and everything that key signed keeps verifying. Removing the seed of
the **current** key breaks signing until the next rotation, so check
[`keys/public.json`](/guide/storage-layout) for which key is current before pruning.
:::

### The root signing key

On first start GenoaCMS generates a **root trust anchor** — the key at the top of its signing chain
— and stores its seed as `GENOACMS_ROOT_KEY_SEED`. A line naming the new key's id is written to the
log when this happens:

```text
[genoacms:signing] generated a new root trust anchor, keyId 9f2c41ab8d7e0355.
```

Only the seed is stored; the keypair is derived from it at startup. That keeps one short value in
the secret manager rather than a multi-kilobyte key, and holding the seed is equivalent to holding
the key, so nothing is given away by storing the smaller thing.

:::caution[Back up the seed, and treat it as the key]
Losing `GENOACMS_ROOT_KEY_SEED` means losing the trust anchor. GenoaCMS would generate a new one on
the next start, and every consumer holding the old public key would then reject everything this
instance signs — recoverable only by redeploying those consumers.

Anyone who can read the seed can sign as your instance. It belongs in a secret manager with the same
care as a production database credential, never in the repository.
:::

:::note[Starting several instances at once is safe]
Instances that start together do not each generate a key. Creation is an atomic claim: exactly one
wins, and the others wait briefly and adopt its key. An instance that cannot obtain a value fails to
start rather than inventing its own — which would leave two instances signing with keys that
disagree, invisible until a consumer rejected a legitimate artifact.

If startup reports that a key was claimed but never given a value, an earlier instance died part-way
through first-time setup. Delete the key from the secret store so it can be created again.
:::

To provision the key yourself instead of letting it be generated — for a multi-region deployment, or
to keep the anchor under existing key management — write the seed to the secret store before first
start. GenoaCMS generates one only when none is present.

## Logging

Where GenoaCMS writes durable records of what happened, starting with the activity record: who
changed what, and when, signed so that an exported record can be verified offline.

```ts
logging?: {
  providers: Record<string, LoggingProvider>   // exactly one
}
```

```ts
import { loggingProvider } from '@genoacms/config'

logging: {
  providers: {
    cloud: loggingProvider('@genoacms/adapter-gcp/logging', { projectId: 'my-project' })
  }
}
```

:::caution[Exactly one provider]
Only one logging provider may be configured; with two, the config does not load and reports
`config/logging-provider-count`. Without the stanza, GenoaCMS records nothing.
:::

:::note[Not for console output]
`logging` holds awaited, structured event records, each one written before the request that caused
it completes. What GenoaCMS prints to stdout and stderr, warnings included, is not routed through it:
your platform collects that as it does for any process.
:::

GenoaCMS never reads these records back, and never deletes them. How long they are kept is set on
the provider's side.

### Google Cloud Logging

`@genoacms/adapter-gcp/logging` writes each record as one entry of one log in the project.

| Option | Purpose |
| :--- | :--- |
| `projectId` | Required. The project that holds the log. |
| `credentials` | A service account key, as `secret()`. Without it, Application Default Credentials. |
| `logName` | The log's name, `genoacms` when absent: 1 to 512 letters, digits, `_`, `-`, `.` and `/`. |

The record's `payload` becomes the entry's `jsonPayload`, its `category` the label
`genoacms_category`, and each of its labels a label `genoacms_<key>`. Filter in the Logs Explorer
with `labels.genoacms_category="activity"`, and route the log to a log bucket of your own for a
retention or lock other than `_Default`'s. The runtime identity needs `roles/logging.logWriter`.

### AWS CloudWatch Logs

`@genoacms/adapter-aws/logging` writes each record as one log event, the record as JSON, in a log
group you create. Each instance writes to a stream of its own, named `YYYY/MM/DD/<uuid>` by the day
it started.

| Option | Purpose |
| :--- | :--- |
| `region` | Required. |
| `credentials` | `{ accessKeyId, secretAccessKey }`, as `secret()`. Without it, the SDK's default credential chain. |
| `logGroup` | Required. The log group, which must exist: 1 to 512 letters, digits, `.`, `-`, `_`, `/` and `#`. |
| `retentionDays` | Applied only to a log group without retention; one of the periods CloudWatch Logs accepts. |

The runtime identity needs `logs:CreateLogStream` and `logs:PutLogEvents` on the group, and, when
`retentionDays` is set, `logs:DescribeLogGroups` and `logs:PutRetentionPolicy`.

:::warning[`retentionDays` can shorten a retention]
A retention set on the group always wins: GenoaCMS sets one only on a group that has none. The
permission it needs for that, though, would also let it shorten a retention set later. Leave
`retentionDays` out and set the retention on the group yourself when that matters.
:::

## Languages

The languages components may be authored in, as a list with one adapter for each language.

```ts
languages: {
  providers: LanguageProvider[]
}
```

```ts
languages: {
  providers: [
    languageProvider('@genoacms/language-adapter-ts', { target: 'es2020' })
  ]
}
```

Each adapter declares its language, so the config does not name it. A component records its language,
and GenoaCMS finds the adapter by it, so several languages can coexist. See
[adding a language](/guide/language-adapters).

## Deployment

Where `genoa build` and `genoa deploy` send GenoaCMS.

```ts
deployment?: {
  targets: Record<string, DeploymentTarget>
  default?: string
}
```

A target is an adapter that knows how to build for and publish to one platform. `genoa deploy gcp`
picks the target by key; without one it takes `default`, else the first key. A config used only by
`genoa dev` may leave the stanza out; a build requires it.

A target's options — credentials included — are read only on the machine running `genoa deploy`.
They never enter the build.

## Authorization and security

Neither is a service: they configure GenoaCMS itself.

```ts
authorization: {
  roles?: Record<string, Grant[]>
  assignments?: Record<string, string[]>
  lockRoles?: boolean
}

security: {
  accessTokenMinutes?: number           // default 15
  refreshTokenDays?: number             // default 14
  grantCacheSeconds?: number            // default 30
  subordinateKeyRotationDays?: number   // default 90
  maxFuel?: number                      // default 1 000 000
  maxDepth?: number                     // default 100
  maxAllocation?: number                // default 10 000 000
  fetchOrigins?: string[]               // default [], which permits nothing
}
```

`maxFuel`, `maxDepth` and `maxAllocation` are the ceilings a dynamic component runs under: loop
iterations and recursive branches per render, call depth, and elements and bytes allocated per render.
They are compiled into each published component and covered by its signature, so a consumer may run
below them but never above. `fetchOrigins` lists the origins — scheme, host and optional port — a
dynamic component's data bridge may reach.

Two stanzas rather than one, because they behave oppositely: everything in `authorization` is
**authority**, re-read on every resolution, while everything in `security` is a **seed** consumed
once at first start.

`roles` declares roles by name; `assignments` maps a principal key to the roles it holds: `<provider>:<subject>` for a person, with the
key of an authentication provider and the provider-issued identifier from it (never an email address),
and `agent:<name>` for an agent. Every role named must be declared in `roles`.

A new instance needs at least one assignment, or nobody can administer it:

```ts
authorization: {
  roles: {
    Administrator: [{ permission: '*', resource: '*' }]
  },
  assignments: {
    '<provider>:<subject-of-your-first-administrator>': ['Administrator']
  }
}
```

:::caution[Declarations are authoritative and immutable]
What `genoa.config` declares cannot be changed through the CMS. Editing or deleting a declared role
or assignment at runtime is **refused**, not silently reverted later.

Both are resolved **without reading storage**, so they still apply on an instance whose stored
authorization data is missing or cannot be trusted — which is what makes them the way back in.

Removing a declaration removes it from the instance. Deleting a line here revokes the access it
granted; it does not leave an editable copy behind.
:::

Runtime administration remains free to create roles and assignments that `genoa.config` does not
name. Set `authorization.lockRoles` to `true` to disable runtime administration entirely, for an
instance whose authorization should be fixed at deployment — it sits beside the declarations because
it governs exactly them.

`security.subordinateKeyRotationDays` sets how long a signing key stays current — see
[key rotation](/guide/cli).

:::note[These are seed values, not the live ones]
The `security` stanza supplies the values a new instance starts from. They are then held in a signed document
in the bucket ([`security/policy.json`](/guide/storage-layout)), which is what a running instance
reads and what an administrator changes at runtime.

Editing `genoa.config` afterwards therefore has no effect on an instance that has already started.
:::

## When a config does not load

The loader reports every problem at once, each with the path of the offending field, under
`config/invalid`. Each problem has one of these codes:

| Code | Raised when |
| :--- | :--- |
| `config/not-found` | no config file exists where it was looked for |
| `config/evaluation-failed` | the file throws while it is evaluated, or imports something missing |
| `config/not-an-object` | the default export is not a plain object |
| `config/missing-stanza` | a required stanza is absent or not an object |
| `config/missing-providers` | `authentication.providers` or `languages.providers` holds no provider |
| `config/invalid-providers` | `languages.providers` is not a list |
| `config/duplicate-language` | two adapters in `languages.providers` are for one language |
| `config/invalid-provider-entry` | a provider entry is not `{ adapter, options }`; use the helpers |
| `config/descriptor-not-found` | the adapter specifier cannot be loaded; is the package installed? |
| `config/descriptor-invalid` | the module at the specifier is not an adapter descriptor |
| `config/kind-mismatch` | an adapter is used in the wrong stanza, such as a storage adapter under `database` |
| `config/invalid-options` | the adapter's own validation refused the options; the message gives its reason |
| `config/not-serializable` | an option holds something that is not data, such as a function or a class instance |
| `config/bare-secret` | a credential option holds a plain value; wrap it in `secret()`, `env()` or `inline()` |
| `config/misplaced-reference` | a reference sits in an option the adapter does not declare as a credential |
| `config/bootstrap-secret` | the secrets provider's own options use `secret()` |
| `config/invalid-secret-key` | a `secret()` key does not match `[A-Za-z_][A-Za-z0-9_]*` |
| `config/secrets-provider-count` | `secrets.providers` holds no provider, or more than one |
| `config/unknown-provider` | a bucket, database or `deployment.default` names a key that does not exist |
| `config/unknown-bucket` | `defaultBucket` is not a key of `buckets` |
| `config/integer-key` | a provider, bucket or database key is an integer, which JavaScript reorders |
| `config/development-only` | a production build uses a development-only adapter |
| `config/inline` | a warning, in production: an `inline()` value is written into the build |
| `config/inline-forbidden` | `--no-inline` was given and the config uses `inline()` |

At build time, `config/unknown-target` means the target named on the command line is not a key of
`deployment.targets`, and `config/no-deployment-target` that a target was requested from a config
that declares none.
