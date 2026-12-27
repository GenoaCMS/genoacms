---
type: rfc
number: 97
title: Which component fits under which
status: draft
commits: []
audit: []
depends: [96]
architecture: [architecture/components/compositions.md, architecture/components/build-and-preview.md, architecture/components/publication.md, architecture/agent-access.md]
changes: [COMPONENTS.COMPOSITION-25 added, COMPONENTS.TREE-7 added, COMPONENTS.COMPOSITION-2 breaking, COMPONENTS.COMPOSITION-4 breaking, COMPONENTS.COMPOSITION-5 breaking, COMPONENTS.COMPOSITION-21 breaking, COMPONENTS.PUBLICATION-7 breaking, COMPONENTS.TREE-1 breaking, COMPONENTS.PREVIEW-1 breaking, AGENT.TOOL-9 breaking, AGENT.TOOL-10 breaking, AGENT.TOOL-12 breaking]
written-against: 060d1d44
commit-subject: "feat!: a component stands only where it can run (RFC-0097)"
---

# RFC-0097: Which component fits under which

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

A component that needs a browser cannot stand under one that is also built for a place without one. The editor, the agent tools and the build refuse such a
composition. They also refuse a dynamic component that was published before components had targets, until it is published again.

```text
website (prebuilt)
└─ hero (web)
   └─ galaxy (wasm)
      └─ chart (web)     compositions/does-not-fit: chart cannot stand under galaxy: it has no build for wasm.
```

No adapter has a second platform yet, so for now only the second refusal can be met.

## Specification

### Where the changes are

Each block names the statements that change in it. Green is new, amber is changed.

```mermaid
flowchart TB
  rule["Which component fits<br/>COMPONENTS.COMPOSITION-25"]
  editor["Composition editor<br/>COMPONENTS.COMPOSITION-5, COMPONENTS.COMPOSITION-21"]
  saving["Creating and saving<br/>COMPONENTS.COMPOSITION-2, COMPONENTS.COMPOSITION-4"]
  list["Composable components<br/>COMPONENTS.PUBLICATION-7"]
  build["Building<br/>COMPONENTS.TREE-1"]
  check["Building checks the fit<br/>COMPONENTS.TREE-7"]
  preview["Preview grant<br/>COMPONENTS.PREVIEW-1"]
  agent["Agent tools<br/>AGENT.TOOL-9, AGENT.TOOL-10, AGENT.TOOL-12"]
  list -->|builds of each component| editor
  editor --> rule
  saving --> rule
  agent --> saving
  build --> check --> rule
  preview -->|builds, for a draft| check
  classDef new stroke:#1a7f37,stroke-width:3px
  classDef changed stroke:#9a6700,stroke-width:3px
  class rule,check new
  class editor,saving,list,build,preview,agent changed
```

The rule itself is COMPONENTS.COMPOSITION-25, and the check of a build is COMPONENTS.TREE-7. Their full text is in the architecture documents. The changes to the
others follow below.

### Who judges, and what

| When | Judged | On a refusal |
| :-- | :-- | :-- |
| the slot picker opens | each component the slot accepts | it is left out, unless it only has to be published again |
| a node is dragged | the dragged node with all below it | the place is not offered |
| a node is added, duplicated or pasted in the editor | the new nodes | the message is shown, nothing changes |
| the composition is saved, or an agent adds or moves a node | the nodes added, or moved under another node, with all below them | the message is answered, nothing is written |
| a composition is created | its root, which can only have to be published again | the same |
| a composition is built, or a draft is signed | every node | the message with the node, nothing is written or posted |

### Decisions

COMPONENTS.D-50 (judged for a parent and its child) and COMPONENTS.D-51 (prebuilt components anywhere) hold the main ones. These are about this part.

| Decision | Reason | Cost |
| :-- | :-- | :-- |
| Only what an edit places anew is judged | A component that lost a build must not stop the correction of a text elsewhere | A composition that cannot be built can be saved |
| The editor judges with the list of composable components | Opening the editor stays as fast as today, since that list already comes later | Until the list is there, only saving judges |
| A component to publish again stays in the picker | Its author sees why it cannot be used, instead of missing it | It can be picked, only to be refused |

### Compositions

#### COMPONENTS.COMPOSITION-2 · Creating a composition

A dynamic component to publish again (COMPONENTS.COMPOSITION-25) fails with 400 `{ reason: 'components/publish-again', message }`. The dialog then shows
`message` instead of `Creation failed`.

#### COMPONENTS.COMPOSITION-4 · Editing a node

Its table of differences gets a last row, checked once the permissions of the edit are:

| Difference | Rule | Refusal |
| :-- | :-- | :-- |
| a node that was added, or stands under another node than before | COMPONENTS.COMPOSITION-25 (which component fits), for it and all below it | `compositions/does-not-fit: …` or `components/publish-again: …` |

Only the publications of the judged components, and of those directly above them, are read. One that cannot be read fails the save, as an added component's does today.

#### COMPONENTS.COMPOSITION-5 · Adding a child node

The refusals of COMPONENTS.COMPOSITION-25 (which component fits) apply too, and are shown.

#### COMPONENTS.COMPOSITION-21 · Moving, duplicating, and pasting nodes

Moving, duplicating and pasting also refuse what COMPONENTS.COMPOSITION-25 (which component fits) refuses. While dragging, a place where the node does
not fit is not offered.

#### COMPONENTS.PUBLICATION-7 · Composable components

Each dynamic component comes with the `builds` of its pointer. One whose pointer cannot be read stays in the list, and the editor does not judge it.

The slot picker leaves out the components that `compositions/does-not-fit` would refuse there. When none is left of those the slot accepts, it shows
`None of the components this slot accepts can run under <component above>.`

### Building and preview

#### COMPONENTS.TREE-1 · Building a composition

After the minimum of the slots, building checks that every node fits, as COMPONENTS.TREE-7 (building checks that components fit) says. A refusal writes nothing.

#### COMPONENTS.PREVIEW-1 · The preview grant

An entry of `publications`, and the answer of `resolvePreviewComponentPin`, get a member. It does not go into the tree of a draft:

```ts
publications: Record<string, {
  type: 'prebuilt' | 'dynamic'
  uid?: string
  publicationId?: string
  builds?: Array<{ platform: string, platformBound: boolean }>   // new: those of the pointer
}>
```

### Agents

#### AGENT.TOOL-9 · Creating a composition

A component to publish again fails with `components/publish-again: …`.

#### AGENT.TOOL-10 · Adding a node

It also fails with `compositions/does-not-fit: …` and `components/publish-again: …` (COMPONENTS.COMPOSITION-25, which component fits).

#### AGENT.TOOL-12 · Moving a node

The same two refusals apply when the node gets another parent, for it and all below it.

## Non-goals

- A second platform: only test data has one until the WebAssembly target comes.
- Marking the platforms a prebuilt component is supplied for (COMPONENTS.D-51).
- Showing the platforms of a component in the picker or to an agent. The refusals name them.
- Choosing a build for each node: SDK.RESOLVE-5.
- Repairing compositions that do not fit, or publishing components again by themselves.

## Critique

**Pros**
- One rule, judged by the same code in the editor, on the server, in a draft and in a build.
- A composition that no site could show is refused while its author looks at it.
- Editing a text reads nothing more than today.

**Cons & trade-offs**
- The list of composable components reads the pointer of every published dynamic component. It is read in the background, but it grows with the catalog.
- After the update, a composition can neither be built nor extended around a dynamic component until that component is published again.
- Adding or moving a node reads a few more pointers, together, so a save takes about one more read.

**Blindspots & missed edge cases**
- A component published while the editor is open is judged there by its old builds until the list is read again. Saving decides by the new ones.
- Undo can bring back a node that no longer fits. The next build says so.
- A component can lose a build and break compositions that hold it. Publishing it does not warn, and the trees built before go on working.
- A build of a third platform that is bound to none is taken to run everywhere (COMPONENTS.D-50).

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

**The rule.** A new pure module `lib/script/components/composition/fit.ts`, used by the browser and the server:

```ts
interface ComponentBuild { platform: string, platformBound: boolean }
/** By component uid. A component that is not in it was never published, or its pointer could not be read. */
type Publications = ReadonlyMap<string, { builds?: readonly ComponentBuild[] }>
interface Placement { node?: string, component: ComponentHeader, above?: ComponentHeader }
type Misfit = Refusal & { node?: string }

/** The nodes that `after` holds and `before` lacks, or holds under another node. */
const placedAnew = (before: Contents, after: Contents): ReadonlySet<string>
/** Depth first from the root: the dynamic nodes, each with the nearest dynamic one above it. With `placed`, only those in it or below one of them. */
const placementsOf = (contents: Contents, headers: Headers, placed?: ReadonlySet<string>): Placement[]
/** The placement a new child of `parent` would have, or none for a prebuilt component. */
const placementUnder = (contents: Contents, headers: Headers, parent: string, component: ComponentHeader): Placement | undefined
const misfitOf = (placements: readonly Placement[], publications: Publications): Misfit | undefined
/** The result of an edit, or the refusal of what it placed. Without `publications` nothing is judged. */
const fitting = <R extends EditResult>(before: Contents, result: R, headers: Headers, publications: Publications | undefined): R | Refusal
```

- Only a dynamic component has a placement, and only a dynamic one is `above`. The pointer of a prebuilt component has no `builds`, and must never be judged for that.
- `misfitOf` judges a placement whose component is in `publications`. First the component has `builds`, then the one above, then the two are compared. A component above that is not in `publications` counts as none.
- A node without a header is no placement, and what stands below it has nothing above, as below a component never published.
- A node's slots are walked in the order of its `data`.
- `edits.ts` keeps its functions as they are.

**The server.** A new `composition/fit.server.ts` has `misfitAmong(placements, readPublication)`: it reads the pointer of each distinct component in the
placements once, together, and answers `misfitOf`. A failed read propagates.

- `completeEdit` in `composition.server.ts` calls it after `authorize`, on `placementsOf(result.contents, headers, placedAnew(composition.contents, result.contents))`, and throws the refusal. With nothing placed anew it reads nothing. All edits go through it, those of the tools too.
- `createCompositionEntry` judges the root alone, when it is dynamic, with the pointer it has read.
- `createComposition` in `compositions/+page.server.ts` adds `message` to its answer for `components/publish-again` only. `CreateComposition.svelte` shows it.

**Building and the draft.**

- `compositionEntryToReadableTree` judges all placements after `requireEverySlotAtMinimum`, through `reads.publication`, so that what is judged is what is pinned. It throws `CompositionEditError` with ` (node <uid>)` added to the message.
- `publishedReference` stays as it is, since the tree is made of it. A new `previewPublication` in `tree/index.ts` adds `builds` to it, for `grant.server.ts` and `resolveUserPreviewComponentPin`.
- `buildClientReadableTree` judges alike after the minimum of the slots, from the entries of `publications` that have a `publicationId`. It takes `type`, `uid` and `publicationId` out of an entry by name, so that `builds` never gets into the signed tree.

**The list.** `listComposableComponentHeaders` answers `ComposableComponent[]`:

```ts
interface ComposableComponent extends ComponentHeader { publication?: { builds?: ComponentBuild[] } }   // absent: prebuilt, or its pointer could not be read
```

For each component it reads the header first, and then the pointer when the component is dynamic. The components are read side by side, and each pointer is settled on its own.

**The editor.** `CompositionEditorState` gets `publications`, `undefined` until the list is there, and `mergeComposable(components)`, which sets it and merges
the schemas. `CompositionEditorLayout.svelte` and `TreeNodeMenu.svelte` call it where they call `mergeSchemas` with the list today. `addChild` and `#commit` pass
their result through `fitting`. `DragScene` gets an optional `publications`, and `changes` in `treeDrag.ts` uses `fitting`. `CompositionTree.svelte` puts
`editor?.publications` into the scene it gives `TreeDrag`.

`ComponentPicker.svelte` gets a prop `parent?: string`, the uid of the node whose slot it fills: `parentUid` from `Components.svelte`, `target?.parent` from
`TreeNodeMenu.svelte`. It takes the state with `findEditorState`, and the builds from the list it shows, not from the state, which may get them later. It leaves
out a component whose `misfitOf` has the code `compositions/does-not-fit`. Picking one calls `mergeComposable` with that list first, so that `addChild` judges by it. The name in
the sentence for an empty list is that of the placement's `above`.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/core/src/lib/script/components/composition/fit.ts`, `fit.server.ts` | New: the rule, and the reads for it |
| `packages/core/src/lib/script/components/composition/composition.server.ts`, `entry/index.ts` | Saving and creating |
| `packages/core/src/lib/script/components/composition/tree/index.ts`, `preview/grant.server.ts`, `preview/clientDraft.ts`, `user.server.ts` | Building, the grant, the draft |
| `packages/core/src/lib/script/components/publication/index.ts`, `types.ts`, `user.server.ts` | The list with builds |
| `packages/core/src/routes/(admin)/components/compositions/+page.server.ts`, `CreateComposition.svelte`, `ComposableComponentsState.svelte` | Creating |
| `packages/core/src/routes/(admin)/components/compositions/[compositionName]/**` | The state, the picker, dragging, the types |
| `packages/core/e2e/bucket.ts` | A helper that rewrites the `builds` of a pointer |
| `packages/docs/src/routes/guide/stability/+page.md` | One sentence: what is refused until a component is published again |
| The test files below, and existing tests whose dynamic components are published, or that render the picker | The tests, and `builds` in the pointers of their data |
| `.changeset/component-fit.md` | A minor for `core` |

## Tests

Existing tests keep their IDs, steps and number of assertions. The pointers of their dynamic components get `builds`. The tests below are new, with these components:

| Name | What it is |
| :-- | :-- |
| `web` | one build, bound to `web-esmodule` |
| `wasm` | one build for `wasm`, bound to nothing |
| `both` | those two builds |
| `old` | a pointer without `builds` |
| `never` | no pointer |
| `frame` | prebuilt |

### `packages/core/src/lib/script/components/composition/fit.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.COMPOSITION-25: $child under $above $outcome` | Every pair of `web`, `wasm`, `both`, `frame`, and each with nothing above | `misfitOf` of the placements | Each row of its table, with the exact message naming the first platform |
| `COMPONENTS.COMPOSITION-25: a build bound to a platform fits under the same one` | Both sides bound to `second`, then one of them to `third` | `misfitOf` | None, then the refusal for `third` |
| `COMPONENTS.COMPOSITION-25: prebuilt nodes between are looked through` | `web` under two `frame` under `wasm` | `misfitOf` | `web cannot stand under wasm` |
| `COMPONENTS.COMPOSITION-25: a component to publish again is refused on either side: $name` | `old` as root, `old` under `web`, `web` under `old`, `frame` under `old` | `misfitOf` | The exact `components/publish-again` with `old`, in the last case for `old` itself |
| `COMPONENTS.COMPOSITION-25: a prebuilt component is never judged by its pointer` | `frame` as root and under `wasm`, with its pointer in the publications | `placementsOf`, `placementUnder`, `misfitOf` | No placement, no refusal |
| `COMPONENTS.COMPOSITION-25: one never published is not judged, and counts as nothing above` | `never` under `wasm`, `web` under `never` under `wasm` | `misfitOf` | None |
| `COMPONENTS.COMPOSITION-25: below a node without a header there is nothing above: $name` | `web` under a `frame` whose header is missing, under `wasm` | `placementsOf`, `placementUnder` | Nothing above |
| `COMPONENTS.COMPOSITION-25: a slot that names no node is passed over, whatever it names` | A slot of `wasm` naming `toString`, `__proto__`, a node that is gone, and a `web` | `misfitOf` | The refusal of `web` |
| `COMPONENTS.COMPOSITION-25: of two components to publish again, the lower one is named first` | Both sides without `builds` | `misfitOf` | The lower one's name |
| `COMPONENTS.COMPOSITION-25: the first refusal is the first one depth first` | Two misfits, the deeper one in the earlier slot, stored in the other order | `misfitOf` | The deeper one's node |
| `COMPONENTS.COMPOSITION-25: placed anew is what was added, or stands under another node: $name` | Added, moved to another node, to another slot of the same node, reordered, removed, a changed value | `placedAnew` | The first two alone |
| `COMPONENTS.COMPOSITION-25: only what was placed anew is judged, with all below it` | A misfit elsewhere; a moved `frame` holding `web`, now under `wasm` | `fitting` | The refusal for `web`; without the move, the result itself |

A property test runs beside them: `COMPONENTS.COMPOSITION-25: a node fits exactly when every build above it is matched`. It makes random trees of the six components, and compares `misfitOf` with a
direct reading of the `pseudo` block for each node.

### `packages/core/src/lib/script/components/composition/compositions.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.COMPOSITION-25, COMPONENTS.COMPOSITION-4: saving refuses what does not fit: $name` | `web` added under `wasm`, moved there, and `frame` holding `web` moved there | `applyCompositionContents` | The exact refusal, and the entry has its old version and contents |
| `COMPONENTS.COMPOSITION-25: saving is judged by the publications of that moment` | `wasm` published again for the web only, before `web` is added under it, and the reverse | `applyCompositionContents` | Saved, and refused |
| `COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-25: a change elsewhere is saved beside a misfit, reading no pointer` | A stored misfit | A text changes, a node is removed, two are reordered | Saved, with no read of a pointer |
| `COMPONENTS.COMPOSITION-4: an unrelated damaged pointer does not stop a move` | A damaged pointer of a component in another branch | A node moves | Saved |
| `COMPONENTS.COMPOSITION-4: a pointer that cannot be read fails the save it is needed for: $name` | A damaged pointer of the moved component, and of the one above | A node moves under it | The save fails with the error of the read, and nothing is written |
| `COMPONENTS.COMPOSITION-2, COMPONENTS.COMPOSITION-25: a composition cannot start from a component to publish again` | `old`, then `frame` | `createCompositionIfAbsent` | The exact refusal and no entry, then an entry |
| `COMPONENTS.TREE-7: a build refuses a misfit and keeps the old tree: $name` | A built composition; then a `web` under a `wasm`, an `old`, both a slot under its minimum and a misfit | It is built | The refusal with ` (node <uid>)`, in the last case the minimum's; tree and build record unchanged |
| `COMPONENTS.TREE-7, COMPONENTS.TREE-1: a build judges the publications it pins` | The pointer of `wasm` changes after its first read | It is built | The builds judged and the `publicationId` pinned come from the same read |
| `COMPONENTS.TREE-7: a node never published does not stop a build` | `never` under `wasm` | It is built | A tree whose node has no pin, as today |

### `packages/core/src/lib/script/components/composition/user.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `AGENT.TOOL-10, AGENT.TOOL-12, COMPONENTS.COMPOSITION-25: adding and moving a node refuse what does not fit: $name` | `web` added under `wasm`, moved under it, moved to another slot of the same node | `addUserChildNode`, `moveUserNode` | Refused, refused with nothing written, moved |
| `COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-10: the permission is checked before the fit` | A misfit is added without `compositions:structure_edit` | `saveUserCompositionContents` | The permission denial, and no pointer above is read |

### `packages/core/src/lib/script/mcp/tools/compositions.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `AGENT.TOOL-9, AGENT.TOOL-10, AGENT.TOOL-12: the refusals of COMPONENTS.COMPOSITION-25 reach an agent: $name` | `old` as root and as child, `web` added and moved under `wasm` | The three tools | A tool error with the exact message |

### `packages/core/src/lib/script/components/composition/preview/grant.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.PREVIEW-1, COMPONENTS.TREE-7: the grant and a pin carry the builds of the pointer: $name` | `both`, `old`, `never`, `frame` | A grant, then `resolveUserPreviewComponentPin` | `builds` in their order for `both`, no such member for the others |

### `packages/core/src/lib/script/components/composition/preview/clientDraft.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.TREE-7, COMPONENTS.PREVIEW-1: a draft is refused as a build is: $name` | A misfit, an `old`, a `never` under `wasm` | `buildClientReadableTree` | The same messages as a build, and for the last a tree |
| `COMPONENTS.TREE-7, COMPONENTS.PREVIEW-1: a slot under its minimum is refused before a misfit` | Both in one draft | `buildClientReadableTree` | The refusal of the slot |
| `COMPONENTS.PREVIEW-1, COMPONENTS.TREE-2: the builds are not in the tree of a draft` | `both` | `buildClientReadableTree` | The node's members are those a build writes, and `nodeUid` |

### `packages/core/src/lib/script/components/publication/composition.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.PUBLICATION-7: each dynamic component comes with its builds: $name` | `both`, `old`, `frame`, one with a damaged pointer, one whose pointer cannot be read | The list is read | All five in the catalog's order: `builds` for `both`, a `publication` without them for `old`, no `publication` for the others |
| `COMPONENTS.PUBLICATION-7: the pointer of a prebuilt component is not read` | `frame` | The list is read | No read of its pointer |

### `packages/core/src/routes/(admin)/components/compositions/[compositionName]/editorState.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.COMPOSITION-5, COMPONENTS.COMPOSITION-21, COMPONENTS.COMPOSITION-25: an edit that does not fit changes nothing: $name` | The list is there; add, move, duplicate, paste | Each is done with a misfit | The exact message in a toast, the same working copy, no undo step |
| `COMPONENTS.COMPOSITION-25: until the list is there the editor does not judge` | No list yet | A misfit is added | It is in the working copy |
| `COMPONENTS.COMPOSITION-25: undo and redo are not judged` | A misfit that was stored, then removed | The removal is undone | It is back, and no message is shown |

### `packages/core/src/routes/(admin)/components/compositions/[compositionName]/treeDrag.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.COMPOSITION-21, COMPONENTS.COMPOSITION-25: a place where the node does not fit is not offered` | `web` dragged over a `wasm` and over a `frame` under it | `slotTarget`, `siblingTarget`, `acceptingSlots`, `rowTarget` | None there, and the places under a `web` stay |

### `packages/core/src/routes/(admin)/components/compositions/[compositionName]/CompositionTree.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.COMPOSITION-21, COMPONENTS.COMPOSITION-25: the outline drags by the builds of the list` | The state has the list, `web` beside a `wasm` with an empty slot | `web` is dragged over `wasm` | No place is shown, and dropping changes nothing |
| `COMPONENTS.PUBLICATION-7, COMPONENTS.COMPOSITION-25: adding a child from the outline offers what fits under that node` | A `wasm` with an empty slot | `Add child` in its menu | `both` is offered, `web` is not |

### `packages/core/src/routes/(admin)/components/compositions/[compositionName]/[nodeUid]/Editor/types/Components.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.PUBLICATION-7, COMPONENTS.COMPOSITION-25: the picker leaves out what does not fit` | A slot of `wasm`; `web`, `wasm`, `both`, `old`, `frame` | The picker opens | All but `web`; picking `old` shows its message and adds nothing |
| `COMPONENTS.PUBLICATION-7: the picker says when nothing can run there` | A slot of a `frame` under `wasm` that accepts `web` alone | The picker opens | The sentence, naming `wasm` |

### `packages/core/src/routes/(admin)/components/compositions/CreateComposition.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.COMPOSITION-2: the dialog says that a component has to be published again` | An answer with `components/publish-again` and its `message`, and one with another reason | `Create` | The message, and `Creation failed` for the other |

### `packages/core/src/routes/(admin)/components/compositions/actions.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.COMPOSITION-2: creating from a component to publish again is answered with its message` | `old` | `createComposition` | 400 with `reason` and `message`; the other refusals have no `message` |

### `packages/core/e2e/compositions.test.ts` (e2e)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.J-5f, COMPONENTS.COMPOSITION-25, COMPONENTS.TREE-7: a component does not fit` | Three dynamic components: an upper one with a slot and a third one whose pointers are rewritten to an unbound build for `wasm`, and a lower one left as published | Picker, paste of the lower one, save after the third lost that build meanwhile, build after it lost it later | Each step of the scenario, with the exact messages; the entry and the tree unchanged |

### `packages/core/e2e/mcp.test.ts` (e2e)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `AGENT.TOOL-10, COMPONENTS.COMPOSITION-25: an agent cannot add a component where it cannot run` | A parent whose pointer is rewritten to a build for `wasm` | `add_node` | A tool error with the exact message, and `get_composition` has the version it had |

## Steps

1. Baseline: core's unit tests, type check and lint, and `node docs/tools/check-docs.mjs docs`. RFC-0096 is committed.
2. Tests: the tests above, marked as expected failures, by another agent than the implementer.
3. Code, in this order: the rule, the server, building and the draft, the list, the editor. The markers go, and no assertion changes.
4. Documents: the statements in `changes` become current with their tests, and this RFC is `auditing`.

## Verification

```bash
pnpm --filter @genoacms/core run test:unit
GENOA_CONFIG=$PWD/packages/core/genoa.config/test.ts pnpm --filter @genoacms/core run check
pnpm --filter @genoacms/core run lint
node docs/tools/check-docs.mjs docs       # 0 error(s)
node docs/tools/check-diagrams.mjs docs   # 0 error(s)
```

The end-to-end files `compositions`, `mcp` and `preview` run against a bucket, so they run once, when the code is ready, together with those of RFC-0096 when both are.

A falsification audit of the statements, and a scenario audit of COMPONENTS.J-5f, are due (WORKFLOW §6.3). They are deferred with the others.
