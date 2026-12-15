---
'@genoacms/sdk': minor
---

Breaking: `hoistGenoa` is the one place a site configures the SDK, with `components`, `documents` and `grants`. A page is read with `genoa.page(name)`, which answers `absent`, `refused` or `unreachable` in one shape, and rendered with `genoa.render(page)`. `resolvePage`, `renderPage`, `isChildren` and `genoa.pageTree` are removed; a resolved node lists its slots in `slots`. A component written in the CMS has no network unless the hoist grants `fetch`. A source of your own throws `UnreachableError` to be answered as unreachable. A long-lived verifier reads the key manifest again, so a rotated key needs no restart (RFC-0067).

New: `defineRenderer`, the contract for framework integrations, and the packages `@genoacms/svelte`, `@genoacms/react` and `@genoacms/vue`.
