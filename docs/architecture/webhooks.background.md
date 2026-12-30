---
type: background
---

# Composition webhooks: background

Why [`webhooks.md`](webhooks.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-1

**The event is an envelope, verified as every other document is (EVENT-1, SIGNING.VERIFY-4).** It is
signed by the current subordinate key and resolved by the receiver through the key registry.
*Why:* a consuming site already holds the root public key and verifies trees and publications with
the SDK; an HMAC would add a shared secret per URL to store, show once, rotate and revoke, beside a
key registry that already does all four.
*Cost:* a receiver that does not use the SDK has to implement ML-DSA-65, RFC 8785 and the registry
to verify. A hosted build hook that cannot verify anything (a deploy hook of a hosting platform)
relies on its URL staying secret, which is why only publishers see the URLs (`components/` COMPONENTS.D-28).

### D-2

**The event carries a digest of the tree, not the tree (EVENT-2).**
*Why:* the receiver fetches and verifies the tree through the SDK anyway, and a tree can be large;
sending it to every URL, and keeping it in every record, would copy the composition for nothing. The
digest lets a receiver tell whether the tree it fetched is the one this event announced or a later
build's.
*Cost:* a receiver needs a second request, and computes the digest with the SDK
(`compositionTreeDigest`), since it is taken over the canonical form.

### D-3

**An origin is checked when the URL is set and again when anything is sent (DELIVERY-1, `components/` COMPONENTS.COMPOSITION-18).**
*Why:* the policy may narrow after a URL was set, and the composition entry and the delivery record are
unsigned, so whoever can write the bucket can put a URL in either. The check when sending is the
one that holds; the check when setting tells the publisher at once.
*Cost:* a URL accepted once fails with `origin-not-allowed` after its origin leaves the list, until
it is listed again or the URL is removed.

### D-4

**A redirect is a failure, never followed (EVENT-3).**
*Why:* a listed origin answering with a redirect to an address inside the deployment's network would
carry the request past the allowlist.
*Cost:* a receiver behind a redirect, from `http:` to `https:` or to a trailing slash, fails until
its URL names the final location; the reason `redirect 301` says so.

### D-5

**One delivery has a total time, and its URLs are sent to at once (DELIVERY-1, SETTINGS-1).**
*Why:* the publisher waits on the build's request, and a serverless platform ends a request at its
timeout. A bound the operator can set beside that timeout keeps the build's answer, and the record,
inside it. Sending to every URL at once keeps the time of a delivery the time of its slowest URL.
*Cost:* building a composition with webhooks takes up to `budgetSeconds` longer. A receiver slower than the
budget never gets the event in time and is resent by hand. A `budgetSeconds` above the platform's
request timeout lets the platform end the request first, which DELIVERY-2 makes visible but cannot
prevent.

### D-6

**The record is written before the first request, and settled after the last (DELIVERY-2).**
*Why:* a request the platform ends at its timeout, or a process that dies, would otherwise lose the
failures it was about to record. Written first, an interrupted delivery stays listed, its URLs
`pending`.
*Cost:* two writes per build with webhooks, the record and its deletion. A URL listed as `pending`
may have received the event, and resending sends it again: delivery is at least once, and a receiver
treats a `deliveryId` it has seen as seen.

### D-7

**The record is not signed, and resending checks its URLs again (DELIVERY-3).**
*Why:* the record keeps a URL out of the client's hands (U-5); against whoever can write the
bucket, the policy's check when sending already bounds where a request can go, and the composition entry the
URLs came from is unsigned as well (`components/` COMPONENTS.COMPOSITION-1).
*Cost:* whoever can write the bucket can plant a record, and an administrator pressing `Resend`
sends a correctly signed event, with a composition and digest of the planter's choice, to a listed origin.
The screen shows a record's composition, event and URLs before `Resend`.

### D-8

**A declared setting wins over the stored one (SETTINGS-2).** The stored settings fill only what
the config leaves out.
*Why:* the delivery settings are facts of the deployment: the budget has to fit inside the
platform's request timeout, which the operator sets when deploying, so what the deployment declares
binds. The security policy is the other way round (SIGNING.POLICY-1, `contracts/authentication.md` CONTRACT.SIGNIN-11):
its stanza only seeds it, because the policy is an authority signed by the root that an
administrator tightens at runtime without deploying.
*Cost:* two precedence rules in one instance. An administrator cannot change a declared setting
without a deployment, and sees why on the screen.

### D-9

**Stored settings that cannot be read fall back, they do not fail closed (SETTINGS-3).** Delivery
uses the declared settings and the defaults.
*Why:* the settings bound effort, not authority: every value within the bounds is safe, and so are
the defaults. Failing closed would stop every webhook because one document is unreadable. The
authority, where requests may go, stays in the policy, which does fail closed (SIGNING.POLICY-3, DELIVERY-1).
*Cost:* whoever can write the bucket can reset the stored settings to the defaults by damaging the
document, and can put an older one back: the document has no sequence and no mark.

### D-10

**An event names its kind (EVENT-1).** `event` is `composition.built`, the only kind.
*Why:* a receiver dispatches on it, and another kind of composition event is then a new value of `event`
under the same document type.
*Cost:* an SDK that predates a new kind refuses an event of it as malformed (SIGNING.VERIFY-4).

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-1 | 2026-12-13: webhooks are sent for page events only, never when a component is published: a page pins its publications (`components/` COMPONENTS.D-10), so a site's output changes only when a page is built. | this document; EVENT-1 |
| U-2 | 2026-12-13: a webhook URL's origin must be in `webhookOrigins`, a member of the root-signed security policy like `fetchOrigins`, empty by default. The server sends a request from inside the deployment to a URL a publisher chose, and the page entry holding it is unsigned, so the policy is what limits where requests go (SSRF). | D-3; DELIVERY-1, `signing.md` SIGNING.POLICY-1, `components/` COMPONENTS.COMPOSITION-18 |
| U-3 | 2026-12-13: the delivery settings (attempts, the time of one attempt, the backoff, the time of a whole delivery) are a signed Tier-2 document with a screen of its own, `/configuration/webhooks`, under a permission of its own, `config:webhooks:manage`, and MAY be declared in the Tier-1 config. A declared value wins, the stored one fills what the config leaves out, and a declared value shows locked on the screen, as Tier-1 declarations do (`authorization.md` ACCESS.DECLARATION-2). | D-8; SETTINGS-1 to SETTINGS-5, `configuration.md` CONFIG.LOADER-23 |
| U-4 | 2026-12-13: an event is delivered inside the request that builds the page, with a bounded number of attempts within a total time: no queue, no background worker, no instance kept running. A failed delivery does not fail the build, since the tree is already written; the build's answer names the URLs that failed and points to the webhooks screen. | D-5; DELIVERY-1, `components/` COMPONENTS.TREE-6 |
| U-5 | 2026-12-13: a delivery that did not reach every URL is kept on the server, with its event, its page and its URLs, and listed on `/configuration/webhooks` with `Resend`, for `config:webhooks:manage` only; resending from the page editor was rejected as too complex. The server holds the URLs, not the client, so a resend cannot send a correctly signed event to a URL of the client's choosing. The record is deleted once every URL has the event. A resend signs a new envelope with the same event and `deliveryId` and a new time. | D-6, D-7; DELIVERY-2, DELIVERY-3, SETTINGS-6 |
| U-6 | 2026-12-13: the event is a signed envelope of its own type, `genoacms.pageWebhook.v1`, signed with the current subordinate key, not a request signed with a shared HMAC secret. It carries the event, the page's name, a delivery id, a time and a digest of the built tree, not the tree. | D-1, D-2; EVENT-1, EVENT-2, `signing.md` SIGNING.VERIFY-4 |
| U-7 | 2026-12-13: deleting a page will send an event too, `page.deleted`, in a change of its own; this one sends `page.built` only. | D-10; EVENT-1 |
| U-8 | 2026-12-13: the bounds of SETTINGS-1 and their defaults, at most 16 URLs a page, and `http:` origins allowed as `fetchOrigins` allows them, are the user's, confirmed as drafted. Whoever treats webhook URLs as confidential restricts who can read the default bucket, where the page entry holds them (COMPONENTS.D-28). | SETTINGS-1, COMPONENTS.COMPOSITION-18 |
| U-9 | 2026-12-13: an administrator can delete a failed delivery without resending it, for a receiver that is gone or an origin no longer allowed; otherwise its card would stay on the screen for good. The event is then delivered to nobody. | DELIVERY-4, SETTINGS-6 |
| U-10 | 2026-12-13: a page is told at most 16 URLs however its entry came to hold them; a repeated URL is told once. Clearing a settings field restores its default (or the declared value). Failed deliveries get no more than Resend and Delete: they are a convenience, not a history. | DELIVERY-1, SETTINGS-5 |

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-2 | **A principal without `config:webhooks:manage` who sends `resend` or `delete` without a `deliveryId` is told the field is missing instead of being refused.** Breaks `authorization.md` ACCESS.CHECK-1 and SETTINGS-4. The actions checked the field before the services checked the permission. Found 2026-12-14 by S-1. | fixed by amending RFC-0065: SETTINGS-6 orders the permission first |
| F-3 | **A wait that ends past the budget starts one more attempt with no time left, and its `timeout` replaces the last answer as the reason.** DELIVERY-1 checked the deadline only before the wait, so a late timer let the next attempt start at the deadline. Found 2026-12-14 by S-1. | fixed by amending RFC-0065: DELIVERY-1 stops after a wait that reaches the deadline |
| F-4 | **A record listing one URL twice stops `Failed deliveries` from rendering, so no failed delivery can be resent or deleted from the screen.** Breaks SETTINGS-6. DELIVERY-2 matched such a record, and the screen keys outstanding URLs by URL. The CMS never writes one (DELIVERY-1 tells each URL once), but a damaged or hand-edited file can hold one. Found 2026-12-14 by S-1. | fixed by amending RFC-0065: such a record does not match DELIVERY-2 and is listed `unreadable` |

## Verification

Every statement names the tests that carry its ID. The `unit` tests run in Node, and the screen's
components in Chromium (vitest browser). `packages/core/e2e/webhooks.test.ts` walks J-1a to J-2c
at `e2e` against a receiver the run serves itself.

**S-1.** 2026-12-14, falsification audit of every statement RFC-0065 adds or changes, and scenario
audit of J-3a and J-3b, at `8c10c2f4`, by an agent that wrote none of the code, with throwaway
tests in Node and Chromium. Counterexamples: F-2 to F-4. J-1a, J-1b, J-2a to J-2c,
`components/` COMPONENTS.J-6b, COMPONENTS.J-6c, COMPONENTS.J-8a and COMPONENTS.J-8b are tested only at `e2e`, and were not audited.
