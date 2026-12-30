---
title: Composition webhooks
---

A composition can list **webhook URLs**. Every time the composition is built, GenoaCMS sends each of them a signed
`composition.built` event, so a consuming site can refresh what it cached without polling.

## Setting it up

1. **Allow the origin.** Under **Configuration → Security policy**, add the receiver's origin (scheme,
   host and optional port) to **Webhook origins**. The list is empty at first, which sends nothing.
2. **Add the URL to the composition.** In the composition editor, open **Webhooks**, add the URL and save. This needs
   `compositions:publish`. A composition lists at most 16 URLs, each `https:` or `http:`, without a user name or
   password. Agents do the same with [`set_webhook_urls`](/reference/mcp).

## What a receiver gets

A `POST` with `content-type: application/json`, whose body is a signed envelope:

```json
{
  "alg": "ML-DSA-65",
  "keyId": "…",
  "type": "genoacms.compositionWebhook.v1",
  "payload": {
    "event": "composition.built",
    "deliveryId": "3f2b8c1a-5d6e-4f70-8a9b-0c1d2e3f4a5b",
    "composition": "home",
    "treeDigest": "…",
    "sentAt": "2026-12-13T10:00:00.000Z"
  },
  "signature": "…"
}
```

`treeDigest` is the SHA-256, in hex, of the built tree. The event carries no composition content: fetch the
tree and verify it like any other.

Answer with any `2xx` status. A redirect is not followed and counts as a failure.

## Verifying an event

Verify it with the SDK and the same root public key that verifies your compositions, then fetch the tree it
names:

```ts
import { Verifier, httpSource, compositionTreeDigest } from '@genoacms/sdk/verify'

const verifier = new Verifier({ rootPublicKey, source: httpSource(baseURL) })

async function receive (request: Request): Promise<Response> {
  const event = await verifier.compositionEvent(await request.json())
  if (!event.valid) return new Response(event.reason, { status: 400 })

  const tree = await verifier.compositionTree(event.value.composition)
  if (tree?.valid !== true) return new Response('tree not verified', { status: 502 })

  if (compositionTreeDigest(tree.value) === event.value.treeDigest) {
    // the tree is the one this event announced
  }
  return new Response(null, { status: 204 })
}
```

A digest that differs means the composition was built again since the event was sent.

## What a receiver must expect

- **The same event more than once.** A delivery retried or resent keeps its `deliveryId`. Remember the
  ids you have handled.
- **Events out of order**, or an old event replayed. The signature says who sent an event, not when it
  arrived. Treat an event as a hint to re-read the tree, never as the new content.
- **No event at all.** Delivery happens while the composition is being built; nothing keeps retrying in the
  background.

## Delivery, retries and failures

Building waits for delivery and succeeds whatever its outcome. When a URL fails, the editor shows a
warning naming it with the reason, and the delivery is kept under
**Configuration → Webhooks** (`config:webhooks:manage`), where an administrator can resend or delete
it.

| Setting | Default | Bounds |
| :--- | :--- | :--- |
| Attempts | 3 | 1 to 5 |
| Time per attempt (seconds) | 5 | 1 to 30 |
| Backoff (milliseconds), doubled after each attempt | 1000 | 0 to 10000 |
| Budget (seconds) for a whole delivery | 10 | 1 to 120 |

Set them on that screen, or declare them in `genoa.config`, which locks them on the screen:

```ts
webhooks: { attempts: 3, attemptTimeoutSeconds: 5, backoffMilliseconds: 1000, budgetSeconds: 10 }
```

`security.webhookOrigins` in `genoa.config` gives the origins of a new instance's security policy.
