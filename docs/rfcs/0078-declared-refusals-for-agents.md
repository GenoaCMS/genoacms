---
type: rfc
number: 78
title: Agents get declared refusals, and a reference for every other failure
status: auditing
commits: [f6a52ad3, a16ed32d]
audit: []
depends: [39, 41, 77]
architecture: [architecture/agent-access.md]
changes: [AGENT.ENDPOINT-4 breaking, AGENT.TOOL-8 compatible, AGENT.TOOL-18 breaking, AGENT.TOOL-24 compatible, AGENT.TOOL-30 breaking]
commit-subject: "feat(core): agents get declared refusals and a reference for other failures (RFC-0078)"
---

# RFC-0078: Agents get declared refusals, and a reference for every other failure

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

When a store or a service fails, an MCP agent gets that service's own text (AGENT.F-8). It can name buckets,
accounts, internal files and secrets, and it ends up in the conversation with the AI provider. Many of
these failures are not even logged (AGENT.F-9). The screens show a reference only.

After this RFC an agent gets the full text of a refusal only when core lists that refusal. For
everything else it gets a message of core's own, which points to the likely cause, and a reference to the
server log. A page that does not
exist is reported as such by every page tool (AGENT.F-10). The reason a security policy is damaged, which can
quote a secret (AGENT.F-12), stays in the log.

```text
Storage refuses access while a page is saved:
  Before: storage/access-denied: my-bucket/.genoacms/pages/entries/home          (not logged)
  After:  storage/access-denied: The storage service refused access. Ask an administrator to check the
          storage permissions. Reference: 3f2a6c1e-…

The database connection drops:
  Before: tools/failed: connect ECONNREFUSED 10.0.0.5:5432
  After:  tools/failed: The database could not be reached. It may be a short outage. A change may have
          been made all the same, so read the object again before you repeat it. Reference: 3f2a6c1e-…

A secret of the config is missing:
  Before: secrets/missing: database.providers.main.password points at 'db-password', which …   (not logged)
  After:  tools/failed: A service of the CMS is misconfigured, or a secret it needs cannot be read. An
          administrator has to check the configuration. Reference: 3f2a6c1e-…

An agent edits a page that does not exist:
  Before: storage/not-found: my-bucket/.genoacms/pages/entries/absent
  After:  pages/no-such-page: absent

A stale save (unchanged):
          conflict/modified-since: page home has changed since version 12; read it again.
```

## Specification

This RFC implements AGENT.U-20 for every failure left after RFC-0077, AGENT.U-21, AGENT.D-9 and AGENT.D-10.

### Decisions

| Decision | Reason | Cost |
| :-- | :-- | :-- |
| Core lists the refusals, and anything else is an unexpected failure | The form of a text says nothing about who wrote it. A forgotten entry then says too little, never too much | A new refusal has to be added to the list |
| The message points to the likely cause | The agent and its user can tell an outage from a wrong setup or a defect, and who has to act | It is a likely cause, not a certain one |
| The hint comes from the service called and the kind of error, never from the store's text | That text can name accounts, buckets and secrets | A document the database refuses and a database that is down can get the same hint |
| A damaged security policy is an unexpected failure with a message of its own | The agent cannot repair it, and the reason can quote the value of a secret (AGENT.F-12) | The reason is in the log only |
| The advice says that a change may have been made | An answer can be lost after the write. Repeating `create_document` would then create a second document | It also stands in the answer of a tool that only reads |
| The log line names the tool | The error alone does not say what the agent was doing | One more line for each failure |

### `architecture/agent-access.md`

#### AGENT.ENDPOINT-4 · Tool results

The last two rows of the table of answers become:

| Case | Answer |
| :-- | :-- |
| a refusal, listed below | a result with `isError: true` and one text content, the error's message |
| any other error, an unexpected failure | a result with `isError: true` and the text `<message> Reference: <errorId>` |

An error is a refusal only when it is one of these itself, whatever its message looks like. An error that
a refusal caused is not one:

| Refusal | Its message |
| :-- | :-- |
| a permission denial | `permission-denied: …` |
| a conflict, or an object read without a version | `conflict/modified-since: …`, `storage/unversioned: …` |
| a component tool's refusal | as the statements of the component tools name it, for example AGENT.TOOL-4 (describing a component) |
| a page tool's refusal | as the statements of the page tools name it, for example AGENT.TOOL-10 (adding a node) |
| a document that is invalid or missing, a field the agent may not read, a collection that does not exist | `documents/invalid: …`, `documents/not-found: …`, `documents/unreadable-field: …`, `collection/not-found: …` |
| what the database contract refuses before any request | `database/invalid-query: …`, `database/key-immutable: …`, `database/unsupported-value: …` |
| a storage tool's refusal | as the statements of the storage tools name it, for example AGENT.TOOL-26 (uploading an object), and `storage/internal-read-only: …` |

The `<message>` of an unexpected failure. The first row that fits the error, or one of its causes, applies:

| Failure | `<message>` |
| :-- | :-- |
| a query the store cannot serve (CONTRACT.DATABASE-11) | `database/unsupported-query: The database needs an index for this query.` |
| the storage service refused access (CONTRACT.STORAGE-17) | `storage/access-denied: The storage service refused access. Ask an administrator to check the storage permissions.` |
| a collection's definition does not verify (COLLECTIONS.CATALOG-7) | `collection/unverifiable: The signature of the collection's definition could not be verified. An administrator has to sign it again.` |
| a collection's definition marks a field that cannot be searched (COLLECTIONS.CATALOG-4) | `collection/unsearchable-field: The collection's definition marks a field that cannot be searched. A developer has to correct it.` |
| the security policy is damaged (SIGNING.POLICY-3) | `security-policy/damaged: The security policy is damaged. An administrator has to rewrite it on /configuration/security.` |
| a provider cannot be constructed, for whatever reason, or a secret it needs cannot be read (HOST.SERVICE-3) | `tools/failed: A service of the CMS is misconfigured, or a secret it needs cannot be read. An administrator has to check the configuration.` |
| the current signing key, its seed or the key registry cannot be used (`signing.md`) | `tools/failed: The signing keys of the CMS cannot be used. An administrator has to check them.` |
| storage, the database or the secret store could not be reached | `tools/failed: The <service> could not be reached. It may be a short outage. <advice>` |
| storage failed otherwise | `tools/failed: The storage service did not complete the request. It may be unavailable or overloaded. <advice>` |
| the database failed otherwise | `tools/failed: The database did not complete the request. It may be unavailable, or it may refuse the data or the query. <advice>` |
| the secret store failed otherwise | `tools/failed: The secret store did not complete the request. It may be unavailable, or it may refuse access. An administrator has to check it.` |
| any other | `tools/failed: An unexpected error occurred. The server log holds the cause.` |

| Part | What it is |
| :-- | :-- |
| `<service>` | `storage service`, `database` or `secret store` |
| `<advice>` | `A change may have been made all the same, so read the object again before you repeat it.` |

A service could not be reached when the error, or one of its causes, is a `TimeoutError` or has a
network code of Node or of its `fetch`, such as `ECONNREFUSED` or `UND_ERR_CONNECT_TIMEOUT`.

`errorId` is a new UUID for each failure. The log gets the line `[genoacms:mcp] [<errorId>] <tool> failed`,
then the error and each of its causes as SHELL.PAGE-2 (error page and correlation ID) logs an unexpected error.
The answer holds nothing else of the error. A refusal is not logged as a failure.

#### AGENT.TOOL-8 · Reading pages

In this and every other tool that takes the name of an existing page, an unknown page fails with
`pages/no-such-page: <name>`. `build_page` fails the same way when the page links to a page that does not
exist, `<name>` being the missing one.

#### AGENT.TOOL-18 · Reading collections

A collection whose definition does not verify (COLLECTIONS.CATALOG-7), or marks a field that cannot be searched (COLLECTIONS.CATALOG-4),
is an unexpected failure with a message of its own (AGENT.ENDPOINT-4).

```text
Before: collection/unverifiable: the definition of 'posts' did not verify (<reason>)
After:  collection/unverifiable: The signature of the collection's definition could not be verified. An
        administrator has to sign it again. Reference: 3f2a6c1e-…
```

#### AGENT.TOOL-24 · Reading buckets and directories

In this and every other storage tool, a bucket the config lacks fails with `bucket/not-found: <bucket>`,
after the permission check. This is today's behavior, stated so that it stays a refusal.

#### AGENT.TOOL-30 · The webhook URLs

It fails with COMPONENTS.COMPOSITION-18's reasons as its error messages, except that a damaged security policy is an
unexpected failure (AGENT.ENDPOINT-4).

### New scenario

**AGENT.J-3b. The storage service fails while an agent changes a page.** AGENT.ENDPOINT-4.

```mermaid
sequenceDiagram
  actor G as AI agent
  participant C as Core
  participant S as Storage
  participant L as Server log
  rect rgba(26,127,55,0.15)
  G->>C: set_values with version (AGENT.TOOL-11)
  C->>S: write the page
  S-->>C: an error naming the bucket and the account
  C->>L: the whole error under a new reference (AGENT.ENDPOINT-4)
  C-->>G: a message naming the storage service as the likely cause, and the reference (AGENT.ENDPOINT-4)
  end
```

## Non-goals

- The `reason` of a failed webhook in the answer of `build_page` (AGENT.F-11). The screens show the same text, so it is a change of WEBHOOKS.DELIVERY-1 (delivering an event).
- The screens that still show an error's raw text.
- An error of the database contract for a document the store refuses, such as a value taken twice in a unique column. It would turn that hint into a refusal, and it changes every database adapter.
- What the activity log records of a failed change (ACTIVITY.RECORD-2). It keeps the error's own code.

## Critique

**Pros**
- What a store says no longer leaves the server through a tool's error.
- Every unexpected failure is logged with its stack and causes, and the reference finds it.
- The answer says whether to wait, to ask an administrator or a developer, or to look for a defect.
- An agent that names a wrong page learns exactly that, from every page tool.

**Cons & trade-offs**
- An agent learns the likely cause only. For the exact one a person has to read the log.
- Local development gets less convenient for the same reason: the cause is in the terminal, not in the agent's answer.
- A client that matched the text after `tools/failed:` or `collection/unverifiable:` stops matching.
- Every call of a storage, database or secrets adapter goes through one more function, which notes the service.

**Blindspots & missed edge cases**
- An adapter from outside this repository that throws its own refusals now gives agents a reference for each.
- The list trusts the messages of listed errors. `components/…` messages of a language adapter quote the agent's own code and are passed on.
- Secret Manager reports an outage with codes of its own, as Firestore does. The hint for the secret store then names both an outage and refused access.
- A broken language adapter that returns no code is still a refusal (COMPONENTS.PUBLICATION-3). Its text is core's own, but nothing is logged.
- An agent may repeat a failing call. Each repetition logs a full stack.
- For a value taken twice in a unique column of Postgres the hint names two causes, and only one is right.
- Firestore reports an outage with codes of its own. The agent then gets the general hint for the database.
- An object whose stream breaks while it is read, or whose stored JSON is damaged, gets the general message.
- An error thrown while the endpoint resolves the agent's grants does not reach the tools. It is answered as any failed request is (SHELL.PAGE-2).

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

### Refusals (`packages/core/src/lib/script/mcp/refusals.ts`, new)

```ts
/** A refusal a tool raises itself (AGENT.ENDPOINT-4). `message` starts with `code`. */
class ToolRefusal extends Error {
  readonly code: string
  constructor (code: string, message: string)   // name: 'ToolRefusal'
}

const REFUSAL_CLASSES = [
  ToolRefusal, PermissionDeniedError, ConflictError, UnversionedError,
  NoSuchComponentError, ComponentDiffError, ComponentCodeError, ComponentInUseError,
  DuplicateAttributeNameError, ReservedAttributeNameError, PropNameError, PublicationPayloadError,
  PageEditError, DocumentValidationError, DocumentNotFoundError, InternalReadOnlyError
]

// Thrown as a plain Error by the document service and the database contract.
const REFUSAL_CODES = [
  'documents/unreadable-field', 'database/invalid-query', 'database/key-immutable',
  'database/unsupported-value'
] as const

/** The refusal's message, or `undefined` for an unexpected failure. */
function refusalText (error: unknown): string | undefined
```

- `DocumentNotFoundError` is core's own, from `database/errors.js`.
- A code counts when the message starts with that code followed by `: `.
- Only the error itself is read, never its `cause`.

### Unexpected failures (`packages/core/src/lib/script/mcp/faults.server.ts`, new)

```ts
/** Logs the error under a new reference and returns the text the agent gets (AGENT.ENDPOINT-4). */
function reportFault (toolName: string, error: unknown): string
```

- It logs `[genoacms:mcp] [<errorId>] <tool> failed` with `console.error`, then calls `logErrorWithId`.
- It recognises a missing index by the name `UnsupportedQueryError`, and refused access with `isStorageAccessDenied` of `@genoacms/contracts/storage`.
- It walks the error and its `cause` chain, each error once.
- The rows of AGENT.ENDPOINT-4 stand in one typed list, `Array<{ fits: (error: unknown) => boolean, message: string }>`, in the order of the statement. The last row is the fallback.

| Row | How it is recognised |
| :-- | :-- |
| The two collection rows | A plain `Error` whose message starts with `collection/unverifiable: ` or `collection/unsearchable-field: ` |
| The damaged policy | A message that starts with `security-policy/damaged: ` |
| Misconfigured | `failingServiceOf(error)` answers `configuration`, or the error is an `instanceof HostError` of `@genoacms/config/host` |
| Signing keys | A message that starts with a code of `SIGNING_CODES` below, followed by `: ` or nothing |
| Could not be reached | `failingServiceOf(error)` answers a service, and an error in the chain is a `TimeoutError` or has a `code` of `NETWORK_CODES` |
| A service failed otherwise | `failingServiceOf(error)` |

```ts
const NETWORK_CODES = [
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'EPIPE', 'EHOSTUNREACH', 'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT', 'UND_ERR_SOCKET'
] as const
const SIGNING_CODES = [
  'signing/current-key-unavailable', 'registry/current-missing', 'registry/unusable', 'registry/unusable-after-race',
  'registry/unreadable-after-write', 'root-key/seed-not-base64', 'root-key/seed-wrong-size',
  'subordinate-key/seed-not-base64', 'subordinate-key/seed-wrong-size', 'subordinate-key/seed-mismatch',
  'subordinate-key/id-collision', 'registry/key-file-conflict', 'registry-sequence/unreadable'
] as const
```

### The failing service (`packages/core/src/lib/script/failingService.server.ts`, new)

```ts
type Service = 'storage service' | 'database' | 'secret store' | 'configuration'
/** Runs a call of an adapter. An error it throws is noted as that service's and thrown unchanged. */
async function callingService<T> (service: Service, call: () => Promise<T>): Promise<T>
/** The service the error, or the first of its causes that was noted, was noted for. A cyclic chain ends. */
function failingServiceOf (error: unknown): Service | undefined
```

A module-level `WeakMap<object, Service>` holds the notes, so the error itself stays as it is and every
check of its class or name still works. A thrown value that is no object is not noted. An error already
noted keeps its first service.

Resolving an adapter from the host is a call of its own, noted as `configuration`, and the call of the
adapter follows outside it. The host reads secrets and starts the adapter while it resolves one, and
those errors are not always a `HostError`.

| File | Change |
| :-- | :-- |
| `storage/providers.server.ts` | One helper resolves the bucket's adapter as `configuration`, then runs the call as `storage service`. The ten functions use it |
| `database/database.server.ts` | One helper does the same for `adapterOf`, with `database`. The five document functions and `getTextSearch` use it |
| `secrets/providers.server.ts` | One helper does the same for `host.secrets()`, with `secret store`. Every call of the adapter uses it, those inside `getOrClaimSecret` too |

### Protocol (`packages/core/src/lib/script/mcp/protocol.ts`)

Remove `REFUSAL_CLASSES`, `CODED_MESSAGE` and `isRefusal`. The `catch` of `run` becomes:

```ts
if (error instanceof PermissionDeniedError) await options.onDenied(context, error) // ACTIVITY.RECORD-4
return toolError(refusalText(error) ?? reportFault(tool.name, error)) // AGENT.ENDPOINT-4
```

### Tools (`packages/core/src/lib/script/mcp/tools/`)

| File | Change |
| :-- | :-- |
| `storageNames.ts` | `StorageToolError extends ToolRefusal`, its name and constructor kept |
| `storage.server.ts` | Every handler turns a `HostError` with the code `bucket/not-found` into a `StorageToolError` with the same code and message |
| `storage.server.ts` | `move_object` and `delete_object` turn an error matched by `isNotFound` into a `StorageToolError` with the code `storage/not-found` and the same message |
| `storage.server.ts` | `upload_object` recognises an existing object with `isPreconditionFailed`, not with `instanceof`, so that it also works for an adapter with its own copy of the contracts (CONTRACT.D-11) |
| `collections.server.ts` | `collection/not-found: <collection>` is a `ToolRefusal`. Remove `isUnsupportedQuery`, `loggedMissingIndex` and `queryDocuments`, which `reportFault` replaces |
| `components.server.ts` | `components/unknown-attribute` and `components/invalid-header` are each a `ToolRefusal` |
| `pages.server.ts` | `set_webhook_urls` rethrows a `PageEditError` with the code `security-policy/damaged` as a plain `Error` with the same message and the original as its `cause`. The screens keep the `PageEditError` |
| `pages.server.ts` | Every handler turns an error for which `absentPageOf` answers a name into `PageEditError('pages/no-such-page', …)`. It replaces the `catch` of `readPage` |

`HostError` comes from `@genoacms/config/host`. One wrapper, in `translating.ts`, does the translation for
both files, and it is applied where the handlers are exported.

`packages/core/src/lib/script/components/page/page.server.ts` gets a new export:

```ts
/** The page whose entry was not found, or `undefined` for any other error (AGENT.TOOL-8). */
function absentPageOf (error: unknown): string | undefined
```

It answers when `isNotFound(error)`, the error's `reference.bucket` is the default bucket and its
`reference.name` starts with `pageEntriesPath`. The rest of that name is the page's.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/core/src/lib/script/mcp/refusals.ts`, `refusals.test.ts` | New |
| `packages/core/src/lib/script/mcp/faults.server.ts` | New |
| `packages/core/src/lib/script/failingService.server.ts`, `failingService.server.test.ts` | New |
| `packages/core/src/lib/script/storage/providers.server.ts`, `packages/core/src/lib/script/database/database.server.ts`, `packages/core/src/lib/script/secrets/providers.server.ts` | Calls noted by service |
| `packages/core/src/lib/script/storage/providers.server.test.ts`, `packages/core/src/lib/script/database/failures.server.test.ts`, `packages/core/src/lib/script/secrets/providers.server.test.ts` | New |
| `packages/core/src/lib/script/testing/memoryStorage.ts` | `refuseStorage` throws through `callingService`, as the module it replaces does |
| `packages/core/src/lib/script/mcp/protocol.ts`, `protocol.test.ts` | AGENT.ENDPOINT-4 |
| `packages/core/src/lib/script/mcp/tools/storageNames.ts`, `storage.server.ts`, `storage.test.ts` | AGENT.TOOL-24, AGENT.TOOL-27 |
| `packages/core/src/lib/script/mcp/tools/collections.server.ts`, `collections.test.ts` | AGENT.TOOL-18, AGENT.TOOL-19 |
| `packages/core/src/lib/script/mcp/tools/components.server.ts`, `components.test.ts` | The two refusals |
| `packages/core/src/lib/script/mcp/tools/pages.server.ts`, `pages.test.ts` | AGENT.TOOL-8, AGENT.TOOL-30 |
| `packages/core/src/lib/script/mcp/tools/translating.ts` | New: the wrapper of the storage and page tools |
| `packages/core/src/lib/script/components/page/page.server.ts`, `absentPage.test.ts` | `absentPageOf` and its new test |
| `packages/docs/src/routes/guide/agents/+page.md` | `Results and errors`: refusals, `tools/failed` and the reference |
| `packages/docs/src/routes/reference/mcp/+page.md` | `bucket/not-found`, and `pages/no-such-page` for every page tool |
| `.changeset/agent-failure-references.md` | A minor for `core` |

## Tests

### `packages/core/src/lib/script/mcp/protocol.test.ts` (unit)

The first row replaces `AGENT.ENDPOINT-4: a refusal is a tool error carrying its code, Parsed other failure tools/failed`
and keeps its assertions on a success and on a denial.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `AGENT.ENDPOINT-4, AGENT.F-8: a refusal keeps its text, any other failure answers a reference` | A tool that succeeds, one that throws a denial, one that throws `TypeError('the disk caught fire')` | Each is called | The output, the denial's message, and exactly the last row's message with ` Reference: <a version 4 UUID>` |
| `AGENT.ENDPOINT-4, AGENT.F-9: the form of a message makes no refusal` | Tools throwing `Error('storage/delete-failed: b/x: AccessDenied')` and `Error('database/invalid-queryX: y')` | Each is called | The answer is the last row's message and a reference |
| `AGENT.ENDPOINT-4: no undeclared message reaches the agent` | Generated codes outside every list of this RFC, and generated messages | A plain `Error` with `<code>: <message>` is thrown | The answer is exactly the fallback and a reference (property-based) |
| `AGENT.ENDPOINT-4: each kind of failure points to its likely cause` | One error for each row of AGENT.ENDPOINT-4, thrown through `callingService` where the row names a service | Each is thrown by a tool, bare and as the `cause` of another error | Exactly that row's message and a reference |
| `AGENT.ENDPOINT-4, AGENT.F-9: a hint holds nothing the error said` | `HostError('secrets/missing', "db.password points at 'db-password'")`, and a noted `ECONNREFUSED` error with `10.0.0.5` in its message | Each is thrown | The answers lack `db-password` and `10.0.0.5`, and the log holds them |
| `AGENT.ENDPOINT-4: the more precise row wins` | Errors that fit two rows: refused access and an unreachable storage, a `HostError` and a timeout, a signing code caused by a `HostError`, a damaged definition and a failed storage | Each is thrown | The message of the row that stands first in AGENT.ENDPOINT-4 |
| `AGENT.ENDPOINT-4: a contract's error is recognised by its name` | Errors that are no instance of core's copy, named `UnsupportedQueryError` and `StorageAccessDeniedError` | Each is thrown | The message of its row |
| `AGENT.ENDPOINT-4: a longer signing code is none` | `registry/unusable-extra: x` | It is thrown | The last row's message |
| `AGENT.ENDPOINT-4, AGENT.F-12: a damaged policy never quotes its mark` | `security-policy/damaged: policy-sequence/unreadable: NAME is 'VALUE'` | It is thrown | The row of the damaged policy. The answer lacks `NAME` and `VALUE`, and the log holds them |
| `AGENT.ENDPOINT-4: refused storage access has a message of its own` | `StorageAccessDeniedError` for `b/x`, bare and as the `cause` of another error | Each is thrown | The exact text of AGENT.ENDPOINT-4 and a reference, without `b/x` |
| `AGENT.ENDPOINT-4, AGENT.F-8: the log holds the whole error under the reference` | An error with a stack and a `cause` with another message | It is thrown by the tool `echo` | The log holds `[genoacms:mcp] [<errorId>] echo failed`, `[genoacms:error] [<errorId>]`, both messages and the stack |
| `AGENT.ENDPOINT-4: each failure has its own reference` | A tool that always fails | It is called twice | The two references differ |
| `AGENT.ENDPOINT-4: a thrown value that is no error answers a reference` | A tool throwing the string `boom` | It is called | The fallback and a reference, `boom` in the log only |
| `AGENT.ENDPOINT-4: a refusal is not logged as a failure` | A tool throwing a `ConflictError` | It is called | Its exact message, and nothing on `console.error` |

### `packages/core/src/lib/script/mcp/refusals.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `AGENT.ENDPOINT-4: each declared class keeps its message` | One instance of every class of the list | `refusalText` reads it | Its exact message |
| `AGENT.ENDPOINT-4: each declared code keeps its message` | A plain `Error` of `<code>: x` for every code of the list | `refusalText` reads it | Its exact message |
| `AGENT.ENDPOINT-4: an error caused by a refusal is no refusal` | An `Error` whose `cause` is a `ConflictError` | `refusalText` reads it | `undefined` |
| `AGENT.ENDPOINT-4: a longer code or a missing separator is no refusal` | `database/invalid-query-x: y` and `database/invalid-query` | `refusalText` reads each | `undefined` |

### `packages/core/src/lib/script/failingService.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `AGENT.ENDPOINT-4: a failed call is noted for its service and thrown unchanged` | A call that rejects with an error | It runs through `callingService` | The very same error is thrown, and `failingServiceOf` answers the service, also for an error it caused |
| `AGENT.ENDPOINT-4: an error keeps the first service it was noted for` | An error noted for `configuration` | It passes through a call noted for `database` | `configuration` |
| `AGENT.ENDPOINT-4: a cyclic cause ends the search` | Two errors that are each other's `cause`, not noted | The service is asked for | `undefined` |
| `AGENT.ENDPOINT-4: a result and an error not noted name no service` | A call that resolves, an error never noted, a thrown string | Each is asked about | The result is passed on, and the service is `undefined` |

### `packages/core/src/lib/script/storage/providers.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `AGENT.ENDPOINT-4: a failure of any storage call is noted for storage` | A host whose storage adapter fails every method | Each of the ten functions is called | Its own error is thrown, noted for `storage service` |
| `AGENT.ENDPOINT-4: an adapter that cannot be resolved is noted as configuration` | A host that fails to resolve the bucket's adapter with an error of the secret store | `getObject` is called | That error is thrown, noted for `configuration` |

### `packages/core/src/lib/script/database/failures.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `AGENT.ENDPOINT-4: a failure of any database call is noted for the database` | A database adapter that fails every method | The five document functions and `getTextSearch` are called | Its own error is thrown, noted for `database` |
| `AGENT.ENDPOINT-4: a database adapter that cannot be resolved is noted as configuration` | A host that fails to resolve the adapter | `getDocument` is called | That error is thrown, noted for `configuration` |

### `packages/core/src/lib/script/secrets/providers.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `AGENT.ENDPOINT-4: a failure of any secret store call is noted for the secret store` | A secrets adapter that fails every method | Each of the five functions is called, `getOrClaimSecret` with each of its four calls failing | Its own error is thrown, noted for `secret store` |
| `AGENT.ENDPOINT-4: a secret store that cannot be resolved is noted as configuration` | A host that fails to resolve the store | `getSecret` is called | That error is thrown, noted for `configuration` |

### `packages/core/src/lib/script/components/page/absentPage.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `AGENT.TOOL-8: a missing page entry names its page` | Not-found errors for the entries of `home` and `a.b`, one of them only named as the contract's | `absentPageOf` reads each | The page's name |
| `AGENT.TOOL-8: any other missing object is no missing page` | A not-found error for a component's header, for an entry's path in another bucket, and an error of another kind for an entry | `absentPageOf` reads each | `undefined` |

### `packages/core/src/lib/script/mcp/tools/pages.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `AGENT.TOOL-8, AGENT.F-10: every tool that takes a page names a missing one` | No page `absent`, a published component for `add_node`, and a security policy that is not damaged | `get_page`, `add_node`, `set_values`, `move_node`, `remove_node`, `set_preview_url`, `set_webhook_urls`, `build_page` and `delete_page` are called with it | Each answers exactly `pages/no-such-page: absent` |
| `AGENT.TOOL-8, AGENT.F-10: a build names the missing page a link points to` | A page `home` linking to `gone`, which does not exist | `build_page` is called for `home` | `pages/no-such-page: gone`, and no tree is written |
| `AGENT.TOOL-30, AGENT.F-12: setting webhook URLs under a damaged policy keeps the reason in the log` | A policy damaged with the reason `policy-sequence/unreadable: NAME is 'VALUE'` | `set_webhook_urls` is called | The row of the damaged policy and a reference, without `NAME` and `VALUE` |
| `AGENT.J-3b, AGENT.ENDPOINT-4: a storage failure while saving values answers a reference` | A page, and a storage whose write fails with `denied for robot@project` | `set_values` is called | The message of a failed storage service and a reference. The answer lacks `robot@project` and the log holds it |

### `packages/core/src/lib/script/mcp/tools/collections.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `AGENT.TOOL-18, AGENT.F-9: a definition that does not verify says so, without the reason` | A dynamic collection whose file is not signed | `get_collection` is called | Exactly that row's message and a reference. The log holds the reason |
| `AGENT.ENDPOINT-4: a failing database is named as the likely cause` | A database whose `getDocument` fails with `duplicate key in people_email` | `get_document` is called | The message of a failed database and a reference, without `people_email` |
| `AGENT.ENDPOINT-4: what the database contract refuses keeps its text` | The collection `test` | `list_documents` gets an unknown `pageToken` | Exactly `database/invalid-query: unknown page token` |

The test of AGENT.TOOL-19 stays as it is.

### `packages/core/src/lib/script/mcp/tools/storage.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `AGENT.TOOL-24: a bucket the config lacks is a refusal in every storage tool` | Storage access to every bucket, and a provider that fails with `HostError('bucket/not-found', 'nowhere')` | Each storage tool but `list_buckets` is called with `nowhere` | Exactly `bucket/not-found: nowhere` |
| `AGENT.TOOL-27: a missing object is a refusal when moved or deleted` | No object `x.txt` | `move_object` and `delete_object` are called with it | Exactly `storage/not-found: <bucket>/x.txt` |
| `AGENT.TOOL-26, AGENT.TOOL-27: errors of an adapter's own copy of the contracts are refusals` | An adapter whose errors only carry the contract's names | An existing object is uploaded, and a missing one is moved and deleted | `storage/exists: …`, then `storage/not-found: …` for both |

### `packages/core/src/lib/script/mcp/tools/components.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `AGENT.TOOL-6, AGENT.F-12: publishing under a damaged policy keeps the reason in the log` | A policy damaged with the reason `policy-sequence/unreadable: NAME is 'VALUE'` | `publish_component` is called | The row of the damaged policy and a reference, without `NAME` and `VALUE` |
| `AGENT.TOOL-4, AGENT.ENDPOINT-4: a header that does not match its schema is a refusal` | A component | `update_component` is called with an attribute whose meta-schema is invalid | The answer starts with `components/invalid-header:` |

### `packages/core/e2e/mcp.test.ts` (e2e)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `AGENT.J-3b, AGENT.TOOL-11, AGENT.ENDPOINT-4: a save the storage service refuses answers its likely cause and a reference` | A page whose entry is under a temporary hold on real Google Cloud, so that every write to it is refused | `set_values` is called, and called again once the hold is gone | The row of refused access and a reference, with the hold named only in the server log. The page is unchanged, and the second call saves |

## Steps

1. Commit the tests, the new and changed ones marked `it.fails` where they fail today.
2. Add `failingService.server.ts` and run the calls of the three provider modules through it.
3. Add `refusals.ts` and `faults.server.ts`, then switch `protocol.ts` to them.
4. Translate the errors in the four tool files, and add `absentPageOf`.
5. Remove the `it.fails` markers. No assertion changes.
6. Update the two pages of the docs site and add the changeset.

## Verification

| Command | Expected |
| :-- | :-- |
| `pnpm exec vitest run --maxWorkers=4 src/lib/script/mcp src/routes/mcp` in `packages/core` | Every test passes |
| `pnpm exec vitest run --maxWorkers=4` in `packages/core` | Every test passes |
| `GENOACMS_TEST_GCP=1 pnpm --filter @genoacms/core exec vitest run --mode e2e e2e/mcp.test.ts` | Every test passes on real Google Cloud |
| `pnpm --filter @genoacms/core run check` | 0 errors |
| `pnpm run lint` | Passes |
| `node docs/tools/check-docs.mjs docs` | 0 errors |

A falsification audit covers every statement in `changes`, and a scenario audit AGENT.J-3b, before the RFC is
`implemented`.
