---
type: architecture
title: Agent access
namespace: AGENT
codes: [ACCOUNT, ENDPOINT, TOOL]
verified: 8676c224
---

# Agent access

Implemented by RFC-0039, with ACCOUNT-3 as RFC-0047 changed it, except ENDPOINT-3, which is **New** and follows RFC-0031.

## Overview

An **agent** is a principal that is not a person: an AI client, such as Claude Code, that controls
the CMS through the Model Context Protocol (MCP). It exists so that the clicking work of building
components and compositions, registering a component, describing its attributes, writing its code,
putting a composition together node by node, can be done by an agent.

```mermaid
flowchart LR
  config["genoa.config<br/>authentication.agents"] --> subjects
  stored[(".genoacms/security/agents.json")] --> subjects
  subjects["agent subjects agent:&lt;name&gt;<br/>and token hashes (ACCOUNT)"] --> endpoint
  client[MCP client] -->|"POST /mcp with a bearer token"| endpoint["endpoint (ENDPOINT)"]
  endpoint -->|AuthContext| tools["tools (TOOL)"]
  tools --> components["the permission-checked services<br/>of components and compositions"]
  tools --> documents["the document service<br/>(COLLECTIONS.DOCUMENT)"]
  tools --> objects["the storage user layer<br/>(STORAGE.BUCKET)"]
  components -->|document references| documents
  documents -->|picked files| objects
  click config "configuration.md"
  click components "components/README.md"
  click documents "collections.md"
  click objects "storage.md"
```

An agent has its own account, declared like everything else in Tier 1 or created in Tier 2. It
identifies itself with a token alone, on `/mcp` alone; a person signs in with an email and a password
on the sign-in page alone. Its grants come from roles, as a person's do, under a ceiling no role
lifts. Every tool calls the same services the screens call, so a tool can do nothing the agent's
grants would not let it do on a screen.

Agents also read and change documents of collections and objects in buckets, through the document
service of [`collections.md`](collections.md) and the user layer of [`storage.md`](storage.md) (U-12, RFC-0041).

Out of scope: defining collections; uploads larger than 4 MiB (U-14); a server-side record
of who changed what (F-1); the specification of components and compositions themselves
([`components/`](components/README.md)), which the RFC of this document also changes, to fix COMPONENTS.F-1, COMPONENTS.F-2,
COMPONENTS.F-4 to COMPONENTS.F-8, COMPONENTS.F-11 and COMPONENTS.F-17. Limiting failed tokens (ENDPOINT-3) builds on the counters of
[`contracts/authentication.md`](contracts/authentication.md) CONTRACT.SIGNIN-8 to CONTRACT.SIGNIN-10, themselves New
(RFC-0031), and is not part of RFC-0039 (U-11).

### Use cases

```mermaid
flowchart LR
  agent[AI agent]
  subgraph core [GenoaCMS core]
    J-1([Connect to the MCP endpoint])
    J-2([Build a component])
    J-3([Put a composition together])
  end
  agent --- J-1 & J-2 & J-3
  J-2 -. includes .-> J-1
  J-3 -. includes .-> J-1
```

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| J-1 | Connect to the MCP endpoint | AI agent | |
| J-2 | Build a component | AI agent | |
| J-3 | Put a composition together | AI agent | |

### Open findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-13 | **When an agent cannot be saved, the form shows the raw message of the store.** `answer` (`answer.server.ts`) hands on the message of every error that is no denial, and logs nothing. Creating, changing and revoking an agent and replacing its token go through it. Found 2026-12-24 by reading. | open |
| F-11 | **`build_composition` can still give an agent the raw message of a store.** The `reason` of a failed webhook ends with that message when the delivery record cannot be written, the policy cannot be read or the event cannot be signed (`webhooks.md` WEBHOOKS.DELIVERY-1). The screens show the same text, against `shell.md` SHELL.D-2. Found 2026-12-22 by listing the errors a tool can meet. | open; it concerns the screens too |

## Specification

### Agents

#### AGENT.ACCOUNT-1 · Declaring agents in Tier 1

```ts
interface AuthenticationConfig {
  providers: Providers
  cookieName: string
  agents?: Record<string, {          // keyed by the agent's subject
    label: string                    // shown wherever a person's email would be
    token: Secret<string>            // secret(), env() or inline()
  }>
}
```

```ts
authentication: {
  providers: { /* people */ },
  agents: {
    'agent:site-builder': { label: 'Site builder', token: secret('GENOACMS_AGENT_SITE_BUILDER') }
  }
},
authorization: {
  assignments: { 'agent:site-builder': ['Composition builder'] }
}
```

Loading the config fails with an issue whose message starts with
`authentication/agent-subject-prefix:` for a key that does not match `agent:<name>` (ACCOUNT-3's
`<name>`). Core resolves the declared tokens when `/mcp` is first requested; a token of fewer than
43 characters fails with an error whose message starts with `authentication/agent-token-too-short:`,
and two agents with the same token with `authentication/agent-token-shared:`. Until the
configuration is corrected, every request to `/mcp` answers 503 and logs that error; the rest of the
CMS runs. A declared agent's roles
are its `authorization.assignments`. A declared agent cannot be changed or revoked at runtime.

- Test: `packages/config/src/load/agents.test.ts`, `packages/core/src/lib/script/agents/declared.server.test.ts`
- Level: unit

#### AGENT.ACCOUNT-2 · Agents stored in Tier 2

Agents created at runtime are kept in `.genoacms/security/agents.json` of the default bucket, a
signed envelope of the type `genoacms.agents.v1`, signed and written as the users manifest is:

```ts
interface AgentsManifest {
  agents: Record<string, {           // keyed by subject
    label: string
    tokenHash: string                // lowercase hex SHA-256 of the token's UTF-8 bytes
    roles: string[]
    createdAt: number                // ms since epoch
    createdBy: string                // the subject that created it
  }>
}
```

A manifest that does not verify is treated as the users manifest is when it does not verify: no
stored agent is known, and Tier-1 agents still are.

- Test: `packages/core/src/lib/script/agents/manifest.test.ts`
- Level: unit

#### AGENT.ACCOUNT-3 · Administering agents

The Agents section of `/configuration/iam` lists every agent, declared and stored, by subject,
label and roles, the declared ones marked as declared in `genoa.config`. With
`config:users:manage` a principal may:

| Action | Effect |
| :-- | :-- |
| create, with a name, a label and roles | a stored agent `agent:<name>`, `<name>` matching `^[a-z0-9][a-z0-9-]{0,62}$` and not taken by any agent; a new token |
| issue a new token | the agent's previous token stops working |
| change label or roles | as given, subject to ACCOUNT-5 |
| revoke | the stored agent is removed |

Creating an agent with at least one role, changing a stored agent to another set of roles, and
issuing a new token to a stored agent that holds at least one role also need `config:roles:manage`
(`authorization.md` ACCESS.U-13, ACCESS.CHECK-3). The roles are compared as sets with the stored agent the write
replaces, none for a new agent. The checks run in this order. Creating: `config:users:manage`;
`authorization.lockRoles` (`administration/locked-by-configuration`, `authorization.md` ACCESS.DECLARATION-4); the
name matches; `config:roles:manage` when roles are given; the name is not taken; no role repeats
(`user/duplicate-roles`), and the roles exist and stay within the ceiling (ACCOUNT-5). Changing,
reissuing a token, and revoking: `config:users:manage`; `authorization.lockRoles`
(`administration/locked-by-configuration`, `authorization.md` ACCESS.DECLARATION-4); the agent is stored and not
declared; `config:roles:manage` when it is needed; no role repeats, and the roles exist and stay
within the ceiling, when they are given. A failed check changes no stored agent and leaves the
previous token working; creating may still leave the empty manifests that loading the roles creates
(`authorization.md` ACCESS.MANIFEST-2). The write is conditional on the stored agents that were read: one that
loses the condition changes nothing and fails with `conflict/modified-since: agents has changed
since version <version>; read it again.`, `absent` standing for the version when there was no
`agents.json`.

A new token is `gat_` followed by the base64url, without padding, of 32 random bytes. It is shown
once, with a note that it cannot be shown again, and only its hash is stored. Any action on a
declared agent is refused with `agents/declared: <subject> is declared in genoa.config.` Tokens do
not expire.

- Test: `packages/core/src/lib/script/agents/administration.server.test.ts`, `packages/core/src/lib/script/agents/tokens.test.ts`
- Level: unit

#### AGENT.ACCOUNT-4 · Agents and people stay apart

The subject prefix `agent:` is reserved for agents. A sign-in whose provider returns an `Identity`
with a subject starting with `agent:` fails with `invalid-credentials`, and is logged with the
provider's key. An agent has no password, no session and no cookie: it is admitted only by ENDPOINT-2.
A token is only ever issued to, and only ever resolves to, an agent.

- Test: `packages/core/e2e/mcp.test.ts`, `packages/core/src/lib/script/auth/providers.server.test.ts`
- Level: unit, e2e

#### AGENT.ACCOUNT-5 · The ceiling

An agent holds no permission of the `configuration` domain (`config:users:manage`, `config:roles:manage`, `config:keys:manage`, `config:security:manage`, `config:webhooks:manage`) and no grant whose permission is `*`. A role exceeds the ceiling when one of its grants does.

| Where | Refusal |
| :-- | :-- |
| config, at load: an agent assigned a declared role that exceeds the ceiling | server does not start: `authorization/agent-ceiling: <subject> is assigned <role>, which grants permissions an agent cannot hold.` |
| administration: assigning such a role to an agent, or editing an agent's role to exceed it | refused with the same message |
| resolution: an agent whose roles exceed it anyway, such as a declared assignment of a stored role | resolves with no grants, every tool call is denied, and the error is logged |

- Test: `packages/config/src/load/agents.test.ts`, `packages/core/src/lib/script/agents/ceiling.test.ts`, `packages/core/src/lib/script/authorization/administration.test.ts`, `packages/core/src/lib/script/agents/administration.server.test.ts`
- Level: unit

#### AGENT.ACCOUNT-6 · An agent's authority

An agent's `AuthContext` has its subject, and the grants of its roles, matched exactly as a
person's are, through the same grant cache: a changed role takes effect within the policy's
`grantCacheSeconds`, as it does for a person. The token is looked up on every request, so a
revoked token or a removed declaration takes effect at the next request. While only the declarations are in
effect (`authorization.md` ACCESS.DECLARATION-3), every request of an agent that is not known answers 503 without a body, a
malformed one included. That is each stored agent, and a declared one without roles. Nothing is denied or
recorded.

- Test: `packages/core/src/lib/script/agents/authenticate.server.test.ts`, `packages/core/src/routes/mcp/server.test.ts`
- Level: unit

### The endpoint

#### AGENT.ENDPOINT-1 · The MCP endpoint

`/mcp` implements the Streamable HTTP transport of the Model Context Protocol, revision
`2025-06-18`, without sessions. `POST /mcp` takes one JSON-RPC 2.0 message and answers with
`Content-Type: application/json`: a request with its response, a notification with 202 and no body.
It never answers with a stream and never sends `Mcp-Session-Id`. `GET` and `DELETE` answer 405.
It handles `initialize` (server name `genoacms`, the capability `tools`), `notifications/initialized`,
`ping`, `tools/list` and `tools/call`; any other method answers the JSON-RPC error `-32601`.

- Test: `packages/core/e2e/mcp.test.ts`, `packages/core/src/lib/script/mcp/protocol.test.ts`, `packages/core/src/routes/mcp/server.test.ts`
- Level: unit, e2e

#### AGENT.ENDPOINT-2 · Authenticating a request

A request to `/mcp` is admitted only with the header `Authorization: Bearer <token>` whose token's
SHA-256 equals the hash of a declared agent's token or a stored agent's `tokenHash`. Otherwise it
answers 401 with `WWW-Authenticate: Bearer realm="genoacms"` and no JSON-RPC body. Cookies are
ignored on `/mcp`, and the `Authorization` header is ignored everywhere else. No log line contains a
token.

- Test: `packages/core/e2e/mcp.test.ts`, `packages/core/src/lib/script/agents/authenticate.server.test.ts`, `packages/core/src/routes/mcp/server.test.ts`
- Level: unit, e2e

#### AGENT.ENDPOINT-3 · Failed tokens are limited per address

A request refused by ENDPOINT-2 for a token that matches no agent records a failure of the client
address, as CONTRACT.SIGNIN-9 records one. When the address holds `signInFailuresPerAddress` failures within
`signInWindowMinutes` (CONTRACT.SIGNIN-8), a request to `/mcp` answers 429 before its token is compared. A
request with no `Authorization` header records nothing.

- Test: none yet
- Level: unit
- State: new (no RFC yet)

#### AGENT.ENDPOINT-4 · Tool results

`tools/list` lists every tool of TOL, each with its input schema, whatever the agent's grants. A
`tools/call` answers:

| Case | Answer |
| :-- | :-- |
| an unknown tool | JSON-RPC error `-32602` |
| arguments not matching the input schema | a result with `isError: true` and the text `tools/invalid-arguments: <what does not match>` |
| success | a result whose `structuredContent` is the tool's output, and whose one text content is that output as JSON |
| a refusal, listed below | a result with `isError: true` and one text content, the error's message |
| any other error, an unexpected failure | a result with `isError: true` and the text `<message> Reference: <errorId>` |

An error is a refusal only when it is one of these itself, whatever its message looks like (D-9). An error
that a refusal caused is not one:

| Refusal | Its message |
| :-- | :-- |
| a permission denial | `permission-denied: …` |
| a conflict, or an object read without a version | `conflict/modified-since: …`, `storage/unversioned: …` (`components.md` COMPONENTS.HISTORY-2) |
| a component tool's refusal | as the statements TOOL-2 to TOOL-7 and TOOL-31 name it |
| a composition tool's refusal | as the statements TOOL-8 to TOOL-15 and TOOL-30 name it |
| a document that is invalid or missing, a field the agent may not read, a collection that does not exist | `documents/invalid: …`, `documents/not-found: …`, `documents/unreadable-field: …`, `collection/not-found: …` |
| what the database contract refuses before any request | `database/invalid-query: …`, `database/key-immutable: …`, `database/unsupported-value: …` |
| a storage tool's refusal | as the statements TOOL-24 to TOOL-28 name it, and `storage/internal-read-only: …` (`storage.md` STORAGE.BUCKET-5) |

The `<message>` of an unexpected failure is one of core's own, and says what the cause could be (D-10).
The first row that fits the error, or one of its causes, applies:

| Failure | `<message>` |
| :-- | :-- |
| a query the store cannot serve (`contracts/database.md` CONTRACT.DATABASE-11) | `database/unsupported-query: The database needs an index for this query.` |
| the storage service refused access (`contracts/storage.md` CONTRACT.STORAGE-17) | `storage/access-denied: The storage service refused access. Ask an administrator to check the storage permissions.` |
| a collection's definition does not verify (`collections.md` COLLECTIONS.CATALOG-7) | `collection/unverifiable: The signature of the collection's definition could not be verified. An administrator has to sign it again.` |
| a collection's definition marks a field that cannot be searched (`collections.md` COLLECTIONS.CATALOG-4) | `collection/unsearchable-field: The collection's definition marks a field that cannot be searched. A developer has to correct it.` |
| the security policy is damaged (`signing.md` SIGNING.POLICY-3) | `security-policy/damaged: The security policy is damaged. An administrator has to rewrite it on /configuration/security.` |
| a provider cannot be constructed, for whatever reason, or a secret it needs cannot be read (`host.md` HOST.SERVICE-3) | `tools/failed: A service of the CMS is misconfigured, or a secret it needs cannot be read. An administrator has to check the configuration.` |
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

`errorId` is a new UUID for each failure. The error and each of its causes are logged under it as
`shell.md` SHELL.PAGE-2 logs an unexpected error, after the line
`[genoacms:mcp] [<errorId>] <tool> failed`. The answer holds nothing else of the error. A refusal
is not logged as a failure.

- Test: `packages/core/e2e/mcp.test.ts`, `packages/core/src/lib/script/mcp/protocol.test.ts`, `packages/core/src/lib/script/mcp/refusals.test.ts`, `packages/core/src/lib/script/mcp/tools/collections.test.ts`, `packages/core/src/lib/script/mcp/tools/components.test.ts`, `packages/core/src/lib/script/mcp/tools/compositions.test.ts`, `packages/core/src/lib/script/failingService.server.test.ts`, `packages/core/src/lib/script/storage/providers.server.test.ts`, `packages/core/src/lib/script/database/failures.server.test.ts`, `packages/core/src/lib/script/secrets/providers.server.test.ts`
- Level: unit, e2e

### Tools

#### AGENT.TOOL-1 · Versions

Every read tool of components and compositions returns the `version` of the object it read: a component's header, a component's
source definition or a composition entry, the opaque storage version (CONTRACT.STORAGE-6). Every tool that changes one
of them takes `version` and writes conditionally on it. When the object has changed since, the tool
writes nothing and fails with
`conflict/modified-since: <object> has changed since version <version>; read it again.` On success it
returns the new `version`.

- Test: `packages/core/e2e/mcp.test.ts`
- Level: e2e

#### AGENT.TOOL-2 · Reading components

`list_components()` returns `[{ uid, name, type, publication }]` for every component of the catalog
(`components.md` COMPONENTS.CATALOG-7), where `publication` is `{ publicationId, publishedAt }` of its pointer, or
`null`. `get_component({ uid })` returns `{ uid, name, type, attributes, publication, version }`,
where each item of `attributes` carries `{ uid, name, type, schema }` in `attributeOrder` so a read
can be saved back through TOOL-4 without losing prop names. An unknown `uid` fails with
`components/no-such-component: <uid> does not exist.`

- Test: `packages/core/src/lib/script/mcp/tools/components.test.ts`
- Level: unit

#### AGENT.TOOL-3 · Creating a component

`create_component({ name, type, language?, targets? })` registers a component as `components.md` COMPONENTS.CATALOG-6 does, and returns
`{ uid, version }`. A refused language answers the message of COMPONENTS.CODE-6, and refused targets that of COMPONENTS.CODE-7.

- Test: `packages/core/e2e/mcp.test.ts`, `packages/core/src/lib/script/mcp/tools/components.test.ts`
- Level: unit, e2e

#### AGENT.TOOL-4 · Describing a component

`update_component({ uid, version, name, attributes })` takes `attributes` as an ordered list:

```ts
type AttributeInput = {
  uid?: string
  name: string         // prop name (components.md COMPONENTS.CATALOG-15); '' allowed on save
  type: AttributeType
  schema: MetaSchema   // components.md COMPONENTS.CATALOG-3
}
```

It saves a header whose `attributes` holds each item under its `uid`, a new random UUID for an item
without one, with `name` set to `item.name`, and whose `attributeOrder` is the list's order. An item
missing `name` (or with a non-string `name`) is refused as an invalid argument under ENDPOINT-4
(`tools/invalid-arguments: <what does not match>`). A `uid` the component does not have, or one
given twice, fails with `components/unknown-attribute: <uid>`. The component must exist, and its
`type` is kept. COMPONENTS.CATALOG-4, COMPONENTS.CATALOG-5, and COMPONENTS.CATALOG-15 apply to both component kinds. An attribute keeps its
values on compositions exactly when its `uid` is kept.

- Test: `packages/core/e2e/mcp.test.ts`, `packages/core/src/lib/script/mcp/tools/components.test.ts`
- Level: unit, e2e

#### AGENT.TOOL-5 · A component's source

`get_component_source({ uid })` returns `{ language, targets, platforms, version }`, with the body and the `signature` of each target as TOOL-31
says. A signature is the preview of `components.md` COMPONENTS.CODE-3 (`{ text, diagnostics }`). `save_component_source({ uid, version, target,
body })` saves the body of that target as COMPONENTS.CODE-4 does, and returns `{ version, signature }` with its signature. Both refuse a
prebuilt component as COMPONENTS.CODE-2 does.

- Test: `packages/core/e2e/mcp.test.ts`, `packages/core/src/lib/script/mcp/tools/components.test.ts`
- Level: unit, e2e

#### AGENT.TOOL-6 · Publishing a component

`publish_component({ uid, note })` publishes as `components.md` COMPONENTS.PUBLICATION-1 does, with the agent as
publisher, and returns `{ publicationId, publishedAt, warnings }`, with the warnings of COMPONENTS.PUBLICATION-6. A refusal's message is COMPONENTS.PUBLICATION-2's,
COMPONENTS.PUBLICATION-3's (with the line and column of a diagnostic included), or COMPONENTS.PUBLICATION-4's.

- Test: `packages/core/e2e/mcp.test.ts`, `packages/core/src/lib/script/mcp/tools/components.test.ts`
- Level: unit, e2e

#### AGENT.TOOL-7 · Deleting a component

`delete_component({ uid })` deletes as `components.md` COMPONENTS.CATALOG-9 does, and is refused as it is while a
published composition pins the component.

- Test: `packages/core/src/lib/script/mcp/tools/components.test.ts`
- Level: unit

#### AGENT.TOOL-8 · Reading compositions

`list_compositions()` returns `[{ name, lastModified, built }]`, where `built` indicates whether a published tree exists. `get_composition({ name })` returns:

```ts
interface CompositionView {
  name: string
  previewURL: string
  webhookURLs?: string[]                         // present exactly when the caller holds compositions:publish (COMPONENTS.COMPOSITION-18)
  root: string                                   // the root node's uid
  nodes: Array<{
    uid: string
    component: { uid: string, name: string }
    values: Array<{                              // in the component's attributeOrder
      uid: string, name: string, type: AttributeType,
      value: AttributeValue                      // a slot's value lists child node uids, in order
    }>
  }>
  version: string
}
```

Only nodes reachable from the root are listed. In this and every other tool that takes the name of an
existing composition, an unknown composition fails with `compositions/no-such-composition: <name>`. `build_composition` fails the same way
when the composition links to a composition that does not exist, `<name>` being the missing one.

- Test: `packages/core/src/lib/script/mcp/tools/compositions.test.ts`, `packages/core/src/lib/script/components/composition/absentComposition.test.ts`, `packages/core/src/routes/mcp/server.test.ts`
- Level: unit

#### AGENT.TOOL-9 · Creating a composition

`create_composition({ name, component })` creates a composition whose root is a new node of the component, as
`components.md` COMPONENTS.COMPOSITION-2 does, and returns `{ version }`. The name has 1 to 200 characters, none of
them `/`, `\` or a control character, and is not `.` or `..`; another fails with
`compositions/invalid-name: <name>`. A name already taken fails with `compositions/exists: <name>`. A component
without a publication fails with `compositions/unpublished-component: <uid>`, and one to publish again with
`components/publish-again: …` (COMPONENTS.COMPOSITION-25).

- Test: `packages/core/e2e/mcp.test.ts`, `packages/core/src/lib/script/mcp/tools/compositions.test.ts`, `packages/core/src/routes/mcp/server.test.ts`
- Level: unit, e2e

#### AGENT.TOOL-10 · Adding a node

`add_node({ composition, version, parent, slot, component, position? })` creates a node of the component
(COMPONENTS.COMPOSITION-2) and inserts its uid into the value of the attribute `slot` of the node `parent`, at
`position` (0-based), or at the end. It returns `{ node, version }`. It fails with
`compositions/no-such-node: <uid>` for a parent the composition lacks, `compositions/not-a-slot: <uid>` for an attribute
that is not of type `components`, `compositions/unpublished-component: <uid>` for a component without a
publication, `compositions/not-accepted: <name>` for a component whose name the slot's non-empty
`items.enum` lacks, `compositions/slot-full: <uid>` when the slot holds `maxItems` nodes, and `compositions/does-not-fit: …` and
`components/publish-again: …` as COMPONENTS.COMPOSITION-25 says.

- Test: `packages/core/src/lib/script/components/composition/user.server.test.ts`, `packages/core/src/lib/script/mcp/tools/compositions.test.ts`, `packages/core/e2e/mcp.test.ts`, `packages/core/src/lib/script/components/composition/edits.test.ts`
- Level: unit, e2e

#### AGENT.TOOL-11 · Setting values

`set_values({ composition, version, node, values })`, `values` mapping attribute uids to values, replaces those values of the node and returns `{ version }`. Each value must match its attribute's type in `components.md` COMPONENTS.CATALOG-3 (Attributes) and meta-schema, with a `documentReference` value checked under `components.md` COMPONENTS.COMPOSITION-14 (Saving document references). One that does not fails with `compositions/invalid-value: <attribute uid>: <what does not match>`, a permission denial from COMPONENTS.COMPOSITION-14 (Saving document references) is thrown, and nothing is written. An attribute of type `components` fails with `compositions/slot-not-a-value: <uid>`. Slots change through TOOL-10 (Adding a node), TOOL-12 (Moving a node), and TOOL-13 (Removing a node).

- Test: `packages/core/e2e/mcp.test.ts`, `packages/core/src/lib/script/components/composition/edits.test.ts`, `packages/core/src/lib/script/components/composition/compositions.test.ts`
- Level: unit, e2e

#### AGENT.TOOL-12 · Moving a node

`move_node({ composition, version, node, parent, slot, position? })` removes the node's uid from the slot
holding it and inserts it into `slot` of `parent`, at `position`, or at the end, and returns
`{ version }`. Moving the root, or a node into itself or one of its descendants, fails with
`compositions/invalid-move: <uid>`; TOOL-10's refusals for the parent, the slot and the component apply. Those of
COMPONENTS.COMPOSITION-25 apply when the node gets another parent, for it and all below it.

- Test: `packages/core/src/lib/script/components/composition/edits.test.ts`, `packages/core/src/lib/script/components/composition/user.server.test.ts`, `packages/core/src/lib/script/mcp/tools/compositions.test.ts`
- Level: unit

#### AGENT.TOOL-13 · Removing a node

`remove_node({ composition, version, node })` removes the node's uid from the slot holding it, and removes
the node and every node below it from the composition. Removing the root fails with
`compositions/invalid-move: <uid>`.

- Test: `packages/core/src/lib/script/components/composition/edits.test.ts`
- Level: unit

#### AGENT.TOOL-14 · The preview URL

`set_preview_url({ composition, version, url })` sets the composition's `previewURL` and returns `{ version }`.

It accepts the `url` that `components.md` COMPONENTS.COMPOSITION-6 accepts. That is `''`, or an
absolute `http:` or `https:` URL with no user name or password. Any other is refused before the composition
is read, and nothing is written. The tool answers a result with `isError: true` and the text
`compositions/invalid-preview-url: the preview URL must be empty, or an http: or https: URL without credentials`.

- Test: `packages/core/src/lib/script/mcp/tools/compositions.test.ts`
- Level: unit

#### AGENT.TOOL-15 · Building and deleting a composition

`build_composition({ composition })` builds the stored composition as `components.md` COMPONENTS.TREE-1 does. `delete_composition({ composition })`
deletes it as COMPONENTS.COMPOSITION-8 does.

- Test: `packages/core/e2e/mcp.test.ts`, `packages/core/src/lib/script/mcp/tools/compositions.test.ts`, `packages/core/src/routes/mcp/server.test.ts`
- Level: unit, e2e

#### AGENT.TOOL-16 · Edits are undoable

Each tool call that changes a header, a body or a composition's contents records exactly one step in its
history (`components.md` COMPONENTS.HISTORY-1), so a person can undo it on the screens. `set_preview_url` records
none, as the screen's action does not (`components.md` COMPONENTS.COMPOSITION-6): a composition's history covers its contents
only.

- Test: `packages/core/src/lib/script/mcp/tools/components.test.ts`
- Level: unit

#### AGENT.TOOL-17 · Tool permissions

Each tool requires the permissions of the operation it performs, checked by the same services:

| Tool | Permissions |
| :-- | :-- |
| `list_components`, `get_component` | `components:read` |
| `create_component`, `delete_component` | `components:register` |
| `update_component` | `components:modify` |
| `get_component_source`, `save_component_source`, `remove_component_target` | `components:code` |
| `publish_component` | as COMPONENTS.CATALOG-11 (component permissions) |
| `list_compositions`, `get_composition` | `compositions:read` |
| `create_composition`, `add_node`, `move_node`, `remove_node` | `compositions:read`, `compositions:structure_edit` |
| `set_values` | `compositions:read`, `compositions:content_edit`, and `db:collection:read` on each added reference's collection, COMPONENTS.COMPOSITION-14 (saving document references) |
| `set_preview_url` | `compositions:read`, `compositions:content_edit` |
| `set_webhook_urls` | `compositions:read`, `compositions:publish` |
| `build_composition` | `compositions:read`, `compositions:content_edit`, `compositions:publish` |
| `delete_composition` | `compositions:delete` |

- Test: `packages/core/src/lib/script/mcp/tools/components.test.ts`, `packages/core/src/lib/script/mcp/tools/compositions.test.ts`
- Level: unit

#### AGENT.TOOL-30 · The webhook URLs

`set_webhook_urls({ composition, version, urls })` sets the composition's webhook URLs as `components.md` COMPONENTS.COMPOSITION-18
does, and returns `{ version }`. It fails with COMPONENTS.COMPOSITION-18's reasons as its error messages, except that a
damaged security policy is an unexpected failure (ENDPOINT-4). It records no step, as `set_preview_url` does
not (TOOL-16).

- Test: `packages/core/src/lib/script/mcp/tools/compositions.test.ts`
- Level: unit

#### AGENT.TOOL-31 · Targets of a component

The tools know the targets of `components.md` COMPONENTS.CODE-7:

| Tool | With targets |
| :-- | :-- |
| `create_component` (TOOL-3) | takes `targets?`, a list of platforms. Without it, a dynamic component gets the first platform of its language's adapter |
| `get_component_source` (TOOL-5) | returns `{ language, targets: [{ platform, body, signature }], platforms, version }`, where `platforms` are those that can be added |
| `save_component_source` (TOOL-5) | takes `target`, and adds it when the component does not have it |
| `remove_component_target({ uid, version, target })` | removes it, and returns `{ version }` |

Refusals carry the messages of COMPONENTS.CODE-7. `remove_component_target` needs what saving a source needs (TOOL-17).

- Test: `packages/core/src/lib/script/mcp/tools/components.test.ts`, `packages/core/e2e/mcp.test.ts`
- Level: unit, e2e

### Collection tools

#### AGENT.TOOL-18 · Reading collections

`list_collections()` returns `[{ name }]`, the collections of the agent's catalog (`collections.md`
COLLECTIONS.CATALOG-3), in its order. `get_collection({ collection })` returns `{ name, primaryKey: { key, schema },
schema }` of the collection's definition (COLLECTIONS.CATALOG-2, COLLECTIONS.CATALOG-4). A collection that does not exist fails with
`collection/not-found: <collection>`. One whose definition does not verify (COLLECTIONS.CATALOG-7), or marks a field that
cannot be searched (COLLECTIONS.CATALOG-4), is an unexpected failure with a message of its own (ENDPOINT-4).

- Test: `packages/core/src/lib/script/mcp/tools/collections.test.ts`
- Level: unit

#### AGENT.TOOL-19 · Listing documents

`list_documents({ collection, where, limit, pageToken })` returns one page of the collection's
documents as the database contract queries it (`contracts/database.md` CONTRACT.DATABASE-8 to CONTRACT.DATABASE-10), each with
only its readable fields (`collections.md` COLLECTIONS.DOCUMENT-2): `{ documents: Array<{ id, data }>, next }`, `next`
absent on the last page. `limit` is 1 to 200, 50 by default. A condition on a field the agent may
not read, the key field aside, fails with `documents/unreadable-field: <field>` before the database
is queried (`collections.md` COLLECTIONS.DOCUMENT-9). Malformed
parameters fail with the contract's `database/invalid-query: <reason>`. A query the store cannot
serve (CONTRACT.DATABASE-11) fails with `database/unsupported-query: The database needs an index for this query.
Reference: <errorId>`, `errorId` being a new UUID under which the full error is logged as
`shell.md` SHELL.PAGE-2 logs an unexpected error. The answer never holds the store's reason (U-20).

- Test: `packages/core/src/lib/script/mcp/tools/collections.test.ts`
- Level: unit

#### AGENT.TOOL-20 · Reading a document

`get_document({ collection, id })` returns `{ id, data }`, with only the readable fields (COLLECTIONS.DOCUMENT-2). A
document that does not exist fails with `documents/not-found: <collection>/<id>`.

- Test: `packages/core/src/lib/script/mcp/tools/collections.test.ts`
- Level: unit

#### AGENT.TOOL-21 · Creating a document

`create_document({ collection, data })` validates `data` (`collections.md` COLLECTIONS.DOCUMENT-8), creates the
document as COLLECTIONS.DOCUMENT-4 does, and returns `{ id }`, the new document's id.

- Test: `packages/core/src/lib/script/mcp/tools/collections.test.ts`
- Level: unit

#### AGENT.TOOL-22 · Updating a document

`update_document({ collection, id, data })` sets each top-level field of `data` on the stored
document and keeps every other field (D-7), as COLLECTIONS.DOCUMENT-3 and COLLECTIONS.DOCUMENT-8 do, and returns `{ id }`. A document
that does not exist fails with `documents/not-found: <collection>/<id>`, and nothing is written. The
update is not conditional: a later save wins (U-13).

- Test: `packages/core/src/lib/script/mcp/tools/collections.test.ts`
- Level: unit

#### AGENT.TOOL-23 · Deleting a document

`delete_document({ collection, id })` deletes the document as `collections.md` COLLECTIONS.DOCUMENT-6 does, and
returns `{}`. Deleting a document that does not exist is not an error.

- Test: `packages/core/src/lib/script/mcp/tools/collections.test.ts`
- Level: unit

### Storage tools

Every storage tool acts on one bucket, through the user layer (`storage.md` STORAGE.BUCKET-2), so a change under
`.genoacms/` of the default bucket fails as STORAGE.BUCKET-5 says. An object name is levels separated by `/`;
a name that is empty, ends with `/`, or has a level that is empty, `.` or `..`, fails with
`storage/invalid-name: <name>`. A directory path is `` for the root, or such a name followed by `/`;
another fails the same way.

#### AGENT.TOOL-24 · Reading buckets and directories

`list_buckets()` returns `[{ name }]`, the agent's buckets (`storage.md` STORAGE.BUCKET-1), in their order.
`list_directory({ bucket, path, pageToken, limit })` returns one page of the directory, as the
storage contract lists it (`contracts/storage.md` CONTRACT.STORAGE-11): `{ files: Array<{ name, size,
lastModified }>, directories: string[], next }`, `lastModified` an ISO 8601 string, `directories`
their paths, and `next` the token of the next page, absent on the last. `path` is the root by
default; `limit` is passed to the adapter when given. It signs no URLs. In this and every other storage
tool, a bucket the config lacks fails with `bucket/not-found: <bucket>` (`host.md` HOST.SERVICE-4), after the
permission check.

- Test: `packages/core/src/lib/script/mcp/tools/storage.test.ts`, `packages/core/src/lib/script/mcp/tools/storageNames.test.ts`
- Level: unit

#### AGENT.TOOL-25 · Reading an object

`get_object({ bucket, name })` returns `{ url, expiresAt }`: a URL signed for the object (`storage.md`
STORAGE.BUCKET-7), and when it expires, as an ISO 8601 string. The agent fetches the contents from the URL.

- Test: `packages/core/src/lib/script/mcp/tools/storage.test.ts`
- Level: unit

#### AGENT.TOOL-26 · Uploading an object

`upload_object({ bucket, name, content, encoding, overwrite })` stores `content` as the object.
`encoding` is `utf8`, the default, for text stored as its UTF-8 bytes, or `base64`. Content that is
not base64 when it should be fails with `storage/invalid-content: <name> is not base64`. Decoded
content longer than 4,194,304 bytes fails with `storage/too-large: <bytes> bytes exceed 4194304`.
Without `overwrite: true`, the object is written only if absent (`contracts/storage.md` CONTRACT.STORAGE-6), and
an existing one fails with `storage/exists: <bucket>/<name>`; with it, an existing object is replaced.
It returns `{ name }`. Nothing is written when it fails. `base64` is the standard alphabet with padding, unwrapped: a
string with whitespace, or in the URL-safe alphabet, is not base64.

- Test: `packages/core/src/lib/script/mcp/tools/storage.test.ts`
- Level: unit

#### AGENT.TOOL-27 · Moving and deleting an object

`move_object({ bucket, name, destination, overwrite })` moves the object to the name `destination`
in the same bucket, and `delete_object({ bucket, name })` deletes it; each returns `{}`. An existing
`destination` fails with `storage/exists: <bucket>/<destination>`, and nothing moves, unless
`overwrite: true` (U-16). An object that does not exist fails with the storage contract's
`storage/not-found: <bucket>/<name>`.

- Test: `packages/core/src/lib/script/mcp/tools/storage.test.ts`
- Level: unit

#### AGENT.TOOL-28 · Directories

`create_directory({ bucket, path })` creates a directory, `move_directory({ bucket, path,
destination, overwrite })` moves everything under `path` to `destination`, and `delete_directory({
bucket, path })` deletes everything under `path`, the directories within it included (U-15); each
returns `{}`. A `destination` that holds anything fails with `storage/exists: <bucket>/<destination>`
unless `overwrite: true`, and one under `path` fails with `storage/invalid-name: <destination>`
(U-16). The root cannot be created, moved or deleted: a `path` of `` fails with
`storage/invalid-name: `.

- Test: `packages/core/src/lib/script/mcp/tools/storage.test.ts`
- Level: unit

#### AGENT.TOOL-29 · Collection and storage tool permissions

Each collection and storage tool requires the permissions of the operation it performs, checked by
the same services:

| Tool | Permissions |
| :-- | :-- |
| `list_collections`, `list_buckets` | none: they list what the agent holds any grant on |
| `get_collection`, `list_documents`, `get_document` | `db:collection:read` |
| `create_document`, `update_document` | `db:collection:read`, to resolve the definition (`collections.md` COLLECTIONS.DOCUMENT-1), and `db:collection:write` |
| `delete_document` | `db:collection:read`, `db:collection:delete` |
| `list_directory`, `get_object` | `storage:bucket:read` |
| `upload_object`, `move_object`, `create_directory`, `move_directory` | `storage:bucket:write` |
| `delete_object`, `delete_directory` | `storage:bucket:delete` |

- Test: `packages/core/src/lib/script/mcp/tools/collections.test.ts`, `packages/core/src/lib/script/mcp/tools/storage.test.ts`
- Level: unit

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-1 | An agent is a principal of its own kind, known by core and not by a provider | ACCOUNT-1, ACCOUNT-2, ACCOUNT-4 | [why](agent-access.background.md#d-1) |
| D-2 | The token is the identity, so it has to be unguessable and kept out of the config file | ACCOUNT-1, ACCOUNT-3 | [why](agent-access.background.md#d-2) |
| D-3 | The MCP endpoint is one stateless route of core | ENDPOINT-1 | [why](agent-access.background.md#d-3) |
| D-4 | Tools are made for an agent, not copied from the forms | TOOL-2, TOOL-3, TOOL-4, TOOL-5, TOOL-6, TOOL-7, TOOL-8, TOOL-9, TOOL-10, TOOL-11, TOOL-12, TOOL-13, TOOL-14, TOOL-15, TOOL-16 | [why](agent-access.background.md#d-4) |
| D-5 | The ceiling is refused wherever it can be decided, and fails closed where it cannot | ACCOUNT-5 | [why](agent-access.background.md#d-5) |
| D-6 | Every save is conditional on the version it was read at | TOOL-1 | [why](agent-access.background.md#d-6) |
| D-7 | A document update sets the fields it is given | TOOL-22, COLLECTIONS.DOCUMENT-8 | [why](agent-access.background.md#d-7) |
| D-8 | Object contents go out by URL and come in inline | TOOL-25, TOOL-26 | [why](agent-access.background.md#d-8) |
| D-9 | A refusal is declared, and every other error is an unexpected failure | ENDPOINT-4 | [why](agent-access.background.md#d-9) |
| D-10 | An unexpected failure says what its cause could be | ENDPOINT-4 | [why](agent-access.background.md#d-10) |

## Scenarios

### AGENT.J-1a · An agent connects with its token

ENDPOINT-1, ENDPOINT-2.

```mermaid
sequenceDiagram
  actor G as AI agent
  participant C as Core
  G->>C: POST /mcp initialize, Authorization: Bearer token
  alt the token's hash is an agent's
    C-->>G: the server's capabilities (ENDPOINT-1, ENDPOINT-2)
    G->>C: tools/list
    C-->>G: the tools its grants allow (ENDPOINT-1)
  else no token, or an unknown one
    C-->>G: 401, WWW-Authenticate: Bearer (ENDPOINT-2)
  end
```

### AGENT.J-1b · An agent's subject cannot sign in as a person

ACCOUNT-4. A sign-in whose identity has an
`agent:` subject fails with `invalid-credentials`.

### AGENT.J-2a · An agent registers, describes, codes and publishes a component

TOOL-3 to TOOL-6.

```mermaid
sequenceDiagram
  actor G as AI agent
  participant C as Core
  participant S as Storage
  G->>C: create_component (TOOL-3)
  C->>S: register the component (COMPONENTS.CATALOG-6)
  C-->>G: uid, version
  G->>C: update_component with version (TOOL-4)
  G->>C: save_component_source with version and target (TOOL-5, TOOL-31)
  G->>C: publish_component (TOOL-6)
  C->>S: compile, sign and write the publication (COMPONENTS.PUBLICATION-1)
  C-->>G: publicationId, publishedAt, warnings (TOOL-6)
```

### AGENT.J-2b · A person changed the component since the agent read it

TOOL-1. The agent's write, made
on the version it read, is refused, and the person's change is kept.

### AGENT.J-3a · An agent puts a composition together and builds it

TOOL-9, TOOL-10, TOOL-11, TOOL-15.

```mermaid
sequenceDiagram
  actor G as AI agent
  participant C as Core
  participant S as Storage
  G->>C: create_composition from a published component (TOOL-9)
  loop each node
    G->>C: add_node into a slot (TOOL-10)
    G->>C: set_values with version (TOOL-11)
  end
  G->>C: build_composition (TOOL-15)
  C->>S: write the signed composition tree (COMPONENTS.TREE-1)
  C-->>G: the tree, which verifies
```

### AGENT.J-3b · The storage service fails while an agent changes a composition

ENDPOINT-4.

```mermaid
sequenceDiagram
  actor G as AI agent
  participant C as Core
  participant S as Storage
  participant L as Server log
  G->>C: set_values with version (TOOL-11)
  C->>S: write the composition
  S-->>C: an error naming the bucket and the account
  C->>L: the whole error under a new reference (ENDPOINT-4)
  C-->>G: a message naming the storage service as the likely cause, and the reference (ENDPOINT-4)
```
