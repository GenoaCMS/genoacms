---
type: rfc
number: 95
title: Pages are called compositions
status: auditing
commits: [38711856, ea57a18c]
audit: []
depends: []
architecture: [architecture/components/README.md, architecture/components/catalog.md, architecture/components/publication.md, architecture/components/compositions.md, architecture/components/build-and-preview.md, architecture/sdk.md, architecture/agent-access.md, architecture/webhooks.md, architecture/signing.md, architecture/authorization.md, architecture/activity.md, architecture/collections.md, architecture/storage.md, architecture/demos.md, architecture/language-adapter-liquid.md]
changes: [ACTIVITY.RECORD-1 breaking, ACTIVITY.RECORD-2 breaking, AGENT.ACCOUNT-1 editorial, AGENT.ENDPOINT-4 editorial, AGENT.TOOL-1 editorial, AGENT.TOOL-4 editorial, AGENT.TOOL-7 editorial, AGENT.TOOL-8 breaking, AGENT.TOOL-9 breaking, AGENT.TOOL-10 breaking, AGENT.TOOL-11 breaking, AGENT.TOOL-12 breaking, AGENT.TOOL-13 breaking, AGENT.TOOL-14 breaking, AGENT.TOOL-15 breaking, AGENT.TOOL-16 editorial, AGENT.TOOL-17 breaking, AGENT.TOOL-30 breaking, ACCESS.SCREEN-2 breaking, ACCESS.GRANT-1 breaking, COLLECTIONS.PICKER-1 editorial, COMPONENTS.TREE-1 breaking, COMPONENTS.TREE-2 breaking, COMPONENTS.TREE-3 breaking, COMPONENTS.TREE-6 breaking, COMPONENTS.PREVIEW-1 breaking, COMPONENTS.PREVIEW-2 editorial, COMPONENTS.PREVIEW-3 breaking, COMPONENTS.PREVIEW-4 breaking, COMPONENTS.PREVIEW-5 breaking, COMPONENTS.CATALOG-1 breaking, COMPONENTS.CATALOG-3 breaking, COMPONENTS.CATALOG-9 editorial, COMPONENTS.CATALOG-10 breaking, COMPONENTS.CATALOG-11 editorial, COMPONENTS.CATALOG-13 editorial, COMPONENTS.COMPOSITION-1 breaking, COMPONENTS.COMPOSITION-2 breaking, COMPONENTS.COMPOSITION-3 breaking, COMPONENTS.COMPOSITION-4 breaking, COMPONENTS.COMPOSITION-6 breaking, COMPONENTS.COMPOSITION-7 breaking, COMPONENTS.COMPOSITION-8 breaking, COMPONENTS.COMPOSITION-9 editorial, COMPONENTS.COMPOSITION-10 breaking, COMPONENTS.COMPOSITION-11 breaking, COMPONENTS.COMPOSITION-12 breaking, COMPONENTS.COMPOSITION-13 breaking, COMPONENTS.COMPOSITION-14 breaking, COMPONENTS.COMPOSITION-15 breaking, COMPONENTS.COMPOSITION-18 breaking, COMPONENTS.COMPOSITION-19 breaking, COMPONENTS.COMPOSITION-20 breaking, COMPONENTS.COMPOSITION-21 breaking, COMPONENTS.COMPOSITION-23 editorial, COMPONENTS.HISTORY-1 editorial, COMPONENTS.HISTORY-2 breaking, COMPONENTS.PUBLICATION-7 editorial, DEMOS.ARTIFACT-1 breaking, DEMOS.ARTIFACT-2 editorial, DEMOS.SITE-1 breaking, DEMOS.SITE-2 editorial, DEMOS.SITE-3 editorial, DEMOS.SITE-4 editorial, DEMOS.SITE-5 editorial, DEMOS.CONTENT-1 editorial, DEMOS.CONTENT-2 editorial, DEMOS.DEPLOYMENT-3 breaking, LIQUID.ADAPTER-4 compatible, SDK.INIT-1 breaking, SDK.INIT-2 editorial, SDK.READ-1 breaking, SDK.READ-2 breaking, SDK.PUBLICATION-2 editorial, SDK.RESOLVE-1 editorial, SDK.RESOLVE-2 editorial, SDK.RESOLVE-3 breaking, SDK.RESOLVE-4 breaking, SDK.RENDER-1 breaking, SDK.RENDER-2 editorial, SDK.RENDER-3 breaking, SDK.FRAMEWORK-2 breaking, SDK.PREVIEW-1 breaking, SDK.PREVIEW-2 breaking, SDK.PREVIEW-3 breaking, SDK.PREVIEW-4 breaking, SDK.PREVIEW-5 breaking, SDK.PREVIEW-6 breaking, SIGNING.ENVELOPE-1 breaking, SIGNING.VERIFY-4 breaking, SIGNING.POLICY-1 editorial, STORAGE.BUCKET-6 editorial, WEBHOOKS.EVENT-1 breaking, WEBHOOKS.DELIVERY-2 breaking, WEBHOOKS.SETTINGS-6 editorial]
written-against: 5712a4ea
commit-subject: "feat!: pages are called compositions (RFC-0095)"
---

# RFC-0095: Pages are called compositions

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

What is built from components is now called a composition, no longer a page, everywhere: in the CMS, the SDK, the agent tools, the
permissions, the webhook event and the stored files. Compositions will hold more than web pages (issue #70), so the name
changes before 1.0. No old name keeps working, and nothing stored is moved.

```svelte
<!-- before -->
<GenoaPage page={await genoa.page('home')} />

<!-- after -->
<GenoaComposition composition={await genoa.composition('home')} />
```

## Specification

### Where the changes are

Each block names the statements that change in it. Every block is changed, and none is new or removed.

```mermaid
flowchart TB
  entries["Compositions and their editor<br/>COMPONENTS.COMPOSITION-1, COMPONENTS.COMPOSITION-2, COMPONENTS.COMPOSITION-3,<br/>COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-6, COMPONENTS.COMPOSITION-7,<br/>COMPONENTS.COMPOSITION-8, COMPONENTS.COMPOSITION-9, COMPONENTS.COMPOSITION-10,<br/>COMPONENTS.COMPOSITION-11, COMPONENTS.COMPOSITION-12, COMPONENTS.COMPOSITION-13,<br/>COMPONENTS.COMPOSITION-14, COMPONENTS.COMPOSITION-15, COMPONENTS.COMPOSITION-18,<br/>COMPONENTS.COMPOSITION-19, COMPONENTS.COMPOSITION-20, COMPONENTS.COMPOSITION-21,<br/>COMPONENTS.COMPOSITION-23"]
  build["Building and preview<br/>COMPONENTS.PREVIEW-1, COMPONENTS.PREVIEW-2, COMPONENTS.PREVIEW-3,<br/>COMPONENTS.PREVIEW-4, COMPONENTS.PREVIEW-5, COMPONENTS.TREE-1,<br/>COMPONENTS.TREE-2, COMPONENTS.TREE-3, COMPONENTS.TREE-6"]
  catalog["Catalog and publication<br/>COMPONENTS.CATALOG-1, COMPONENTS.CATALOG-3, COMPONENTS.CATALOG-9,<br/>COMPONENTS.CATALOG-10, COMPONENTS.CATALOG-11, COMPONENTS.CATALOG-13,<br/>COMPONENTS.HISTORY-1, COMPONENTS.HISTORY-2, COMPONENTS.PUBLICATION-7"]
  agent["Agent tools<br/>AGENT.ACCOUNT-1, AGENT.ENDPOINT-4, AGENT.TOOL-1,<br/>AGENT.TOOL-4, AGENT.TOOL-7, AGENT.TOOL-8,<br/>AGENT.TOOL-9, AGENT.TOOL-10, AGENT.TOOL-11,<br/>AGENT.TOOL-12, AGENT.TOOL-13, AGENT.TOOL-14,<br/>AGENT.TOOL-15, AGENT.TOOL-16, AGENT.TOOL-17,<br/>AGENT.TOOL-30"]
  webhooks["Webhooks<br/>WEBHOOKS.DELIVERY-2, WEBHOOKS.EVENT-1, WEBHOOKS.SETTINGS-6"]
  access["Permissions<br/>ACCESS.GRANT-1, ACCESS.SCREEN-2"]
  activity["Activity record<br/>ACTIVITY.RECORD-1, ACTIVITY.RECORD-2"]
  signing["Signing<br/>SIGNING.ENVELOPE-1, SIGNING.POLICY-1, SIGNING.VERIFY-4"]
  pickers["Storage and pickers<br/>COLLECTIONS.PICKER-1, STORAGE.BUCKET-6"]
  sdk["SDK and framework packages<br/>SDK.FRAMEWORK-2, SDK.INIT-1, SDK.INIT-2,<br/>SDK.PREVIEW-1, SDK.PREVIEW-2, SDK.PREVIEW-3,<br/>SDK.PREVIEW-4, SDK.PREVIEW-5, SDK.PREVIEW-6,<br/>SDK.PUBLICATION-2, SDK.READ-1, SDK.READ-2,<br/>SDK.RENDER-1, SDK.RENDER-2, SDK.RENDER-3,<br/>SDK.RESOLVE-1, SDK.RESOLVE-2, SDK.RESOLVE-3,<br/>SDK.RESOLVE-4"]
  demos["Demos<br/>DEMOS.ARTIFACT-1, DEMOS.ARTIFACT-2, DEMOS.CONTENT-1,<br/>DEMOS.CONTENT-2, DEMOS.DEPLOYMENT-3, DEMOS.SITE-1,<br/>DEMOS.SITE-2, DEMOS.SITE-3, DEMOS.SITE-4,<br/>DEMOS.SITE-5"]
  liquid["Liquid adapter<br/>LIQUID.ADAPTER-4"]
  liquid -->|diagnostics| catalog
  catalog -->|published components| entries
  entries --> build
  agent --> entries
  access -->|checks| entries
  entries -->|records| activity
  pickers -->|references, files| entries
  build -->|composition.built| webhooks
  build & webhooks -->|sign| signing
  build -->|trees, drafts| sdk
  webhooks -->|events| sdk
  sdk --> demos
  classDef changed stroke:#9a6700,stroke-width:3px
  class entries,build,catalog,agent,webhooks,access,activity,signing,pickers,sdk,demos,liquid changed
```

### The rule

COMPONENTS.D-48 (a composition, not a page) holds the decision. The statements in `changes` say what they said before, with
these names in place of the old ones. The architecture documents hold the full new text of each.

| Word | Condition | Outcome |
| :-- | :-- | :-- |
| page | It means a tree of components | `composition`, in every case and compound |
| page | It means a page of a website, or a screen of the CMS, such as the login page | Stays |
| page | It means a part of a long listing, such as `pageToken` | Stays |
| `PAGE` | It was the code of a statement about compositions | Already `COMPOSITION`, as in COMPONENTS.COMPOSITION-4 (editing a node). Commits of their own renamed it, and the document that holds them, before this RFC |
| `PAGE` | It is the code of a statement about web pages, SHELL.PAGE-1 (the interactive mark) | Stays |

### The CMS

| What | Before | After | Statement |
| :-- | :-- | :-- | :-- |
| Screens | `/components/pages/<name>/<nodeUid>` | `/components/compositions/<name>/<nodeUid>` | COMPONENTS.COMPOSITION-3 (opening) |
| Entry | `.genoacms/pages/entries/<name>` | `.genoacms/compositions/entries/<name>` | COMPONENTS.CATALOG-1 (what is stored) |
| Built tree | `.genoacms/pages/readables/<name>` | `.genoacms/compositions/readables/<name>` | COMPONENTS.TREE-1 (building) |
| Build record | `.genoacms/pages/builds/<name>` | `.genoacms/compositions/builds/<name>` | COMPONENTS.PREVIEW-5 (the build record) |
| Link value | `{ isExternal: false, pageName }` | `{ isExternal: false, compositionName }` | COMPONENTS.CATALOG-3 (attributes) |
| Reasons | `pages/<reason>` | `compositions/<reason>` | COMPONENTS.COMPOSITION-4 (editing a node) |
| Missing | `pages/no-such-page`, `no-page-name` | `compositions/no-such-composition`, `no-composition-name` | AGENT.TOOL-8 (reading) |

The five permissions, ACCESS.GRANT-1 (the vocabulary), are now:

```text
compositions:read   compositions:content_edit   compositions:structure_edit   compositions:publish   compositions:delete
```

The activity record, ACTIVITY.RECORD-1 (what is recorded), says `composition.create`, `composition.edit`, `composition.preview-url`,
`composition.webhook-urls`, `composition.undo`, `composition.redo`, `composition.build` and `composition.delete`, with the target
member `composition`.

### Signed documents and messages

The type of an envelope is under its signature. A document signed under an old type is therefore refused with `envelope-wrong-type`.

| Before | After | Statement |
| :-- | :-- | :-- |
| `genoacms.pageTree.v1` | `genoacms.compositionTree.v1` | COMPONENTS.TREE-1 (building), SDK.READ-2 (reading a tree) |
| `genoacms.pageDraft.v1` | `genoacms.compositionDraft.v1` | SDK.PREVIEW-1 (a signed draft) |
| `genoacms.pageWebhook.v1` | `genoacms.compositionWebhook.v1` | WEBHOOKS.EVENT-1 (the event) |
| `page` in a preview grant and in the messages of the preview channel | `composition` | SDK.PREVIEW-4 (the grant), SDK.PREVIEW-2 (following drafts) |

A webhook receiver gets this event:

```ts
interface CompositionEvent {
  event: 'composition.built'   // was 'page.built'
  deliveryId: string
  composition: string          // was `page`
  treeDigest: string
  sentAt: string
}
```

### The SDK and the framework packages

```ts
// before
const page = await genoa.page('home')             // Page
genoa.render(page); genoa.view(page)              // PageView
verifier.pageTree('home'); verifier.pageEvent(candidate)
pageTreeDigest(tree)

// after
const composition = await genoa.composition('home')   // Composition
genoa.render(composition); genoa.view(composition)    // CompositionView
verifier.compositionTree('home'); verifier.compositionEvent(candidate)
compositionTreeDigest(tree)
```

- Every other exported name follows the rule. `DraftPage` becomes `DraftComposition`, `ReadablePageNode` becomes `ReadableCompositionNode`, and `PAGE_TREE_DOCUMENT` becomes `COMPOSITION_TREE_DOCUMENT`.
- `<GenoaPage page>` becomes `<GenoaComposition composition>` in the Svelte, React and Vue packages, SDK.FRAMEWORK-2 (showing a composition).
- The reasons `page-absent`, `preview-page-not-shown` and `preview-grant-wrong-page` say `composition` too, and so do `page-draft-malformed` and `page-event-malformed`.

### Agent tools

| Before | After | Statement |
| :-- | :-- | :-- |
| `list_pages`, `get_page` | `list_compositions`, `get_composition` | AGENT.TOOL-8 (reading) |
| `create_page` | `create_composition` | AGENT.TOOL-9 (creating) |
| `build_page`, `delete_page` | `build_composition`, `delete_composition` | AGENT.TOOL-15 (building and deleting) |
| The argument `page` of every tool | `composition` | AGENT.TOOL-10 (adding a node) |

### What an instance meets when it is updated

Nothing new is specified here. These are the consequences of statements that stay as they are.

| Stored before the update | Outcome |
| :-- | :-- |
| Pages, their trees and build records | Not listed and not served. The files stay where they are |
| A stored role that holds one of the old permissions | All stored roles are set aside and replaced with none, ACCESS.MANIFEST-3 (a rejected manifest) |
| A role of the config that holds one | It does not type-check. Deployed all the same, nobody gets in, because every resolution fails, ACCESS.DECLARATION-1 (declared roles) |
| A failed webhook delivery of a page | Listed as `unreadable`, with `Delete` and without `Resend`, WEBHOOKS.SETTINGS-6 (failed deliveries) |
| Old activity entries | Kept as they are |

## Non-goals

- Moving stored pages, or reading them under their old paths.
- Accepting an old permission, tool, type, event or export beside the new one.
- The text of decisions, findings and RFCs from before. Only the IDs they name were renamed.
- The wording a demo shows its visitors, and the demo components `demoPage` and `sitePage`. They speak of web pages.
- Targets, WASM and everything else of issue #70.

## Critique

**Pros**
- One name in every place, chosen before compositions hold anything but web content.
- No layer of compatibility to carry into 1.0.
- An old document cannot be taken for a new one, because the signed types differ.

**Cons & trade-offs**
- Every site, agent, role and webhook receiver has to change on the day of the update, and the CMS and its sites have to be updated together.
- A role of the config with an old permission locks everybody out until the config is corrected and deployed again.
- An operator who forgets a stored role loses all stored roles at once. Taking the old permissions out of stored roles before the update avoids it. The release notes say so first.
- "Composition" is longer, and less familiar to an editor who only makes web pages.
- Commits and changelogs since the migration to workflow 6 name statements as `COMPONENTS.PAGE`. The list of former IDs says what they are now, and only a person reads that note, no checker.

**Blindspots & missed edge cases**
- A preview open in a browser during the update stops until the page is reloaded.
- Storage rules or CDN rewrites an operator wrote for `.genoacms/pages/` stop matching without a warning.
- A mechanical rename can change a word that meant a web page. The tests do not notice this in prose, so the texts on the screens are read by hand.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

One pass per package, in the order of their dependencies: `internal`, `sdk`, then `svelte`, `react` and `vue`, then `core`, then the
demos and `docs`. Identifiers inside a package follow the rule too, so that no translation between two names is left.

Files and directories move with `git mv`, in the same commit as their content:

```text
packages/core/src/lib/script/components/page/            -> components/composition/
  page.server.ts, pages.test.ts, absentPage.ts           -> composition.server.ts, compositions.test.ts, absentComposition.ts
packages/core/src/lib/script/mcp/tools/pages.*           -> compositions.*
packages/core/src/lib/script/testing/pageCommands.ts     -> compositionCommands.ts
packages/core/src/lib/script/webhooks/pageBuilt.*        -> compositionBuilt.*
packages/core/src/lib/components/components/PagesPinningComponent.svelte -> CompositionsPinningComponent.svelte
packages/core/src/routes/(admin)/components/pages/[pageName]/ -> components/compositions/[compositionName]/
  CreatePage, Page, PageEditorLayout, PageTree*, SavePageContents, page.remote -> the same names with Composition, composition
packages/core/e2e/pages.test.ts                          -> compositions.test.ts
packages/sdk/src/page.ts, verify/page{Tree,Draft,Event}.ts, test/pages.ts -> composition.ts, composition{Tree,Draft,Event}.ts, compositions.ts
packages/{svelte,react,vue}/src/GenoaPage.*, page.test.*, test/pages.ts   -> GenoaComposition.*, composition.test.*, compositions.ts
```

These keep their names:

- SvelteKit's `+page.*`, the `page.server.test.ts` and `page.browser.test.ts` beside them, and the `page` of `$app/state`.
- `routes/(admin)/pages.ts` with `AdminPage` and `offeredPages`, which are the screens of the navigation, and `loginPage.server.ts`.
- Everything about a page of a listing: `pageToken`, `nextPage` and `CollectionPage`.

What else changes:

- `pages.ts` offers `Components`, the entry that leads to the compositions too, with `compositions:read`.
- The browser's list of recent work has a kind for pages that nothing writes. `PageActivityRecord` in `activity/types.ts` becomes `CompositionActivityRecord`, `{ type: 'composition', compositionId, compositionName }`.
- The text after a reason's code follows the rule too: `the page pinned a …` and `page stores one value where two belong` in `verify/publication.ts`, and `is not a page name` in the event's reader.
- The demo variable `VITE_GENOACMS_PAGE` becomes `VITE_GENOACMS_COMPOSITION`, also in the example environment files and the deploy script.
- The unreleased changesets that name an old reason, tool or type get the new name, because they are published together with this one.
- The conformance corpus of the SDK is generated again with `packages/core/scripts/generate-conformance.ts`.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/internal/src/authorization/permissions.js`, `permissions.d.ts` and its test | The five permissions |
| `packages/internal/src/components/*.d.ts` | The link value, and comments that say page |
| `packages/sdk/src/**`, `packages/sdk/test/**`, `packages/sdk/README.md`, `packages/sdk/WRAPPERS.md` | Exports, types, reasons, envelope types, paths and tests |
| `packages/svelte/**`, `packages/react/**`, `packages/vue/**`: `src`, `test`, `README.md` | `GenoaComposition` and its tests |
| `packages/core/src/**`, `packages/core/e2e/**`, `packages/core/evidence/**`, `packages/core/scripts/**`, `packages/core/demo/**` | Everything the tables name |
| `packages/core/genoa.config/authorization.ts`, `packages/core/genoa.config/e2e.ts` | The permissions of the roles |
| `packages/language-adapter-liquid/src/diagnostics.ts` and its test, `packages/language-adapter-ts/src/**` | The words of two diagnostics, and comments |
| `packages/cli/src/declaration.test.js`, `packages/config/src/load/agents.test.ts` | The permission they use as an example |
| `packages/demo-*/src/**`, `packages/demo-*/.env.example`, `packages/demo-deploy/build.sh`, `packages/demo-deploy/README.md`, `packages/demo-deploy/functions/artifacts.js` | The SDK's names, the paths and the variable |
| `README.md`, and `README.md` and `package.json` of the packages above and of `packages/demo-*` | The words, the names in their examples, and the descriptions |
| `packages/docs/src/routes/**` | The guides and references, with a section on updating |
| `.changeset/*.md` | The old names in unreleased notes |
| `.changeset/compositions.md` | New: a minor of `internal`, `sdk`, `svelte`, `react`, `vue` and `core`, starting with the stored roles |

## Tests

Every test that exists keeps the statement IDs it has now, its steps and its number of assertions. Its expected names change by the rule. The
tests below are new, and each fails while an old name still works.

### `packages/internal/src/authorization/permissions.test.js` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `ACCESS.GRANT-1: the permissions of pages are gone: $name` | Each of the five old names | `isPermission` | `false` |

### `packages/sdk/src/verify/client.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.READ-2: a tree signed under the type of before is refused` | A tree at the new path, signed as `genoacms.pageTree.v1` | `verifier.compositionTree` | `envelope-wrong-type`, naming both types |
| `SDK.READ-1, SDK.READ-2: a tree at the path of before is absent` | A tree only under `.genoacms/pages/readables/` | `verifier.compositionTree` | `undefined`, and that path was never requested |

### `packages/sdk/src/verify/compositionEvent.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SIGNING.VERIFY-4: an event with a name of before is refused: $given` | A payload with `event: 'page.built'`, and one with `page` for `composition`, each otherwise new, signed as `genoacms.compositionWebhook.v1` | `verifier.compositionEvent` | `composition-event-malformed: …` |
| `SIGNING.VERIFY-4: an event signed under the type of before is refused` | A payload with the new names, signed as `genoacms.pageWebhook.v1` | `verifier.compositionEvent` | `envelope-wrong-type`, naming both types |

### `packages/sdk/src/verify/compositionDraft.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.PREVIEW-1: a draft signed under the type of before is refused` | A valid grant, and a draft signed as `genoacms.pageDraft.v1` | `verifier.compositionDraft` | `envelope-wrong-type`, naming both types |
| `SDK.PREVIEW-4: a grant for a page is refused` | A signed grant with the member `page` and no `composition` | `verifier.compositionDraft` | `preview-grant-malformed: payload` |

### `packages/sdk/src/hoist.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.INIT-1: no export and no member of the hoist names a page` | A reading hoist | The export names of the package root, and the members of the hoist and its verifier, are listed | None holds `page` in any case |

### `packages/core/src/routes/mcp/server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `AGENT.TOOL-8, AGENT.TOOL-9, AGENT.TOOL-15: the tools name compositions, and none names a page` | An agent | `tools/list` | The five new names are there, and no name or argument holds `page` but `pageToken` |

### `packages/core/src/lib/script/authorization/signedManifests.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `ACCESS.MANIFEST-1, ACCESS.MANIFEST-3: a stored role with a permission of pages sets the roles aside` | Stored roles, one holding `pages:read` | The roles are read | None resolves, and the quarantined copy holds all of them unchanged |

### `packages/core/e2e/compositions.test.ts` (e2e)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.COMPOSITION-3: the address of before is not served` | A signed-in user | `/components/pages` is requested | 404 |
| `COMPONENTS.J-6a, COMPONENTS.TREE-1: a built composition is stored under the new path and type` | A built composition | The bucket is read | The tree is under `.genoacms/compositions/readables/`, typed `genoacms.compositionTree.v1`, and nothing is under `.genoacms/pages/` |

## Steps

1. Baseline: the tests, `check` and `lint` of every package named above, with their counts, and `node docs/tools/check-docs.mjs docs`.
2. Tests: the new tests, marked as expected failures, by another agent than the implementer. They go into the files as they are named now, `pageEvent.test.ts`, `pageDraft.test.ts` and `e2e/pages.test.ts`, which step 3 moves.
3. Code: package by package in the order above. The markers go, and the expected names of the existing tests change with the code.
4. Search: `git grep -iE "page"` over the packages, and read every line that is left against the rule.
5. Documents: the paths in the `Test:` lines, `verified`, and this RFC `auditing`.

## Verification

```bash
pnpm --filter @genoacms/internal --filter @genoacms/sdk --filter @genoacms/svelte --filter @genoacms/react --filter @genoacms/vue run test
pnpm --filter @genoacms/cli --filter @genoacms/config --filter @genoacms/demo-support run test
pnpm --filter @genoacms/core run test:unit    # the baseline's count, and the new ones
GENOA_CONFIG=$PWD/packages/core/genoa.config/test.ts pnpm --filter @genoacms/core run check
pnpm --filter @genoacms/core run lint
node docs/tools/check-docs.mjs docs           # 0 error(s)
git grep -nE "pages:(read|publish|delete|content_edit|structure_edit)|genoacms\.page|\.genoacms/pages|GenoaPage" -- packages
# only the new tests and the changelogs
```

The end-to-end tests run against a bucket, so they run once, when the code is ready.

A falsification audit of the statements, and a scenario audit of COMPONENTS.J-6a, are due (WORKFLOW §6.3). They are deferred with
the others.
