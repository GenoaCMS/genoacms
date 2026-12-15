---
'@genoacms/core': minor
'@genoacms/config': minor
'@genoacms/internal': minor
'@genoacms/sdk': minor
---

Page webhooks: building a page sends a signed `page.built` event to the page's webhook URLs, at most 16, so a site rendered ahead of time learns what to render again (RFC-0065). URLs are set in the page's `Webhooks` dialog, or by an agent with `set_webhook_urls`. A failed delivery never fails the build: it is listed on `/configuration/webhooks`, where it can be sent again or deleted.

An event is sent only to an origin the security policy lists in `webhookOrigins`, which is empty by default. The configuration accepts `security.webhookOrigins`, and a `webhooks` stanza with `attempts`, `attemptTimeoutSeconds`, `backoffMilliseconds` and `budgetSeconds`; a setting declared there cannot be changed on the screen. The screen requires the new permission `config:webhooks:manage`.

In the SDK, `verifier.pageEvent` verifies and reads a received event, and `pageTreeDigest` gives the digest to compare with the event's `treeDigest`.
