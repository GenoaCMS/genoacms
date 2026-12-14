---
type: architecture
title: Page webhooks
prefix: WH
codes: [EVT, DLV, HKS]
verified: 0bf6d1d4
---

# Page webhooks

## Design

### Role

A page webhook tells a consuming site that a page was built, so that a site which renders ahead of
time, or caches, can rebuild without polling. Building a page (`components.md` TRE-1) writes the
signed tree; when the page lists webhook URLs (`components.md` PGE-18), the build then sends each
of them a signed **event**: an envelope (`signing.md` ENV-1) naming the page, the build and a
digest of the tree. A receiver verifies it with `@genoacms/sdk` and the key registry it already
reads, and fetches the tree it names.

This document covers the event (EVT), its delivery, the record of a delivery that has not reached
every URL and resending it (DLV), and the delivery settings with their screen (HKS). Where a page
keeps its URLs, and who may set them, is `components.md` PGE-18; which origins a URL may have is
the security policy's `webhookOrigins` (`signing.md` POL-1); how a receiver verifies an event is
`signing.md` VFY-4.

```mermaid
flowchart LR
  build["page build (components.md TRE-1, TRE-6)"] -->|event, URLs| deliver
  subgraph webhooks [Page webhooks]
    deliver["delivery (DLV-1)"]
    record[(".genoacms/webhooks/deliveries/&lt;deliveryId&gt;.json<br/>the delivery record (DLV-2)")]
    screen["/configuration/webhooks (HKS-4 to HKS-6)"]
    stored[(".genoacms/configuration/webhooks.json<br/>stored settings (HKS-3)")]
  end
  policy[".genoacms/security/policy.json<br/>webhookOrigins (POL-1)"] -->|allowed origins| deliver
  stanza["genoa.config: webhooks stanza (LDR-23)"] -->|declared settings, bind| deliver
  stored -->|settings it leaves out| deliver
  deliver -->|written before, settled after| record
  deliver -->|"POST, signed event (EVT-1, EVT-3)"| receiver[Consuming site]
  screen -->|save| stored
  screen -->|list, resend: DLV-3| record
  key["current subordinate key (REG-7)"] -->|signs| deliver
  receiver -->|"verify (VFY-4), fetch the tree"| tree[".genoacms/pages/readables/&lt;name&gt;"]
```

Out of scope: an event for anything but a page build (WHU1); a queue, a worker or any delivery
after the build's request ends (WHU4); and what a receiver does with an event.

### Use cases

```mermaid
flowchart LR
  admin[Administrator]
  site[Consuming site]
  subgraph core [GenoaCMS core]
    WHJ1([Configure webhook delivery])
    WHJ2([Resend or delete a failed delivery])
    WHJ3([Receive a page event])
  end
  admin --- WHJ1 & WHJ2
  WHJ2 --- site
  site --- WHJ3
```

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| WHJ1 | Configure webhook delivery | Administrator | |
| WHJ2 | Resend or delete a failed delivery | Administrator, Consuming site | |
| WHJ3 | Receive a page event | Consuming site | |

Sending events when a page is built is a scenario of building it: `components.md` NJ6b and NJ6c.

### Scenarios

**WHJ1a. An administrator changes the delivery settings.** HKS-4, HKS-5, HKS-2.

```mermaid
sequenceDiagram
  actor A as Administrator
  participant C as Core
  participant S as Default bucket
  A->>C: GET /configuration/webhooks
  C->>S: read the stored settings (HKS-3)
  C-->>A: each setting, its bounds and its value; declared ones locked (HKS-4, HKS-2)
  A->>C: Save, with the settings not declared, and version (HKS-5)
  C->>S: write them, signed, if the version still matches (HKS-5)
  C-->>A: Settings saved
```

**WHJ1b. A setting declared in `genoa.config` is locked.** HKS-2, HKS-4. The screen shows its value
read-only with `Set in genoa.config`, and saving leaves it out of the stored settings.

**WHJ2a. An administrator resends a delivery, and it arrives.** HKS-6, DLV-3, DLV-1, EVT-1.

```mermaid
sequenceDiagram
  actor A as Administrator
  participant C as Core
  participant S as Default bucket
  participant R as Consuming site
  A->>C: GET /configuration/webhooks
  C->>S: list .genoacms/webhooks/deliveries/
  C-->>A: each failed delivery: page, event, deliveryId, URLs and reasons (HKS-6)
  A->>C: Resend (?/resend deliveryId) (HKS-6)
  C->>S: read the record (DLV-3)
  C->>C: sign the event again: same deliveryId, new sentAt (DLV-3, EVT-1)
  C->>R: POST the event to each outstanding URL (DLV-1)
  R-->>C: 2xx
  C->>S: delete the record (DLV-3)
  C-->>A: Delivered to every URL; the card leaves the list (HKS-6)
```

**WHJ2b. A resend fails again.** DLV-3, DLV-1, HKS-6.

```mermaid
sequenceDiagram
  actor A as Administrator
  participant C as Core
  participant S as Default bucket
  participant R as Consuming site
  A->>C: Resend (?/resend deliveryId)
  C->>R: POST the event (DLV-1)
  R-->>C: 503, until the attempts or the budget run out (DLV-1)
  C->>S: rewrite the record with the new reasons (DLV-3)
  C-->>A: Delivery failed for 1 of 1 URLs, the card showing status 503 (HKS-6)
```

**WHJ2c. An administrator deletes a failed delivery whose receiver is gone.** HKS-6, DLV-3, DLV-4.

```mermaid
sequenceDiagram
  actor A as Administrator
  participant C as Core
  participant S as Default bucket
  A->>C: Resend (?/resend deliveryId) (HKS-6)
  C->>C: the origin is no longer listed: nothing is sent (DLV-3, DLV-1)
  C->>S: rewrite the record with origin-not-allowed (DLV-3)
  C-->>A: Delivery failed for 1 of 1 URLs, the card showing origin-not-allowed (HKS-6)
  A->>C: Delete (?/delete deliveryId) (HKS-6)
  C->>S: delete the record's file (DLV-4)
  C-->>A: Delivery deleted; the card leaves the list (HKS-6)
```

**WHJ3a. A consuming site receives an event and rebuilds.** VFY-4, EVT-2.

```mermaid
sequenceDiagram
  participant C as Core
  participant R as Consuming site
  participant S as Default bucket
  C->>R: POST, the event's envelope as JSON
  R->>R: verifier.pageEvent: verify, read the event (VFY-4)
  R-->>C: 2xx
  R->>S: verifier.pageTree(page), then pageTreeDigest(tree) (VFY-4, EVT-2)
  R->>R: the digest equals treeDigest: render the page
  Note over R: a digest that differs means the page was built again since; the newer event follows
```

**WHJ3b. A forged or altered event is refused.** VFY-4. An envelope that a subordinate key of the
registry did not sign, or whose payload was changed after signing, verifies to `{ valid: false }`,
and the receiver acts on nothing in it.

### Decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| WHU1 | 2026-12-13: webhooks are sent for page events only, never when a component is published: a page pins its publications (`components.md` ND10), so a site's output changes only when a page is built. | this document; EVT-1 |
| WHU2 | 2026-12-13: a webhook URL's origin must be in `webhookOrigins`, a member of the root-signed security policy like `fetchOrigins`, empty by default. The server sends a request from inside the deployment to a URL a publisher chose, and the page entry holding it is unsigned, so the policy is what limits where requests go (SSRF). | WHD3; DLV-1, `signing.md` POL-1, `components.md` PGE-18 |
| WHU3 | 2026-12-13: the delivery settings (attempts, the time of one attempt, the backoff, the time of a whole delivery) are a signed Tier-2 document with a screen of its own, `/configuration/webhooks`, under a permission of its own, `config:webhooks:manage`, and MAY be declared in the Tier-1 config. A declared value wins, the stored one fills what the config leaves out, and a declared value shows locked on the screen, as Tier-1 declarations do (`authorization.md` TIR-2). | WHD8; HKS-1 to HKS-5, `configuration.md` LDR-23 |
| WHU4 | 2026-12-13: an event is delivered inside the request that builds the page, with a bounded number of attempts within a total time: no queue, no background worker, no instance kept running. A failed delivery does not fail the build, since the tree is already written; the build's answer names the URLs that failed and points to the webhooks screen. | WHD5; DLV-1, `components.md` TRE-6 |
| WHU5 | 2026-12-13: a delivery that did not reach every URL is kept on the server, with its event, its page and its URLs, and listed on `/configuration/webhooks` with `Resend`, for `config:webhooks:manage` only; resending from the page editor was rejected as too complex. The server holds the URLs, not the client, so a resend cannot send a correctly signed event to a URL of the client's choosing. The record is deleted once every URL has the event. A resend signs a new envelope with the same event and `deliveryId` and a new time. | WHD6, WHD7; DLV-2, DLV-3, HKS-6 |
| WHU6 | 2026-12-13: the event is a signed envelope of its own type, `genoacms.pageWebhook.v1`, signed with the current subordinate key, not a request signed with a shared HMAC secret. It carries the event, the page's name, a delivery id, a time and a digest of the built tree, not the tree. | WHD1, WHD2; EVT-1, EVT-2, `signing.md` VFY-4 |
| WHU7 | 2026-12-13: deleting a page will send an event too, `page.deleted`, in a change of its own; this one sends `page.built` only. | WHD10; EVT-1 |
| WHU8 | 2026-12-13: the bounds of HKS-1 and their defaults, at most 16 URLs a page, and `http:` origins allowed as `fetchOrigins` allows them, are the user's, confirmed as drafted. Whoever treats webhook URLs as confidential restricts who can read the default bucket, where the page entry holds them (ND28). | HKS-1, PGE-18 |
| WHU9 | 2026-12-13: an administrator can delete a failed delivery without resending it, for a receiver that is gone or an origin no longer allowed; otherwise its card would stay on the screen for good. The event is then delivered to nobody. | DLV-4, HKS-6 |
| WHU10 | 2026-12-13: a page is told at most 16 URLs however its entry came to hold them; a repeated URL is told once. Clearing a settings field restores its default (or the declared value). Failed deliveries get no more than Resend and Delete: they are a convenience, not a history. | DLV-1, HKS-5 |

**WHD1. The event is an envelope, verified as every other document is (EVT-1, VFY-4).** It is
signed by the current subordinate key and resolved by the receiver through the key registry.
*Why:* a consuming site already holds the root public key and verifies trees and publications with
the SDK; an HMAC would add a shared secret per URL to store, show once, rotate and revoke, beside a
key registry that already does all four.
*Cost:* a receiver that does not use the SDK has to implement ML-DSA-65, RFC 8785 and the registry
to verify. A hosted build hook that cannot verify anything (a deploy hook of a hosting platform)
relies on its URL staying secret, which is why only publishers see the URLs (`components.md` ND28).

**WHD2. The event carries a digest of the tree, not the tree (EVT-2).**
*Why:* the receiver fetches and verifies the tree through the SDK anyway, and a tree can be large;
sending it to every URL, and keeping it in every record, would copy the page for nothing. The
digest lets a receiver tell whether the tree it fetched is the one this event announced or a later
build's.
*Cost:* a receiver needs a second request, and computes the digest with the SDK
(`pageTreeDigest`), since it is taken over the canonical form.

**WHD3. An origin is checked when the URL is set and again when anything is sent (DLV-1,
`components.md` PGE-18).**
*Why:* the policy may narrow after a URL was set, and the page entry and the delivery record are
unsigned, so whoever can write the bucket can put a URL in either. The check when sending is the
one that holds; the check when setting tells the publisher at once.
*Cost:* a URL accepted once fails with `origin-not-allowed` after its origin leaves the list, until
it is listed again or the URL is removed.

**WHD4. A redirect is a failure, never followed (EVT-3).**
*Why:* a listed origin answering with a redirect to an address inside the deployment's network would
carry the request past the allowlist.
*Cost:* a receiver behind a redirect, from `http:` to `https:` or to a trailing slash, fails until
its URL names the final location; the reason `redirect 301` says so.

**WHD5. One delivery has a total time, and its URLs are sent to at once (DLV-1, HKS-1).**
*Why:* the publisher waits on the build's request, and a serverless platform ends a request at its
timeout. A bound the operator can set beside that timeout keeps the build's answer, and the record,
inside it. Sending to every URL at once keeps the time of a delivery the time of its slowest URL.
*Cost:* building a page with webhooks takes up to `budgetSeconds` longer. A receiver slower than the
budget never gets the event in time and is resent by hand. A `budgetSeconds` above the platform's
request timeout lets the platform end the request first, which DLV-2 makes visible but cannot
prevent.

**WHD6. The record is written before the first request, and settled after the last (DLV-2).**
*Why:* a request the platform ends at its timeout, or a process that dies, would otherwise lose the
failures it was about to record. Written first, an interrupted delivery stays listed, its URLs
`pending`.
*Cost:* two writes per build with webhooks, the record and its deletion. A URL listed as `pending`
may have received the event, and resending sends it again: delivery is at least once, and a receiver
treats a `deliveryId` it has seen as seen.

**WHD7. The record is not signed, and resending checks its URLs again (DLV-3).**
*Why:* the record keeps a URL out of the client's hands (WHU5); against whoever can write the
bucket, the policy's check when sending already bounds where a request can go, and the page entry the
URLs came from is unsigned as well (`components.md` PGE-1).
*Cost:* whoever can write the bucket can plant a record, and an administrator pressing `Resend`
sends a correctly signed event, with a page and digest of the planter's choice, to a listed origin.
The screen shows a record's page, event and URLs before `Resend`.

**WHD8. A declared setting wins over the stored one (HKS-2).** The stored settings fill only what
the config leaves out.
*Why:* the delivery settings are facts of the deployment: the budget has to fit inside the
platform's request timeout, which the operator sets when deploying, so what the deployment declares
binds. The security policy is the other way round (POL-1, `contracts/authentication.md` AUTHN-11):
its stanza only seeds it, because the policy is an authority signed by the root that an
administrator tightens at runtime without deploying.
*Cost:* two precedence rules in one instance. An administrator cannot change a declared setting
without a deployment, and sees why on the screen.

**WHD9. Stored settings that cannot be read fall back, they do not fail closed (HKS-3).** Delivery
uses the declared settings and the defaults.
*Why:* the settings bound effort, not authority: every value within the bounds is safe, and so are
the defaults. Failing closed would stop every webhook because one document is unreadable. The
authority, where requests may go, stays in the policy, which does fail closed (POL-3, DLV-1).
*Cost:* whoever can write the bucket can reset the stored settings to the defaults by damaging the
document, and can put an older one back: the document has no sequence and no mark.

**WHD10. An event names its kind (EVT-1).** `event` is `page.built`, the only kind.
*Why:* a receiver dispatches on it, and another kind of page event is then a new value of `event`
under the same document type.
*Cost:* an SDK that predates a new kind refuses an event of it as malformed (VFY-4).

### Findings

| # | Finding | State |
| :-- | :-- | :-- |
| WHF1 | **Two resends at once, a resend and a delete, or a resend while its build is still delivering, can lose a failure record, so a URL that never got the event drops off `Failed deliveries`.** Breaks the intent of DLV-3. The storage contract has no conditional delete and `uploadObject` returns no version (`components.md` NF21), so neither DLV-3's delete nor DLV-2's final write can be conditional. Found 2026-12-13 while drafting RFC-0065. | open, deferred by the user 2026-12-13 |
| WHF2 | **A principal without `config:webhooks:manage` who sends `resend` or `delete` without a `deliveryId` is told the field is missing instead of being refused.** Breaks `authorization.md` ENF-1 and HKS-4. The actions checked the field before the services checked the permission. Found 2026-12-14 by WHS1. | fixed by amending RFC-0065: HKS-6 orders the permission first |
| WHF3 | **A wait that ends past the budget starts one more attempt with no time left, and its `timeout` replaces the last answer as the reason.** DLV-1 checked the deadline only before the wait, so a late timer let the next attempt start at the deadline. Found 2026-12-14 by WHS1. | fixed by amending RFC-0065: DLV-1 stops after a wait that reaches the deadline |
| WHF4 | **A record listing one URL twice stops `Failed deliveries` from rendering, so no failed delivery can be resent or deleted from the screen.** Breaks HKS-6. DLV-2 matched such a record, and the screen keys outstanding URLs by URL. The CMS never writes one (DLV-1 tells each URL once), but a damaged or hand-edited file can hold one. Found 2026-12-14 by WHS1. | fixed by amending RFC-0065: such a record does not match DLV-2 and is listed `unreadable` |

### History

None.

### Verification

Every statement names the tests that carry its ID. The `unit` tests run in Node, and the screen's
components in Chromium (vitest browser). `packages/core/e2e/webhooks.test.ts` walks WHJ1a to WHJ2c
at `e2e` against a receiver the run serves itself.

**WHS1.** 2026-12-14, falsification audit of every statement RFC-0065 adds or changes, and scenario
audit of WHJ3a and WHJ3b, at `8c10c2f4`, by an agent that wrote none of the code, with throwaway
tests in Node and Chromium. Counterexamples: WHF2 to WHF4. WHJ1a, WHJ1b, WHJ2a to WHJ2c,
`components.md` NJ6b, NJ6c, NJ8a and NJ8b are tested only at `e2e`, and were not audited.

## Specification

### The event

#### EVT-1 · A page event

An event is an envelope (`signing.md` ENV-1) of the type `genoacms.pageWebhook.v1`, signed with the
current subordinate key (REG-7), whose payload has these members and no other:

```ts
interface PageEvent {
  event: 'page.built'
  deliveryId: string     // a random version 4 UUID (RFC 9562), lowercase
  page: string           // the page's name (components.md PGE-11)
  treeDigest: string     // EVT-2
  sentAt: string         // ISO 8601 in UTC with milliseconds: when this envelope was signed
}
```

One build has one `deliveryId`, carried by the envelope sent to each of the page's URLs and by every
resend of it (DLV-3). Each envelope signed has its own `sentAt`.

- Test: `packages/core/src/lib/script/webhooks/event.test.ts`, `packages/core/e2e/webhooks.test.ts`
- Level: unit, e2e

#### EVT-2 · The tree digest

`treeDigest` is the SHA-256 of the UTF-8 bytes of the RFC 8785 canonical form of the payload of the
tree the build wrote (`components.md` TRE-1), as 64 lowercase hexadecimal characters.

- Test: `packages/core/src/lib/script/webhooks/event.test.ts`, `packages/sdk/src/verify/client.test.ts`, `packages/sdk/src/verify/pageEvent.test.ts`
- Level: unit

#### EVT-3 · The request

An event is sent to a URL as one HTTP `POST` with the header `content-type: application/json` and
the envelope's JSON as its body. A response with a status from 200 to 299 delivers it; its body is
not read. Anything else fails it with a reason: `redirect <status>` for a status from 300 to 399,
which is never followed; `status <status>` for any other status; `timeout` when no response arrives
within the attempt's time (DLV-1); and `network: <message>` when the request fails otherwise.

- Test: `packages/core/src/lib/script/webhooks/delivery.server.test.ts`, `packages/core/e2e/webhooks.test.ts`
- Level: unit, e2e

### Delivery

#### DLV-1 · Delivering an event

Delivering an event to a list of URLs reads, once each and in this order, the governing security
policy (`signing.md` POL-3) and the delivery settings (HKS-2), and then signs one envelope (EVT-1).
When the policy cannot be read, no request is sent and every URL fails with
`security-policy/unreachable: <message>`; while it is damaged, with `security-policy/damaged`; and
when the envelope cannot be signed, with `unsigned: <message>`. The first of these, in that order,
is the reason. The list is first cut to its first 16 distinct URLs, as PGE-18 bounds it: a URL
given twice is told once, and each URL after the 16th distinct one is sent nothing and fails with
`too-many-urls`. Each URL is then checked by itself. A URL that has more than 2048 characters, does
not parse as an absolute URL whose scheme is `https:` or `http:`, or has a user name or password
(the rules of `components.md` PGE-18) is sent nothing and fails with `invalid-url`. A URL whose
origin is not in the policy's `webhookOrigins` is sent nothing and fails with
`origin-not-allowed: <origin>`. Every other URL is sent the envelope, all at once, each by itself:

```pseudo
deadline = start + budgetSeconds
for attempt in 1..attempts:
  send (EVT-3), abandoned after min(attemptTimeoutSeconds, deadline − now)
  if delivered: return delivered
  if attempt = attempts: stop
  delay = backoffMilliseconds × 2^(attempt − 1)
  if now + delay >= deadline: stop
  wait delay
  if now >= deadline: stop
fail with the reason of the last attempt
```

Delivering answers `{ delivered: string[], failed: Array<{ url: string, reason: string }> }`, each
list in the order of the URLs given, each distinct URL once, and throws for none of the failures this statement names.

- Test: `packages/core/src/lib/script/webhooks/delivery.server.test.ts`, `packages/core/src/lib/script/webhooks/pageBuilt.server.test.ts`, `packages/core/e2e/webhooks.test.ts`
- Level: unit, e2e

#### DLV-2 · The delivery record

Before the first request of a delivery to at least one URL, its record is written to
`.genoacms/webhooks/deliveries/<deliveryId>.json` in the default bucket, as JSON, unsigned, only if
no record of that name exists:

```ts
interface DeliveryRecord {
  deliveryId: string
  event: { event: 'page.built', page: string, treeDigest: string }   // EVT-1 without deliveryId and sentAt
  createdAt: string                                                  // ISO 8601: when the record was first written
  outstanding: Array<{ url: string, reason: string, at: string }>    // at: ISO 8601, when the reason was recorded
}
```

A record **matches** this statement when it is a JSON object with exactly these members: `deliveryId`
a lowercase version 4 UUID (EVT-1) equal to the file's name without `.json`; `event` an object with
exactly `event`, equal to `page.built`, `page`, a non-empty string, and `treeDigest`, 64 lowercase
hexadecimal characters (EVT-2); `createdAt` a string that `new Date(createdAt).toISOString()`
returns unchanged; and `outstanding` a non-empty array of objects, each with exactly `url`, `reason`
and `at`, strings, `at` of the same form as `createdAt`, and no two with the same `url`.

It first lists every URL with the reason `pending`. When the delivery ends, the record is deleted if
every URL was delivered, and otherwise rewritten with only the URLs that failed, each with its
reason. A delivery that sent nothing because the policy could not be read or was damaged, or the
envelope could not be signed (DLV-1), ends too, and rewrites the record with that reason for every
URL. A failure to write the record first sends nothing: every URL fails with
`record-unwritten: <message>`. A failure to delete or rewrite it afterwards is logged as
`[genoacms:webhooks] delivery <deliveryId> ended but its record was not updated: <message>`, and
leaves the answer as it is.

- Test: `packages/core/src/lib/script/webhooks/pageBuilt.server.test.ts`, `packages/core/src/lib/script/webhooks/records.server.test.ts`
- Level: unit

#### DLV-3 · Resending

Resending names a delivery by its `deliveryId`, never a URL. A value that is not a lowercase version
4 UUID (EVT-1) fails with `webhooks/no-such-delivery: <deliveryId>` before anything is read.
Otherwise it reads the record's file, with its version; an absent one fails with
`webhooks/no-such-delivery: <deliveryId>`, and one that is not JSON or does not match DLV-2 with
`webhooks/unreadable-delivery: <deliveryId>`. It delivers the record's event, with its `deliveryId`
and a new `sentAt`, to the record's outstanding URLs by DLV-1, without writing the record first.
Then, if every URL was delivered, it reads the record's version again and deletes the record only if
that version is still the one it read; otherwise it rewrites the record with the URLs that failed
again, each with its new reason, keeping `createdAt`, conditionally on the version it read. When the
record changed in between, or is gone, resending fails with an error whose message starts with
`conflict/modified-since:`, after the requests were sent, and leaves the record as it found it. It
answers as DLV-1.

- Test: `packages/core/src/lib/script/webhooks/records.server.test.ts`, `packages/core/e2e/webhooks.test.ts`
- Level: unit, e2e

#### DLV-4 · Deleting a failed delivery

Deleting names a delivery by its `deliveryId`; a value that is not a lowercase version 4 UUID
(EVT-1) fails with `webhooks/no-such-delivery: <deliveryId>` and touches nothing. Otherwise it
deletes `.genoacms/webhooks/deliveries/<deliveryId>.json`, whatever the file holds, a record or
not, and sends nothing. Deleting a delivery that has no file succeeds and changes nothing.

- Test: `packages/core/src/lib/script/webhooks/records.server.test.ts`, `packages/core/src/lib/script/webhooks/user.server.test.ts`, `packages/core/src/routes/(admin)/configuration/webhooks/page.server.test.ts`, `packages/core/e2e/webhooks.test.ts`
- Level: unit, e2e

### Settings

#### HKS-1 · The delivery settings

| Setting | Bounds | Default | Governs |
| :-- | :-- | --: | :-- |
| `attempts` | 1 to 5 | 3 | the requests one delivery sends to one URL at most |
| `attemptTimeoutSeconds` | 1 to 30 | 5 | how long one request may take |
| `backoffMilliseconds` | 0 to 10,000 | 1,000 | the wait before the second request; each later wait doubles |
| `budgetSeconds` | 1 to 120 | 10 | how long one delivery may take in all |

Each setting is an integer. A value that is not an integer within its bounds is refused with
`webhooks/invalid-setting: <setting> must be an integer from <min> to <max>`.

- Test: `packages/core/src/lib/script/webhooks/settings.test.ts`
- Level: unit

#### HKS-2 · Where a setting comes from

A setting is the value the `webhooks` stanza of `genoa.config` declares (`configuration.md`
LDR-23); without one, the stored settings' value (HKS-3); without one, its default (HKS-1). A
setting the stanza declares is **declared**. Each delivery (DLV-1) and each resend (DLV-3) reads the
stored settings once.

- Test: `packages/core/src/lib/script/webhooks/settings.test.ts`
- Level: unit

#### HKS-3 · The stored settings

`.genoacms/configuration/webhooks.json` in the default bucket holds the stored settings: an envelope
of the type `genoacms.webhookSettings.v1` signed with the current subordinate key, whose payload has
any of the settings of HKS-1, each within its bounds, and no other member. Nothing stored there is no
stored setting. A stored document that is not JSON, does not verify, is of another type or breaks
this statement is **damaged**, with a reason saying which; a read that fails other than with
`ObjectNotFoundError` is **unreachable**. While the stored settings are damaged or unreachable, a
delivery takes no setting from them and logs `[genoacms:webhooks] the stored webhook settings could
not be read (<reason>). Delivery uses genoa.config and the defaults until they are saved on
/configuration/webhooks.`

- Test: `packages/core/src/lib/script/webhooks/settings.server.test.ts`
- Level: unit

### The webhooks screen

#### HKS-4 · The screen

`/configuration/webhooks` is titled `Webhooks`. Loading it and each of its actions need
`config:webhooks:manage`. The configuration index, `/configuration`, shows a card `Webhooks` linking
to it only to a principal holding that permission. A card `Delivery` shows each setting of HKS-1
under its label, `Attempts`, `Time per attempt (seconds)`, `Backoff (milliseconds)` and `Budget
(seconds)`, with its bounds and its value (HKS-2): a declared setting read-only, with `Set in genoa.config`, and every
other setting as an input. While the stored settings are damaged, the card shows `The stored settings
could not be read: <reason>. Delivery uses genoa.config and the defaults until they are saved here.`
and offers the declared values and the defaults. Stored settings that are unreachable answer 503
with the reason.

- Test: `packages/core/src/lib/script/webhooks/user.server.test.ts`, `packages/core/src/routes/(admin)/configuration/webhooks/page.server.test.ts`, `packages/core/src/routes/(admin)/configuration/webhooks/DeliverySettings.browser.test.ts`, `packages/core/e2e/webhooks.test.ts`
- Level: unit, e2e

#### HKS-5 · Saving the settings

`Save` submits the form action `save` with each setting that is not declared, and `version`, the
version of the stored document the screen read, damaged or not, and empty when nothing was stored. It
writes the stored settings (HKS-3) holding exactly the submitted settings that are not declared,
conditionally on `version`, and only if nothing is stored when `version` is empty, replacing a
damaged document. The screen then shows `Settings saved`, or `Settings not saved` with the reason. A
value HKS-1 refuses, and a document changed since it was read, or stored since the screen read none,
fail with 409 `{ reason }` and write nothing; the reason of a changed document starts with
`conflict/modified-since:`. A submitted field that is blank is left out of the stored settings, so
the declared value or the default applies (HKS-2); one that is not a number is a value that is not an
integer, never 0. A submitted value of a declared setting is ignored.

- Test: `packages/core/src/lib/script/webhooks/settings.server.test.ts`, `packages/core/src/lib/script/webhooks/user.server.test.ts`, `packages/core/src/routes/(admin)/configuration/webhooks/page.server.test.ts`, `packages/core/e2e/webhooks.test.ts`
- Level: unit, e2e

#### HKS-6 · Failed deliveries

Under `Failed deliveries`, the screen lists every record of `.genoacms/webhooks/deliveries/`
(DLV-2), newest `createdAt` first: a card per record, headed by its page's name, showing its event,
its `deliveryId`, its `createdAt`, and each outstanding URL with its reason, and a button `Resend`
that submits the form action `resend` with the field `deliveryId` (DLV-3). The screen then shows
`Delivered to every URL`, and the card leaves the list, or `Delivery failed for <failed> of <sent>
URLs`, and the card shows the new reasons. Each card also has a button `Delete`, which submits the
form action `delete` with the field `deliveryId` (DLV-4); the screen then shows `Delivery deleted`,
and the card leaves the list. A file there that is not JSON or does not match DLV-2 is listed by its name as
`unreadable`, without `Resend`, and with `Delete` when its name is `<deliveryId>.json`, a lowercase
version 4 UUID before `.json`. With no file there, the screen shows `No failed deliveries.` A file
gone between the listing and its read is left out. When the directory cannot be listed, or a file in
it cannot be read for another reason than its absence, loading the screen answers 503 with the
reason. Each action
checks `config:webhooks:manage` (HKS-4) before it reads its fields, and is refused with 403
`{ reason: 'permission-denied' }` without it. A missing or empty `deliveryId` then fails with 400 `{ reason: 'webhooks/delivery-id-required' }`, and a
refusal of DLV-3 or DLV-4 with 409 `{ reason }`.

- Test: `packages/core/src/lib/script/webhooks/user.server.test.ts`, `packages/core/src/routes/(admin)/configuration/webhooks/page.server.test.ts`, `packages/core/src/routes/(admin)/configuration/webhooks/FailedDelivery.browser.test.ts`, `packages/core/e2e/webhooks.test.ts`
- Level: unit, e2e
