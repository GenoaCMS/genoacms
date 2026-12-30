---
type: background
---

# Agent access: background

Why [`agent-access.md`](agent-access.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-1

**An agent is a principal of its own kind, known by core and not by a provider (ACCOUNT-1, ACCOUNT-2, ACCOUNT-4).** Its subject and token live in core's configuration or core's signed manifest.
*Why:* an identity provider decides who a person is, and a third-party or faulty provider could then
also decide who is an agent, or answer a token with a person's identity. The type decides what a
principal may hold (ACCOUNT-5) and how it may enter (ENDPOINT-2), so it has to be as tamper-proof as the
authorization data.
*Cost:* agents need their own administration screen, beside the one for users.

### D-2

**The token is the identity, so it has to be unguessable and kept out of the config file (ACCOUNT-1, ACCOUNT-3).** A Tier-1 token is a `secret()` reference of at least 43 characters; a Tier-2 token
is 32 random bytes, shown once and stored only as its SHA-256.
*Why:* with no username, guessing a token is guessing an account. A hash of a high-entropy token
needs no slow hash: there is nothing to brute-force from it.
*Cost:* a lost Tier-2 token cannot be shown again, only replaced. A Tier-1 token is checked for
length, not for randomness.

### D-3

**The MCP endpoint is one stateless route of core (ENDPOINT-1).** `POST /mcp` answers JSON-RPC
with JSON, keeps no MCP session, and resolves the agent's authority on every request.
*Why:* core already runs as stateless functions on several platforms (Cloud Run, Lambda, Node);
server-sent streams and sessions would not survive them. Resolving per request makes a revocation
take effect at the next call.
*Cost:* no notifications from server to client, and no long-running tool reporting progress.

### D-4

**Tools are made for an agent, not copied from the forms (TOOL-2 to TOOL-16).** A component's
attributes are an ordered list from which core derives `attributes` and `attributeOrder`. A composition is
changed one node at a time, by a tool per kind of change, each naming the permission of what it
alters.
*Why:* the forms send whole objects the browser assembled (COMPONENTS.F-5, COMPONENTS.F-6). An agent assembling a node or
a header map makes the mistakes the forms' validation never had to catch: inconsistent keys and
orders (COMPONENTS.F-3), orphaned nodes (COMPONENTS.F-7), structure changed through content. Narrow tools make each
change checkable.
*Cost:* more tools than screens have actions, each specified and tested.

### D-5

**The ceiling is refused wherever it can be decided, and fails closed where it cannot (ACCOUNT-5).**
*Why:* trimming would let the configuration say more than the agent can do, and an agent able to
administer users or keys could make itself, or another subject, anything.
*Cost:* a role an agent holds cannot later gain a configuration permission without first being
taken from the agent.

### D-6

**Every save is conditional on the version it was read at (TOOL-1).** Read tools return the
storage version of the object; write tools require it back and write with `ifVersion`.
*Why:* an agent and a person editing one composition would otherwise overwrite each other silently, and
the later save's undo step would be computed against a state its author never saw (COMPONENTS.F-11). The
storage contract already offers conditional writes (`contracts/storage.md` CONTRACT.STORAGE-6).
*Cost:* an agent has to read again and retry after a conflict, and the screens have to carry a
version too.

### D-7

**A document update sets the fields it is given (TOOL-22).** `update_document` takes the
top-level fields to change; the others keep their stored values, and the result is validated
against the schema before it is written (`collections.md` COLLECTIONS.DOCUMENT-8). There is no version: the later
save wins (U-13).
*Why:* both database adapters already merge an update (`adapter-gcp/database.md` GCP.DATABASE-7,
`adapter-aws/database.md` AWS.DATABASE-7), and an agent changing one field should not have to send, and
risk corrupting, the rest. Validating the merged document is the only way to check a partial
submission.
*Cost:* a field cannot be removed, only set to another value, since the database contract has no
removal. An agent and a person saving one document at once overwrite each other's fields without
either knowing.

### D-8

**Object contents go out by URL and come in inline (TOOL-25, TOOL-26).** `get_object` returns a
signed URL for the agent to fetch; `upload_object` takes the contents in the call, as text or
base64, decoded to at most 4 MiB.
*Why:* the endpoint is stateless (D-3), so a tool call carries its whole body and cannot stream
across calls; AWS Lambda accepts at most 6 MB per request, and 4 MiB is about 5.6 MB in base64.
A signed URL keeps object bytes out of the CMS, as for people (`storage.md` STORAGE.D-4). Splitting an
upload across calls would need the provider to hold an upload session, and S3 parts of at least
5 MiB do not fit in a Lambda request.
*Cost:* an agent has to fetch the URL itself, and cannot upload a file larger than 4 MiB. The
upload carries no content type.

### D-9

**A refusal is declared, and every other error is an unexpected failure (ENDPOINT-4).** Core lists the errors whose text an agent gets. An error outside the list is answered
with a message of core's own and a reference, whatever its text looks like.
*Why:* before RFC-0078 an error counted as a refusal when its message had the form `a/b: …`. Errors of
adapters and of the host have that form too, so they were passed on whole and never logged (F-9). A
list can only be wrong in the safe direction: an error nobody listed says too little, not too much.
*Cost:* a new refusal has to be added to the list, or the agent gets a reference instead of the
reason. The errors of a store that an agent could act on, such as a value taken twice in a unique
column, are among them.

### D-10

**An unexpected failure says what its cause could be (U-21, ENDPOINT-4).** The
hint comes from what core knows by itself: which service it called, whether the network failed, and
the errors core and the host raise. It never comes from the text of a store.
*Why:* an agent, and the person it works for, can then tell an outage from a wrong setup or a defect,
and know who has to act, before anybody opens the log.
*Cost:* the hint names a likely cause, not a certain one. A store that refuses a document and a store
that is down can get the same hint, because the database contract has no error for the first.

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-1 | 2026-10-27: AI control of the CMS is an MCP server in core, for components and pages first. | D-3; ENDPOINT-1 |
| U-2 | 2026-10-27: an agent is an account of its own, typed apart from people. Its type lives in core's own data, never in an identity provider: agents are declared in `authentication.agents` of the Tier-1 config, next to `providers`. | D-1; ACCOUNT-1 |
| U-3 | 2026-10-27: an agent identifies itself with a token alone, which is both its password and its identity; identification by a token alone exists for agents only, never for people. | D-2; ACCOUNT-1, ENDPOINT-2 |
| U-4 | 2026-10-27: agent subjects carry the reserved prefix `agent:`. | ACCOUNT-4 |
| U-5 | 2026-10-27: an agent can never hold the configuration permissions; a role exceeding that ceiling is refused, never trimmed. | D-5; ACCOUNT-5 |
| U-6 | 2026-10-27: agents can also be created in Tier 2, on a screen, from the start; Tier-1 agents show there and are immutable. Issuing needs the permission that administers users. Tokens are valid until revoked. | ACCOUNT-2, ACCOUNT-3 |
| U-7 | 2026-10-27: publishing needs no rule of its own for agents; the agent's grants decide. | TOOL-17 |
| U-8 | 2026-10-27: tools change a page one node at a time, validated against stored, published component headers. | D-4; TOOL-9 to TOOL-13 |
| U-9 | 2026-10-27: every save carries the version it was read at, and a stale save is refused, for agents and for the screens. | D-6; TOOL-1 |
| U-10 | 2026-10-27: no server-side record of who changed what for now; it stays a finding. Superseded 2026-11-27 by `activity.md` ACTIVITY.U-1. | F-1 |
| U-11 | 2026-10-27: `tools/list` lists every tool; the first version includes the deleting tools; stored agents keep their roles in `agents.json`; agent access does not wait for RFC-0031, so failed tokens are limited only once it lands; no CLI command generates tokens for now. | ENDPOINT-3, ENDPOINT-4, ACCOUNT-2, TOOL-7, TOOL-15 |
| U-12 | 2026-10-28: agents also read and change documents and objects, through MCP tools that call the document service and the storage user layer, under the same permissions as people. `.genoacms/` is for agents as it is for people (`storage.md` STORAGE.U-1, STORAGE.U-7). Defining collections stays out. | D-7; TOOL-18 to TOOL-29 |
| U-13 | 2026-10-28: a document save is last write wins, for agents as for people on the editor: no database adapter offers a version to write conditionally on. U-9 holds for components and pages only. | D-7; TOOL-22 |
| U-14 | 2026-10-28: an agent reads an object through a signed URL, and uploads its contents inline, at most 4 MiB. Larger uploads, through a signed upload URL, are a later RFC. | D-8; TOOL-25, TOOL-26 |
| U-15 | 2026-10-28: `delete_directory` deletes everything under the directory, as the storage contract does. | TOOL-28 |
| U-16 | 2026-10-28: `move_object` and `move_directory` refuse an existing destination with `storage/exists` unless given `overwrite: true`, as `upload_object` does; a directory is never moved into itself (F-2). | TOOL-27, TOOL-28 |
| U-17 | 2026-11-20, RFC-0047: creating an agent with roles, changing its roles, and issuing a new token to an agent holding roles also need `config:roles:manage`, as for accounts (`authorization.md` ACCESS.U-13). U-6 still holds for an agent with no roles. | ACCOUNT-3 |
| U-18 | 2026-11-21, RFC-0047. An agent's roles are refused when a name repeats, with `user/duplicate-roles` as an account's are, so a stored list of roles is a set (F-5). | ACCOUNT-3 |
| U-19 | 2026-12-13, RFC-0065. An agent sets a page's webhook URLs with `set_webhook_urls`, as a person does on the node editor and with the same permission, `pages:publish` (`components/` COMPONENTS.COMPOSITION-18); `get_page` shows them only to an agent holding it (COMPONENTS.D-28). `config:webhooks:manage` is beyond an agent's ceiling. | TOOL-8, TOOL-17, TOOL-30, ACCOUNT-5 |
| U-20 | 2026-12-22: what a store or a service says when it fails stays in the server log for agents too, as `shell.md` SHELL.D-2 and `storage.md` STORAGE.D-9 decide for the screens. An agent gets a message of core's own and a reference. Refusals an agent can act on, such as wrong arguments, a denial or a conflict, keep their full text. Done for a query that needs an index (RFC-0077). Done for every other failure (RFC-0078). | D-9; F-7 to F-10; TOOL-19, ENDPOINT-4 |
| U-21 | 2026-12-22: the message of an unexpected failure also points to what the cause could be, as far as core can tell without passing on what the store said. Done (RFC-0078). | D-10; ENDPOINT-4 |

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-1 | *History.* **An agent's edits are not recorded on the server.** As for people (`components/` COMPONENTS.F-13), nothing records which principal saved a header, a body or a page entry. A publication names its publisher (`components/` COMPONENTS.PUBLICATION-4), so what an agent publishes is attributable; what it only saved, or built, is not. | fixed, RFC-0052 (`70476dcd`, auditing; stays open without a logging provider per `activity.md` ACTIVITY.U-11) |
| F-2 | **A move replaces what is at its destination (TOOL-27, TOOL-28).** `move_object a → b` replaces `b`, under `storage:bucket:write` alone, without `delete`; `move_directory d/ → e/` replaces what `e/` holds; an object can be moved onto the name of a directory, and a directory into itself, which the browser refuses (`storage.md` STORAGE.BROWSER-9). Uploads refuse to replace unless asked (TOOL-26); moves say nothing. Found 2026-10-28 by the falsification audit of RFC-0041, with probes through the tool registry and the memory adapters. | fixed, RFC-0041 (`159aaffc`) |
| F-3 | **`create_directory` accepts the root (TOOL-28).** A `path` of `''` reaches the adapter on any bucket but the default, where STORAGE.BUCKET-5 refuses it. Found 2026-10-28 by the falsification audit of RFC-0041, with probes through the tool registry and the memory adapters. | fixed, RFC-0041 (`159aaffc`) |
| F-4 | **Content edge cases of `upload_object` (TOOL-26).** Wrapped base64 and base64url are refused as `storage/invalid-content`; text with a lone surrogate is stored with U+FFFD in its place. Found 2026-10-28 by the falsification audit of RFC-0041, with probes through the tool registry and the memory adapters. | the base64 half needed no change (the pattern already refused both inputs, tested in `storage.test.ts`); the lone surrogate stays open, no statement says what it becomes |
| F-5 | *History.* **An agent can be stored with a role named twice, and a comparison that miscounted it would let an account manager change the agent's roles with every test passing.** Breaks ACCOUNT-3: the roles are compared as sets. Cause: `createAgent` and `updateAgent` accept a repeated name, which accounts refuse (`authorization.md` ACCESS.CHANGE-3), and no test repeats one; comparing by length lets `['Editor', 'Editor']` become `['Editor', 'Publisher']` without `config:roles:manage`. Decided by U-18. Found 2026-11-21 by the falsification audit of RFC-0047 (`authorization.md` ACCESS.S-1). | fixed, RFC-0047 (`471437ff`) |
| F-6 | *History.* **A change to an agent that loses a race could restore its old roles or issue a token to an agent now holding roles, and no test would notice; nor would most of ACCOUNT-3's order reversed.** Breaks ACCOUNT-3: the write is conditional on the stored agents that were read, and the checks run in the stated order. Cause: no test changes `agents.json` between the read and the write, and the order is tested only for creating with an unknown role, by a principal holding `config:users:manage`. The code holds today: the write fails with `conflict/modified-since`. Found 2026-11-21 by the falsification audit of RFC-0047 (`authorization.md` ACCESS.S-1). | fixed, RFC-0047 (`46209b50`) |
| F-7 | *History.* **An agent gets the store's own error for a query that needs an index, and the server logs nothing.** Breaks nothing: TOOL-19 stated it, against `shell.md` SHELL.D-2, which came later. The text names the project and its fields, and reaches the AI provider's conversation. Cause: the error's message has the form of a refusal, so it is passed on whole and not logged. Found 2026-12-22 by reading `mcp/protocol.ts`. | fixed, RFC-0077 (`4010a2e2`) |
| F-8 | *History.* **An agent gets the raw message of any unexpected failure.** `tools/failed: <message>` (ENDPOINT-4) passes on what a store or a service said, which can name projects, buckets or accounts, where a screen shows a reference only (`shell.md` SHELL.PAGE-2). The log holds the message without its stack or its causes. Found 2026-12-22 by reading `mcp/protocol.ts`. | fixed, RFC-0078 (`a16ed32d`) |
| F-9 | *History.* **An agent gets the whole text of many failures of a store or of the config, and the server logs nothing.** Breaks ENDPOINT-4: any failure that is no refusal is logged. Such texts name buckets, objects under `.genoacms/`, config paths and names of secrets, for example `storage/access-denied: <bucket>/<name>`. Cause: every error whose message has the form `a/b: …` counts as a refusal. Found 2026-12-22 by listing the errors a tool can meet. | fixed, RFC-0078 (`a16ed32d`) |
| F-10 | *History.* **For a page that does not exist, every page tool but `get_page` names the bucket and the internal path of the page's file.** The answer is `storage/not-found: <bucket>/.genoacms/pages/entries/<name>`, where the public reference promises `pages/no-such-page`. `build_page` answers the same for a link to a missing page. Breaks nothing: TOOL-8 stated it for `get_page` only. Found 2026-12-22 by listing the errors a tool can meet. | fixed, RFC-0078 (`a16ed32d`) |
| F-12 | *History.* **With a damaged security policy, an agent can read the value of a secret.** When the mark of the policy's sequence is malformed, the reason of the damage is `policy-sequence/unreadable: <the secret's name> is '<its value>'`. `publish_component` and `set_webhook_urls` pass it on. The secret is a counter, not a credential. Breaks nothing stated before U-20. Found 2026-12-22 by the review of RFC-0078's draft. | fixed, RFC-0078 (`a16ed32d`) |

## Verification

- **`unit`, in Node.** Tools and the protocol are called through `handleMessage` and the real registry over a versioned in-memory storage with real ML-DSA-65 signatures; the endpoint through its `Request` handlers; the services through their public functions.
- **`e2e`** (`packages/core/e2e/mcp.test.ts`): a built core with `genoa.config/e2e.ts`, an agent token in `GENOACMS_E2E_AGENT_TOKEN`, a real browser for TOOL-1 and ACCOUNT-4. They need Google Cloud credentials and run in CI on pushes to `main` only.

**S-1.** 2026-10-28, falsification audit of the statements RFC-0041 added or changed (TOOL-18 to TOOL-29,
`collections.md` COLLECTIONS.DOCUMENT-3, COLLECTIONS.DOCUMENT-5, COLLECTIONS.DOCUMENT-8, `storage.md` STORAGE.BUCKET-7), by an agent that wrote none of the code,
with probes through the tool registry, `protocol.ts` and the user layers over the memory adapters.
Permissions (TOOL-29), the unreadable-field refusal (TOOL-19), key immutability, not-found answers,
names, `.genoacms/`, the upload limit counted in bytes, overwrite and STORAGE.BUCKET-7 held. Counterexamples:
F-2 to F-4, `collections.md` COLLECTIONS.F-30 to COLLECTIONS.F-35, `storage.md` STORAGE.F-13.

**S-2.** 2026-11-21, the falsification audit of ACCOUNT-3 as RFC-0047 changed it is `authorization.md`
ACCESS.S-1. Counterexamples: F-5, F-6, `authorization.md` ACCESS.F-15.

Not yet done: the falsification audit of the statements RFC-0039 added, with the tokens of two agents, one under the ceiling and one whose role was made to exceed it in storage. Until it is, no statement here is audited.

## History

RFC-0041 added TOOL-18 to TOOL-29 (`4f67bbf9`, tests `294898d9`); its amendment after the falsification audit changed the moves, which now refuse an existing destination without `overwrite`, refuse a directory moved into itself and the root as a directory to create (`159aaffc`, tests `76bafdd6`).
