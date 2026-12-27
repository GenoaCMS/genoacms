---
type: architecture
title: Composition webhooks
namespace: WEBHOOKS
codes: [EVENT, DELIVERY, SETTINGS]
verified: ea57a18c
---

# Composition webhooks

## Overview

A composition webhook tells a consuming site that a composition was built, so that a site which renders ahead of
time, or caches, can rebuild without polling. Building a composition (`components/` COMPONENTS.TREE-1) writes the
signed tree; when the composition lists webhook URLs (`components/` COMPONENTS.COMPOSITION-18), the build then sends each
of them a signed **event**: an envelope (`signing.md` SIGNING.ENVELOPE-1) naming the composition, the build and a
digest of the tree. A receiver verifies it with `@genoacms/sdk` and the key registry it already
reads, and fetches the tree it names.

This document covers the event (EVENT), its delivery, the record of a delivery that has not reached
every URL and resending it (DELIVERY), and the delivery settings with their screen (SETTINGS). Where a composition
keeps its URLs, and who may set them, is `components/` COMPONENTS.COMPOSITION-18; which origins a URL may have is
the security policy's `webhookOrigins` (`signing.md` SIGNING.POLICY-1); how a receiver verifies an event is
`signing.md` SIGNING.VERIFY-4.

```mermaid
flowchart LR
  build["composition build (components/ COMPONENTS.TREE-1, COMPONENTS.TREE-6)"] -->|event, URLs| deliver
  subgraph webhooks [Composition webhooks]
    deliver["delivery (DELIVERY-1)"]
    record[(".genoacms/webhooks/deliveries/&lt;deliveryId&gt;.json<br/>the delivery record (DELIVERY-2)")]
    screen["/configuration/webhooks (SETTINGS-4 to SETTINGS-6)"]
    stored[(".genoacms/configuration/webhooks.json<br/>stored settings (SETTINGS-3)")]
  end
  policy[".genoacms/security/policy.json<br/>webhookOrigins (SIGNING.POLICY-1)"] -->|allowed origins| deliver
  stanza["genoa.config: webhooks stanza (CONFIG.LOADER-23)"] -->|declared settings, bind| deliver
  stored -->|settings it leaves out| deliver
  deliver -->|written before, settled after| record
  deliver -->|"POST, signed event (EVENT-1, EVENT-3)"| receiver[Consuming site]
  screen -->|save| stored
  screen -->|list, resend: DELIVERY-3| record
  key["current subordinate key (SIGNING.REGISTRY-7)"] -->|signs| deliver
  receiver -->|"verify (SIGNING.VERIFY-4), fetch the tree"| tree[".genoacms/compositions/readables/&lt;name&gt;"]
```

Out of scope: an event for anything but a composition build (U-1); a queue, a worker or any delivery
after the build's request ends (U-4); and what a receiver does with an event.

### Use cases

```mermaid
flowchart LR
  admin[Administrator]
  site[Consuming site]
  subgraph core [GenoaCMS core]
    J-1([Configure webhook delivery])
    J-2([Resend or delete a failed delivery])
    J-3([Receive a composition event])
  end
  admin --- J-1 & J-2
  J-2 --- site
  site --- J-3
```

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| J-1 | Configure webhook delivery | Administrator | |
| J-2 | Resend or delete a failed delivery | Administrator, Consuming site | |
| J-3 | Receive a composition event | Consuming site | |

Sending events when a composition is built is a scenario of building it: `components/` COMPONENTS.J-6b and COMPONENTS.J-6c.

### Open findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-1 | **Two resends at once, a resend and a delete, or a resend while its build is still delivering, can lose a failure record, so a URL that never got the event drops off `Failed deliveries`.** Breaks the intent of DELIVERY-3. The storage contract has no conditional delete and `uploadObject` returns no version (`components/` COMPONENTS.F-21), so neither DELIVERY-3's delete nor DELIVERY-2's final write can be conditional. Found 2026-12-13 while drafting RFC-0065. | open, deferred by the user 2026-12-13 |

## Specification

### The event

#### WEBHOOKS.EVENT-1 · A composition event

An event is an envelope (`signing.md` SIGNING.ENVELOPE-1) of the type `genoacms.compositionWebhook.v1`, signed with the
current subordinate key (SIGNING.REGISTRY-7), whose payload has these members and no other:

```ts
interface CompositionEvent {
  event: 'composition.built'
  deliveryId: string     // a random version 4 UUID (RFC 9562), lowercase
  composition: string           // the composition's name (components.md COMPONENTS.COMPOSITION-11)
  treeDigest: string     // EVENT-2
  sentAt: string         // ISO 8601 in UTC with milliseconds: when this envelope was signed
}
```

One build has one `deliveryId`, carried by the envelope sent to each of the composition's URLs and by every
resend of it (DELIVERY-3). Each envelope signed has its own `sentAt`.

- Test: `packages/core/src/lib/script/webhooks/event.test.ts`, `packages/core/e2e/webhooks.test.ts`
- Level: unit, e2e

#### WEBHOOKS.EVENT-2 · The tree digest

`treeDigest` is the SHA-256 of the UTF-8 bytes of the RFC 8785 canonical form of the payload of the
tree the build wrote (`components.md` COMPONENTS.TREE-1), as 64 lowercase hexadecimal characters.

- Test: `packages/core/src/lib/script/webhooks/event.test.ts`, `packages/sdk/src/verify/client.test.ts`, `packages/sdk/src/verify/compositionEvent.test.ts`
- Level: unit

#### WEBHOOKS.EVENT-3 · The request

An event is sent to a URL as one HTTP `POST` with the header `content-type: application/json` and
the envelope's JSON as its body. A response with a status from 200 to 299 delivers it; its body is
not read. Anything else fails it with a reason: `redirect <status>` for a status from 300 to 399,
which is never followed; `status <status>` for any other status; `timeout` when no response arrives
within the attempt's time (DELIVERY-1); and `network: <message>` when the request fails otherwise.

- Test: `packages/core/src/lib/script/webhooks/delivery.server.test.ts`, `packages/core/e2e/webhooks.test.ts`
- Level: unit, e2e

### Delivery

#### WEBHOOKS.DELIVERY-1 · Delivering an event

Delivering an event to a list of URLs reads, once each and in this order, the governing security
policy (`signing.md` SIGNING.POLICY-3) and the delivery settings (SETTINGS-2), and then signs one envelope (EVENT-1).
When the policy cannot be read, no request is sent and every URL fails with
`security-policy/unreachable: <message>`; while it is damaged, with `security-policy/damaged`; and
when the envelope cannot be signed, with `unsigned: <message>`. The first of these, in that order,
is the reason. The list is first cut to its first 16 distinct URLs, as COMPONENTS.COMPOSITION-18 bounds it: a URL
given twice is told once, and each URL after the 16th distinct one is sent nothing and fails with
`too-many-urls`. Each URL is then checked by itself. A URL that has more than 2048 characters, does
not parse as an absolute URL whose scheme is `https:` or `http:`, or has a user name or password
(the rules of `components.md` COMPONENTS.COMPOSITION-18) is sent nothing and fails with `invalid-url`. A URL whose
origin is not in the policy's `webhookOrigins` is sent nothing and fails with
`origin-not-allowed: <origin>`. Every other URL is sent the envelope, all at once, each by itself:

```pseudo
deadline = start + budgetSeconds
for attempt in 1..attempts:
  send (EVENT-3), abandoned after min(attemptTimeoutSeconds, deadline − now)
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

- Test: `packages/core/src/lib/script/webhooks/delivery.server.test.ts`, `packages/core/src/lib/script/webhooks/compositionBuilt.server.test.ts`, `packages/core/e2e/webhooks.test.ts`
- Level: unit, e2e

#### WEBHOOKS.DELIVERY-2 · The delivery record

Before the first request of a delivery to at least one URL, its record is written to
`.genoacms/webhooks/deliveries/<deliveryId>.json` in the default bucket, as JSON, unsigned, only if
no record of that name exists:

```ts
interface DeliveryRecord {
  deliveryId: string
  event: { event: 'composition.built', composition: string, treeDigest: string }   // EVENT-1 without deliveryId and sentAt
  createdAt: string                                                  // ISO 8601: when the record was first written
  outstanding: Array<{ url: string, reason: string, at: string }>    // at: ISO 8601, when the reason was recorded
}
```

A record **matches** this statement when it is a JSON object with exactly these members: `deliveryId`
a lowercase version 4 UUID (EVENT-1) equal to the file's name without `.json`; `event` an object with
exactly `event`, equal to `composition.built`, `composition`, a non-empty string, and `treeDigest`, 64 lowercase
hexadecimal characters (EVENT-2); `createdAt` a string that `new Date(createdAt).toISOString()`
returns unchanged; and `outstanding` a non-empty array of objects, each with exactly `url`, `reason`
and `at`, strings, `at` of the same form as `createdAt`, and no two with the same `url`.

It first lists every URL with the reason `pending`. When the delivery ends, the record is deleted if
every URL was delivered, and otherwise rewritten with only the URLs that failed, each with its
reason. A delivery that sent nothing because the policy could not be read or was damaged, or the
envelope could not be signed (DELIVERY-1), ends too, and rewrites the record with that reason for every
URL. A failure to write the record first sends nothing: every URL fails with
`record-unwritten: <message>`. A failure to delete or rewrite it afterwards is logged as
`[genoacms:webhooks] delivery <deliveryId> ended but its record was not updated: <message>`, and
leaves the answer as it is.

- Test: `packages/core/src/lib/script/webhooks/compositionBuilt.server.test.ts`, `packages/core/src/lib/script/webhooks/records.server.test.ts`
- Level: unit

#### WEBHOOKS.DELIVERY-3 · Resending

Resending names a delivery by its `deliveryId`, never a URL. A value that is not a lowercase version
4 UUID (EVENT-1) fails with `webhooks/no-such-delivery: <deliveryId>` before anything is read.
Otherwise it reads the record's file, with its version; an absent one fails with
`webhooks/no-such-delivery: <deliveryId>`, and one that is not JSON or does not match DELIVERY-2 with
`webhooks/unreadable-delivery: <deliveryId>`. It delivers the record's event, with its `deliveryId`
and a new `sentAt`, to the record's outstanding URLs by DELIVERY-1, without writing the record first.
Then, if every URL was delivered, it reads the record's version again and deletes the record only if
that version is still the one it read; otherwise it rewrites the record with the URLs that failed
again, each with its new reason, keeping `createdAt`, conditionally on the version it read. When the
record changed in between, or is gone, resending fails with an error whose message starts with
`conflict/modified-since:`, after the requests were sent, and leaves the record as it found it. It
answers as DELIVERY-1.

- Test: `packages/core/src/lib/script/webhooks/records.server.test.ts`, `packages/core/e2e/webhooks.test.ts`
- Level: unit, e2e

#### WEBHOOKS.DELIVERY-4 · Deleting a failed delivery

Deleting names a delivery by its `deliveryId`; a value that is not a lowercase version 4 UUID
(EVENT-1) fails with `webhooks/no-such-delivery: <deliveryId>` and touches nothing. Otherwise it
deletes `.genoacms/webhooks/deliveries/<deliveryId>.json`, whatever the file holds, a record or
not, and sends nothing. Deleting a delivery that has no file succeeds and changes nothing.

- Test: `packages/core/src/lib/script/webhooks/records.server.test.ts`, `packages/core/src/lib/script/webhooks/user.server.test.ts`, `packages/core/src/routes/(admin)/configuration/webhooks/page.server.test.ts`, `packages/core/e2e/webhooks.test.ts`
- Level: unit, e2e

### Settings

#### WEBHOOKS.SETTINGS-1 · The delivery settings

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

#### WEBHOOKS.SETTINGS-2 · Where a setting comes from

A setting is the value the `webhooks` stanza of `genoa.config` declares (`configuration.md`
CONFIG.LOADER-23); without one, the stored settings' value (SETTINGS-3); without one, its default (SETTINGS-1). A
setting the stanza declares is **declared**. Each delivery (DELIVERY-1) and each resend (DELIVERY-3) reads the
stored settings once.

- Test: `packages/core/src/lib/script/webhooks/settings.test.ts`
- Level: unit

#### WEBHOOKS.SETTINGS-3 · The stored settings

`.genoacms/configuration/webhooks.json` in the default bucket holds the stored settings: an envelope
of the type `genoacms.webhookSettings.v1` signed with the current subordinate key, whose payload has
any of the settings of SETTINGS-1, each within its bounds, and no other member. Nothing stored there is no
stored setting. A stored document that is not JSON, does not verify, is of another type or breaks
this statement is **damaged**, with a reason saying which; a read that fails other than with
`ObjectNotFoundError` is **unreachable**. While the stored settings are damaged or unreachable, a
delivery takes no setting from them and logs `[genoacms:webhooks] the stored webhook settings could
not be read (<reason>). Delivery uses genoa.config and the defaults until they are saved on
/configuration/webhooks.`

- Test: `packages/core/src/lib/script/webhooks/settings.server.test.ts`
- Level: unit

### The webhooks screen

#### WEBHOOKS.SETTINGS-4 · The screen

`/configuration/webhooks` is titled `Webhooks`. Loading it and each of its actions need
`config:webhooks:manage`. The configuration index, `/configuration`, shows a card `Webhooks` linking
to it only to a principal holding that permission. A card `Delivery` shows each setting of SETTINGS-1
under its label, `Attempts`, `Time per attempt (seconds)`, `Backoff (milliseconds)` and `Budget
(seconds)`, with its bounds and its value (SETTINGS-2): a declared setting read-only, with `Set in genoa.config`, and every
other setting as an input. While the stored settings are damaged, the card shows `The stored settings
could not be read: <reason>. Delivery uses genoa.config and the defaults until they are saved here.`
and offers the declared values and the defaults. Stored settings that are unreachable answer 503
with the reason.

- Test: `packages/core/src/lib/script/webhooks/user.server.test.ts`, `packages/core/src/routes/(admin)/configuration/webhooks/page.server.test.ts`, `packages/core/src/routes/(admin)/configuration/webhooks/DeliverySettings.browser.test.ts`, `packages/core/e2e/webhooks.test.ts`
- Level: unit, e2e

#### WEBHOOKS.SETTINGS-5 · Saving the settings

`Save` submits the form action `save` with each setting that is not declared, and `version`, the
version of the stored document the screen read, damaged or not, and empty when nothing was stored. It
writes the stored settings (SETTINGS-3) holding exactly the submitted settings that are not declared,
conditionally on `version`, and only if nothing is stored when `version` is empty, replacing a
damaged document. The screen then shows `Settings saved`, or `Settings not saved` with the reason. A
value SETTINGS-1 refuses, and a document changed since it was read, or stored since the screen read none,
fail with 409 `{ reason }` and write nothing; the reason of a changed document starts with
`conflict/modified-since:`. A submitted field that is blank is left out of the stored settings, so
the declared value or the default applies (SETTINGS-2); one that is not a number is a value that is not an
integer, never 0. A submitted value of a declared setting is ignored.

- Test: `packages/core/src/lib/script/webhooks/settings.server.test.ts`, `packages/core/src/lib/script/webhooks/user.server.test.ts`, `packages/core/src/routes/(admin)/configuration/webhooks/page.server.test.ts`, `packages/core/e2e/webhooks.test.ts`
- Level: unit, e2e

#### WEBHOOKS.SETTINGS-6 · Failed deliveries

Under `Failed deliveries`, the screen lists every record of `.genoacms/webhooks/deliveries/`
(DELIVERY-2), newest `createdAt` first: a card per record, headed by its composition's name, showing its event,
its `deliveryId`, its `createdAt`, and each outstanding URL with its reason, and a button `Resend`
that submits the form action `resend` with the field `deliveryId` (DELIVERY-3). The screen then shows
`Delivered to every URL`, and the card leaves the list, or `Delivery failed for <failed> of <sent>
URLs`, and the card shows the new reasons. Each card also has a button `Delete`, which submits the
form action `delete` with the field `deliveryId` (DELIVERY-4); the screen then shows `Delivery deleted`,
and the card leaves the list. A file there that is not JSON or does not match DELIVERY-2 is listed by its name as
`unreadable`, without `Resend`, and with `Delete` when its name is `<deliveryId>.json`, a lowercase
version 4 UUID before `.json`. With no file there, the screen shows `No failed deliveries.` A file
gone between the listing and its read is left out. When the directory cannot be listed, or a file in
it cannot be read for another reason than its absence, loading the screen answers 503 with the
reason. Each action
checks `config:webhooks:manage` (SETTINGS-4) before it reads its fields, and is refused with 403
`{ reason: 'permission-denied' }` without it. A missing or empty `deliveryId` then fails with 400 `{ reason: 'webhooks/delivery-id-required' }`, and a
refusal of DELIVERY-3 or DELIVERY-4 with 409 `{ reason }`.

- Test: `packages/core/src/lib/script/webhooks/user.server.test.ts`, `packages/core/src/routes/(admin)/configuration/webhooks/page.server.test.ts`, `packages/core/src/routes/(admin)/configuration/webhooks/FailedDelivery.browser.test.ts`, `packages/core/e2e/webhooks.test.ts`
- Level: unit, e2e

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-1 | The event is an envelope, verified as every other document is | EVENT-1, SIGNING.VERIFY-4 | [why](webhooks.background.md#d-1) |
| D-2 | The event carries a digest of the tree, not the tree | EVENT-2 | [why](webhooks.background.md#d-2) |
| D-3 | An origin is checked when the URL is set and again when anything is sent | DELIVERY-1, COMPONENTS.COMPOSITION-18 | [why](webhooks.background.md#d-3) |
| D-4 | A redirect is a failure, never followed | EVENT-3 | [why](webhooks.background.md#d-4) |
| D-5 | One delivery has a total time, and its URLs are sent to at once | DELIVERY-1, SETTINGS-1 | [why](webhooks.background.md#d-5) |
| D-6 | The record is written before the first request, and settled after the last | DELIVERY-2 | [why](webhooks.background.md#d-6) |
| D-7 | The record is not signed, and resending checks its URLs again | DELIVERY-3 | [why](webhooks.background.md#d-7) |
| D-8 | A declared setting wins over the stored one | SETTINGS-2 | [why](webhooks.background.md#d-8) |
| D-9 | Stored settings that cannot be read fall back, they do not fail closed | SETTINGS-3 | [why](webhooks.background.md#d-9) |
| D-10 | An event names its kind | EVENT-1 | [why](webhooks.background.md#d-10) |

## Scenarios

### WEBHOOKS.J-1a · An administrator changes the delivery settings

SETTINGS-4, SETTINGS-5, SETTINGS-2.

```mermaid
sequenceDiagram
  actor A as Administrator
  participant C as Core
  participant S as Default bucket
  A->>C: GET /configuration/webhooks
  C->>S: read the stored settings (SETTINGS-3)
  C-->>A: each setting, its bounds and its value, declared ones locked (SETTINGS-4, SETTINGS-2)
  A->>C: Save, with the settings not declared, and version (SETTINGS-5)
  C->>S: write them, signed, if the version still matches (SETTINGS-5)
  C-->>A: Settings saved
```

### WEBHOOKS.J-1b · A setting declared in `genoa.config` is locked

SETTINGS-2, SETTINGS-4. The screen shows its value
read-only with `Set in genoa.config`, and saving leaves it out of the stored settings.

### WEBHOOKS.J-2a · An administrator resends a delivery, and it arrives

SETTINGS-6, DELIVERY-3, DELIVERY-1, EVENT-1.

```mermaid
sequenceDiagram
  actor A as Administrator
  participant C as Core
  participant S as Default bucket
  participant R as Consuming site
  A->>C: GET /configuration/webhooks
  C->>S: list .genoacms/webhooks/deliveries/
  C-->>A: each failed delivery: composition, event, deliveryId, URLs and reasons (SETTINGS-6)
  A->>C: Resend (?/resend deliveryId) (SETTINGS-6)
  C->>S: read the record (DELIVERY-3)
  C->>C: sign the event again: same deliveryId, new sentAt (DELIVERY-3, EVENT-1)
  C->>R: POST the event to each outstanding URL (DELIVERY-1)
  R-->>C: 2xx
  C->>S: delete the record (DELIVERY-3)
  C-->>A: Delivered to every URL, the card leaves the list (SETTINGS-6)
```

### WEBHOOKS.J-2b · A resend fails again

DELIVERY-3, DELIVERY-1, SETTINGS-6.

```mermaid
sequenceDiagram
  actor A as Administrator
  participant C as Core
  participant S as Default bucket
  participant R as Consuming site
  A->>C: Resend (?/resend deliveryId)
  C->>R: POST the event (DELIVERY-1)
  R-->>C: 503, until the attempts or the budget run out (DELIVERY-1)
  C->>S: rewrite the record with the new reasons (DELIVERY-3)
  C-->>A: Delivery failed for 1 of 1 URLs, the card showing status 503 (SETTINGS-6)
```

### WEBHOOKS.J-2c · An administrator deletes a failed delivery whose receiver is gone

SETTINGS-6, DELIVERY-3, DELIVERY-4.

```mermaid
sequenceDiagram
  actor A as Administrator
  participant C as Core
  participant S as Default bucket
  A->>C: Resend (?/resend deliveryId) (SETTINGS-6)
  C->>C: the origin is no longer listed: nothing is sent (DELIVERY-3, DELIVERY-1)
  C->>S: rewrite the record with origin-not-allowed (DELIVERY-3)
  C-->>A: Delivery failed for 1 of 1 URLs, the card showing origin-not-allowed (SETTINGS-6)
  A->>C: Delete (?/delete deliveryId) (SETTINGS-6)
  C->>S: delete the record's file (DELIVERY-4)
  C-->>A: Delivery deleted, the card leaves the list (SETTINGS-6)
```

### WEBHOOKS.J-3a · A consuming site receives an event and rebuilds

SIGNING.VERIFY-4, EVENT-2.

```mermaid
sequenceDiagram
  participant C as Core
  participant R as Consuming site
  participant S as Default bucket
  C->>R: POST, the event's envelope as JSON
  R->>R: verifier.compositionEvent: verify, read the event (SIGNING.VERIFY-4)
  R-->>C: 2xx
  R->>S: verifier.compositionTree(composition), then compositionTreeDigest(tree) (SIGNING.VERIFY-4, EVENT-2)
  R->>R: the digest equals treeDigest: render the composition
  Note over R: a digest that differs means the composition was built again since, the newer event follows
```

### WEBHOOKS.J-3b · A forged or altered event is refused

SIGNING.VERIFY-4. An envelope that a subordinate key of the
registry did not sign, or whose payload was changed after signing, verifies to `{ valid: false }`,
and the receiver acts on nothing in it.
