---
type: architecture
title: The page shell in core
namespace: SHELL
codes: [PAGE]
verified: 7493f44f
---

# The page shell in core

## Overview

What every page core serves has in common, whatever screen it shows: the hydration mark that says
the page is interactive (PAGE-1), and the root error boundary that renders status, message and
correlation ID on server faults and storage access denials (PAGE-2).

```mermaid
stateDiagram-v2
  state "html without data-hydrated" as served
  state "html data-hydrated=''" as hydrated
  [*] --> served: the server's HTML
  served --> hydrated: SvelteKit starts, every component of the page mounts
  hydrated --> hydrated: navigation inside the application
  hydrated --> [*]: the document is replaced
```

Out of scope, and not yet specified: the layouts, the navigation bar and its mobile variant, the
navigation progress bar, the toasts and the alert dialogs. Today only the code describes them.

### Use cases

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| J-1 | Act on a page once it is interactive | Browser automation | |

The actor is anything that drives core's pages in a browser and must wait until they respond: the
`e2e` tests above all.

### Open findings

None.

## Specification

### Interactivity

#### SHELL.PAGE-1 · The page marks when it is interactive

The HTML core serves for a page has no `data-hydrated` attribute on its `<html>` element. Once the
page is hydrated, and every component of it is mounted, `<html>` has `data-hydrated` with the empty
value. The attribute stays until the document is replaced: a navigation inside the application
keeps it.

- Test: `packages/core/e2e/signIn.test.ts`
- Level: e2e

### Error boundary

#### SHELL.PAGE-2 · Error page and correlation ID

`App.Error` extends SvelteKit's error body with optional `errorId?: string`. When `handleError`
catches an error:

- a CMS `PermissionDeniedError` (`kind: 'unknown'`) records the denial once (`activity.md` ACTIVITY.RECORD-4),
  logs no server fault, and returns `{ status: 403, message: 'Forbidden' }` (`authorization.md`
  ACCESS.GRANT-5);
- a `StorageAccessDeniedError` (`kind: 'unknown'`, matched by `isStorageAccessDenied` including
  wrapped `cause` chains, `contracts/storage.md` CONTRACT.STORAGE-17) generates a UUID `errorId`, logs the full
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

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-1 | The page marks itself interactive | PAGE-1 | [why](shell.background.md#d-1) |
| D-2 | Unclassified server errors and storage-service denials carry a per-error correlation ID shown by `+error.svelte` | PAGE-2, ACCESS.GRANT-5 | [why](shell.background.md#d-2) |

## Scenarios

### SHELL.J-1a · A page is marked interactive, and stays marked after an in-app navigation

PAGE-1.

```mermaid
sequenceDiagram
  actor B as Browser automation
  participant C as Core
  B->>C: GET a page
  C-->>B: HTML whose <html> has no data-hydrated (PAGE-1)
  B->>B: wait for data-hydrated, set once every component is mounted (PAGE-1)
  B->>C: follow a link inside the application
  C-->>B: the next page's data, data-hydrated stays (PAGE-1)
```
