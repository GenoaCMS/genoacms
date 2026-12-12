---
type: architecture
title: The page shell in core
prefix: V
codes: [SHL]
verified: 7493f44f
---

# The page shell in core

## Design

### Role

What every page core serves has in common, whatever screen it shows: the hydration mark that says
the page is interactive (SHL-1), and the root error boundary that renders status, message and
correlation ID on server faults and storage access denials (SHL-2).

```
server HTML ── <html> without data-hydrated
                 │ SvelteKit starts, every component of the page mounts
                 ▼
               <html data-hydrated="">   (until the document is replaced)
```

Out of scope, and not yet specified: the layouts, the navigation bar and its mobile variant, the
navigation progress bar, the toasts and the alert dialogs. Today only the code describes them.

### Use cases

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| VJ1 | Act on a page once it is interactive | Browser automation | |

The actor is anything that drives core's pages in a browser and must wait until they respond: the
`e2e` tests above all.

### Scenarios

**VJ1a. A page is marked interactive, and stays marked after an in-app navigation.** SHL-1.

```mermaid
sequenceDiagram
  actor B as Browser automation
  participant C as Core
  B->>C: GET a page
  C-->>B: HTML whose <html> has no data-hydrated (SHL-1)
  B->>B: wait for data-hydrated, set once every component is mounted (SHL-1)
  B->>C: follow a link inside the application
  C-->>B: the next page's data; data-hydrated stays (SHL-1)
```

### Decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| VU1 | 2026-11-02: the end-to-end tests learn that a page is interactive from a mark the page sets, not from the network falling quiet, and not from SvelteKit's internals (RFC-0046). | VD1, SHL-1 |
| VU2 | 2026-12-12: core provides a root error page (`+error.svelte`) and attaches a correlation `errorId` to unclassified server errors and storage-service access denials, matching the server log line, instead of SvelteKit's bare `Internal Error` (`storage.md` BU6, BF11). | VD2, SHL-2, RFC-0060 |

**VD1. The page marks itself interactive (SHL-1).** The root layout sets `data-hydrated` on
`<html>` once the page has mounted.
*Why:* a click on server-rendered HTML before hydration is lost, so a test has to know when the
page is live. SvelteKit leaves no sign of it in the DOM. Waiting for the network to fall quiet costs
at least 500 ms per page load: measured on 2026-11-02, opening the registrar took 173 ms to `load`
and 681 ms to `networkidle`, and the components file opens about 70 pages, about a third of its
104 s. A hook into SvelteKit's router depends on code that is not its API and may change with any
release.
*Cost:* every visitor's page carries an attribute only tests read. It says nothing about data a
component loads after mounting, so a test still waits for what it reads.

**VD2. Unclassified server errors and storage-service denials carry a per-error correlation ID shown by `+error.svelte` (VU2, SHL-2, `storage.md` BU6, BF11).** `handleError` mints a UUID `errorId`, logs the full error chain prefixed with `[genoacms:error] [<errorId>]`, and returns `{ status, message, errorId }`: status `403` with a readable storage-access message for `isStorageAccessDenied(error)`, and status `500` with a generic unexpected-error message for any other unknown fault. `packages/core/src/routes/+error.svelte` renders the HTTP status, message and correlation ID (when present). `PermissionDeniedError` continues to return `{ status: 403, message: 'Forbidden' }` without logging a server fault (`authorization.md` GRT-5), and SvelteKit `app`/`framework` errors pass through unchanged.
*Why:* operators need to connect a user's error report to the exact server log entry without leaking raw cloud errors, bucket names, IAM accounts or stack traces into the browser.
*Cost:* every unexpected failure page carries a UUID string; operators look it up in the server logs rather than reading the cause on screen.

### Findings

| # | Finding | State |
| :-- | :-- | :-- |
| VF1 | **The e2e tests spend about a third of their time waiting for the network to fall quiet.** Each page load waited for `networkidle`, at least 500 ms after the last request. Measured on 2026-11-02 against core built with `genoa.config/e2e.ts`: the registrar reached `load` in 173 ms and `networkidle` in 681 ms, the code editor in 350 ms and 857 ms. `components.test.ts` opens about 70 pages in its 104 s. | *History.* fixed (RFC-0046): every page load waits for SHL-1's mark; on 2026-11-02 `components.test.ts` took 61 s and the whole core run 294 s, from 408 s |

### History

*History.* Until RFC-0046 the end-to-end tests waited for `networkidle` after every navigation.

### Verification

- **`e2e`.** `packages/core/e2e/signIn.test.ts` reads the server's HTML of `/`, opens it in Chromium and follows its link
  to `/login` inside the application.

## Specification

### Interactivity

#### SHL-1 · The page marks when it is interactive

The HTML core serves for a page has no `data-hydrated` attribute on its `<html>` element. Once the
page is hydrated, and every component of it is mounted, `<html>` has `data-hydrated` with the empty
value. The attribute stays until the document is replaced: a navigation inside the application
keeps it.

- Test: `packages/core/e2e/signIn.test.ts`
- Level: e2e

### Error boundary

#### SHL-2 · Error page and correlation ID

`App.Error` extends SvelteKit's error body with optional `errorId?: string`. When `handleError`
catches an error:

- a CMS `PermissionDeniedError` (`kind: 'unknown'`) records the denial once (`activity.md` ACT-4),
  logs no server fault, and returns `{ status: 403, message: 'Forbidden' }` (`authorization.md`
  GRT-5);
- a `StorageAccessDeniedError` (`kind: 'unknown'`, matched by `isStorageAccessDenied` including
  wrapped `cause` chains, `contracts/storage.md` STOR-17) generates a UUID `errorId`, logs the full
  error chain (including `cause`) prefixed with `[genoacms:error] [<errorId>]`, and returns
  `{ status: 403, message: 'The storage service refused access. Ask an administrator to check the storage permissions.', errorId }`,
  with no bucket name, account, role or provider message in the returned body;
- any other `kind: 'unknown'` error generates a UUID `errorId`, logs the full error chain prefixed
  with `[genoacms:error] [<errorId>]`, and returns
  `{ status: 500, message: 'An unexpected error occurred.', errorId }`;
- a `kind: 'validation'` error generates a UUID `errorId`, logs
  `[genoacms:error] [<errorId>] Remote function schema validation failed:` with `caught.issues`, and
  returns `{ errorId }`;
- `kind: 'app'` and `kind: 'framework'` errors pass through unchanged without extra error logging.

The root error page (`packages/core/src/routes/+error.svelte`) displays the HTTP status, the error
message, and — whenever `errorId` is present — the correlation ID (`Reference: <errorId>`).

- Test: `packages/core/src/hooks.server.test.ts`, `packages/core/src/lib/script/activity/denials.server.test.ts`, `packages/core/src/routes/+error.browser.test.ts`
- Level: unit
