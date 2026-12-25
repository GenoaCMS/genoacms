---
type: background
---

# The page shell in core: background

Why [`shell.md`](shell.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-1

**The page marks itself interactive (PAGE-1).** The root layout sets `data-hydrated` on
`<html>` once the page has mounted.
*Why:* a click on server-rendered HTML before hydration is lost, so a test has to know when the
page is live. SvelteKit leaves no sign of it in the DOM. Waiting for the network to fall quiet costs
at least 500 ms per page load: measured on 2026-11-02, opening the registrar took 173 ms to `load`
and 681 ms to `networkidle`, and the components file opens about 70 pages, about a third of its
104 s. A hook into SvelteKit's router depends on code that is not its API and may change with any
release.
*Cost:* every visitor's page carries an attribute only tests read. It says nothing about data a
component loads after mounting, so a test still waits for what it reads.

### D-2

**Unclassified server errors and storage-service denials carry a per-error correlation ID shown by `+error.svelte` (U-2, PAGE-2, `storage.md` STORAGE.U-6, STORAGE.F-11).** `handleError` mints a UUID `errorId`, logs the full error chain prefixed with `[genoacms:error] [<errorId>]`, and returns `{ status, message, errorId }`: status `403` with a readable storage-access message for `isStorageAccessDenied(error)`, and status `500` with a generic unexpected-error message for any other unknown fault. `packages/core/src/routes/+error.svelte` renders the HTTP status, message and correlation ID (when present). `PermissionDeniedError` continues to return `{ status: 403, message: 'Forbidden' }` without logging a server fault (`authorization.md` ACCESS.GRANT-5), and SvelteKit `app`/`framework` errors pass through unchanged.
*Why:* operators need to connect a user's error report to the exact server log entry without leaking raw cloud errors, bucket names, IAM accounts or stack traces into the browser.
*Cost:* every unexpected failure page carries a UUID string; operators look it up in the server logs rather than reading the cause on screen.

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-1 | 2026-11-02: the end-to-end tests learn that a page is interactive from a mark the page sets, not from the network falling quiet, and not from SvelteKit's internals (RFC-0046). | D-1, PAGE-1 |
| U-2 | 2026-12-12: core provides a root error page (`+error.svelte`) and attaches a correlation `errorId` to unclassified server errors and storage-service access denials, matching the server log line, instead of SvelteKit's bare `Internal Error` (`storage.md` STORAGE.U-6, STORAGE.F-11). | D-2, PAGE-2, RFC-0060 |

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-1 | **The e2e tests spend about a third of their time waiting for the network to fall quiet.** Each page load waited for `networkidle`, at least 500 ms after the last request. Measured on 2026-11-02 against core built with `genoa.config/e2e.ts`: the registrar reached `load` in 173 ms and `networkidle` in 681 ms, the code editor in 350 ms and 857 ms. `components.test.ts` opens about 70 pages in its 104 s. | *History.* fixed (RFC-0046): every page load waits for PAGE-1's mark; on 2026-11-02 `components.test.ts` took 61 s and the whole core run 294 s, from 408 s |

## Verification

- **`e2e`.** `packages/core/e2e/signIn.test.ts` reads the server's HTML of `/`, opens it in Chromium and follows its link
  to `/login` inside the application.

## History

*History.* Until RFC-0046 the end-to-end tests waited for `networkidle` after every navigation.
