---
type: rfc
number: 75
title: Observing the selected preview node
status: auditing
commits: [a04594ce, 40fa3c9f]
audit: []
depends: [72]
architecture: [architecture/sdk.md]
changes: [SDK.INIT-1 breaking, SDK.PREVIEW-5 editorial, SDK.PREVIEW-6 added]
commit-subject: "feat(sdk): expose selectedNode and onselection for preview highlight state (RFC-0075)"
---

# RFC-0075: Observing the selected preview node

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

Consuming sites with non-DOM renderers (such as 3D canvases) can now read and subscribe to the node selected in the page editor through `genoa.selectedNode(page)` and `genoa.onselection(page, listener)`. The SDK feeds this state from the existing `highlight` preview message with zero wire protocol or editor changes.

Implements `sdk.md` SDK.U-11 (observing editor selection) and SDK.D-29 (selection state beside the draft board) for issue #61.

```ts
const focus = (nodeUid?: string) => { const mesh = artworks.get(nodeUid ?? ''); if (mesh) moveCameraTo(mesh.position) }
genoa.ondraft('sala-3d', draft => { rebuildScene(draft ?? published); focus(genoa.selectedNode('sala-3d')) })
genoa.onselection('sala-3d', focus)
```

## Specification

Adds SDK.PREVIEW-6 (observing the editor's selection) and scenario SDK.J-2d to `sdk.md`. Amends SDK.INIT-1 (hoisting the SDK) as `breaking` because `Genoa` gains two required members, which breaks TypeScript consumers who implement `Genoa` by hand. Amends SDK.PREVIEW-5 (interactive node selection and highlight) editorially to cross-reference SDK.PREVIEW-6.

### Amended statements

#### SDK.INIT-1 · Hoisting the SDK

`Genoa` gains two required members (`selectedNode` and `onselection`). Existing callers of `hoistGenoa` keep working unchanged, while consumers who implement `Genoa` by hand must provide both methods:

```ts
interface Genoa {
  /** The node of `page` selected in the page editor, or `undefined` when none is, or outside a preview. */
  selectedNode: (page: string) => string | undefined
  /** Calls `listener` when the node of `page` selected in the page editor changes, with `undefined` when none is selected any more, and at once when one already is. Answers a function that stops it. */
  onselection: (page: string, listener: (nodeUid?: string) => void) => () => void
}
```

#### SDK.PREVIEW-5 · Interactive node selection and highlight

Editorial: notes that the `highlight` message also updates the selection state in SDK.PREVIEW-6 (observing the editor's selection). Hover, selection overlay, and click-to-select behaviors do not change.

### New statements

#### SDK.PREVIEW-6 · Observing the editor's selection

`Genoa` exposes `selectedNode(page)` and `onselection(page, listener)` from SDK.INIT-1 (hoisting the SDK), fed by the existing `highlight` message in SDK.PREVIEW-2 (the preview channel). The hoisted SDK holds at most one selection, `{ page, nodeUid }`, beside the draft board. Listeners may be added before `preview` is called and survive a reopened channel. The SDK does not check that `nodeUid` exists in any tree.

| Case | Condition | Outcome |
| :-- | :-- | :-- |
| Selection set or changed | `highlight` carries a string `nodeUid` differing from the held `{ page, nodeUid }` | Held selection is replaced; listeners of a replaced other page receive `undefined`, then listeners of `page` receive `nodeUid` |
| Duplicate highlight | `highlight` repeats the currently held `page` and `nodeUid` | Ignored; no listener is called |
| Selection cleared for held page | `highlight` carries `nodeUid: null` for the held `page` | Held selection is cleared; listeners of `page` receive `undefined` |
| Clear for another page | `highlight` carries `nodeUid: null` for another page, or when none is held | Ignored; held selection and listeners are unchanged |
| Before draft or listener | `highlight` arrives with no draft shown or no listener for `page` | Held anyway so `selectedNode(page)` answers `nodeUid` when a draft or listener arrives |
| Channel closed | `preview` close function runs or channel is replaced | Held selection is cleared and listeners of the held page receive `undefined`; listeners remain registered |
| Subscribe while selected | `onselection(page, listener)` is called while `page` holds `nodeUid` | `listener(nodeUid)` runs synchronously during `onselection` |
| Subscribe while unselected | `onselection(page, listener)` is called while `page` has no selection | `listener` is not called |
| Local `selectNode` | Site calls `genoa.selectNode(page, nodeUid)` from SDK.PREVIEW-5 (interactive node selection) | Does not change `selectedNode`; the editor's `highlight` remains the source of truth |
| Outside preview | Rendering-only hoist, production, or server | `selectedNode(page)` returns `undefined` and `onselection` never calls `listener` |

Multiple listeners for one page are independent, and each stop function is idempotent. A listener stopped during delivery is not called. A listener that throws is reported with `console.error` while the others still run. If a newer selection replaces or clears the held value during delivery, remaining listeners are not given the stale value.

### Scenario

**SDK.J-2d. A non-DOM renderer follows the editor's selection.** SDK.INIT-1, SDK.PREVIEW-2, SDK.PREVIEW-6.

```mermaid
sequenceDiagram
  actor A as Author
  participant P as Page editor
  participant C as Consuming site
  participant E as SDK
  rect rgba(26,127,55,0.15)
    C->>E: genoa.ondraft(page, show) and genoa.onselection(page, focus) (SDK.INIT-1, SDK.PREVIEW-6)
  end
  C->>E: genoa.preview({ origin }) (SDK.PREVIEW-2)
  A->>P: select a node in the editor
  P->>E: postMessage({ kind: 'highlight', page, nodeUid }) (SDK.PREVIEW-2)
  rect rgba(26,127,55,0.15)
    E->>C: focus(nodeUid) (SDK.PREVIEW-6)
  end
  P->>E: postMessage({ kind: 'draft', id, draft, grant }) (SDK.PREVIEW-2)
  E->>C: show(draft)
  rect rgba(26,127,55,0.15)
    C->>E: genoa.selectedNode(page) (SDK.PREVIEW-6)
    E-->>C: nodeUid (SDK.PREVIEW-6)
  end
  C->>E: close preview channel (SDK.PREVIEW-2)
  rect rgba(26,127,55,0.15)
    E->>C: focus(undefined) (SDK.PREVIEW-6)
  end
```

## Non-goals

- Changing the `genoacms.preview.v1` wire protocol or the page editor.
- Changing SDK.PREVIEW-5 (interactive node selection and highlight) DOM overlay or scroll behavior.
- Verifying that a highlighted `nodeUid` exists in the current page tree.
- Adding framework-specific selection helpers in the Svelte, React, or Vue packages.
- Putting selection subscriptions on `PageView` (which is recreated on every draft).
- Replacing `selectedNode` and `onselection` with an `onhighlight` callback alone.

## Critique

**Pros**
- Symmetric with `selectNode` and `ondraft`, so non-DOM renderers follow the same pattern already used for drafts.
- Holding the single `{ page, nodeUid }` beside the draft board solves the race where `highlight` arrives before the debounced draft.
- Reuses the existing `highlight` message with zero editor or protocol changes.
- Deduplicating repeated `{ page, nodeUid }` avoids redundant camera or scene moves when the editor re-posts `highlight` after each accepted draft.

**Cons & trade-offs**
- Adding two required members to `Genoa` is breaking for TypeScript consumers who construct a `Genoa` object by hand, requiring a minor bump at `0.y.z`.
- Because the SDK does not check whether `nodeUid` exists in the tree, callers must tolerate unknown IDs (for example while a draft is still debouncing).

**Blindspots & missed edge cases**
- A listener that triggers a newer selection or clears the selection synchronously during delivery must not let the outer delivery loop send the stale value to remaining listeners.
- Registering the same callback function twice must keep both subscriptions independent so stopping one does not stop the other.
- Replacing a channel by calling `preview` with a new valid origin clears the held selection and notifies listeners with `undefined`, while an invalid origin throws before touching the open channel.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

### Selection board

Create `packages/sdk/src/preview/selection.ts` mirroring `packages/sdk/src/preview/board.ts`:

```ts
// SDK.PREVIEW-6
type SelectionListener = (nodeUid?: string) => void

interface SelectionBoard {
  selected: (page: string) => string | undefined
  follow: (page: string, listener: SelectionListener) => () => void
  highlight: (page: string, nodeUid: string | null) => void
  clear: () => void
}

function createSelectionBoard (): SelectionBoard
```

Internal rules for `createSelectionBoard()`:
- Hold `let held: { page: string, nodeUid: string } | undefined` and `pages = new Map<string, Set<{ notify: SelectionListener }>>()`.
- Wrap each registered `listener` in a fresh `{ notify: listener }` object so duplicate registrations stay independent and stopping is idempotent.
- Delete a page's `Set` from `pages` when its last listener stops.
- `hand(listener, nodeUid)` runs `listener.notify(nodeUid)` inside `try / catch`, logging errors with `console.error`.
- `isStillDue(page, listener, expected)` checks `pages.get(page)?.has(listener) === true && selected(page) === expected` before each call in `deliver(page, expected)`.
- `highlight(page, nodeUid)`:
  - When `nodeUid === null`: ignore unless `held?.page === page`; otherwise clear `held = undefined` and call `deliver(page, undefined)`.
  - When `held?.page === page && held.nodeUid === nodeUid`: return without calling listeners.
  - Otherwise: capture `previous = held`, set `held = { page, nodeUid }`, call `deliver(previous.page, undefined)` if `previous !== undefined && previous.page !== page`, then call `deliver(page, nodeUid)`.
- `clear()`: if `held === undefined`, return; capture `page = held.page`, set `held = undefined`, and call `deliver(page, undefined)`. Listeners remain in `pages`.
- `follow(page, listener)`: add wrapped listener to `pages`, and if `held?.page === page`, call `hand(wrapped, held.nodeUid)` synchronously before returning the stop function.

### Channel and hoist wiring

- In `packages/sdk/src/preview/channel.ts`: accept `selection: SelectionBoard` alongside `Accepting` in `openChannel` (for example `Omit<Accepting, 'isOpen'> & { selection: SelectionBoard }`).
  - In `highlight`: call both `inspector.highlight(page, nodeUid)` and `accepting.selection.highlight(page, nodeUid)`.
  - In `close`: call `accepting.selection.clear()` alongside `accepting.board.discard()`.
- In `packages/sdk/src/hoist.ts`:
  - Add `selectedNode` and `onselection` to `interface Genoa` with the exact JSDoc comments from `SDK.INIT-1`.
  - Pass `selection: SelectionBoard = createSelectionBoard()` into `renderingGenoa` and expose `selectedNode: selection.selected` and `onselection: selection.follow`.
  - In `readingGenoa`: create one `selection = createSelectionBoard()`, pass it to `renderingGenoa` and `previewing`.
- Framework packages (`packages/svelte`, `packages/react`, `packages/vue`) do not construct `Genoa` by hand (tests spread `{ ...genoa, ondraft }` from `hoistGenoa`), so no framework files need edits.
- In `packages/sdk/README.md`: add a short subsection under `### Selecting a node` showing `selectedNode` and `onselection` with the 3D scene snippet from `Summary`.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/sdk/src/preview/selection.ts` | Create `createSelectionBoard()`, `SelectionBoard`, and `SelectionListener` for `SDK.PREVIEW-6`. |
| `packages/sdk/src/preview/selection.test.ts` | Add unit tests covering `SDK.PREVIEW-6` selection board state, delivery, and re-entrancy. |
| `packages/sdk/src/preview/channel.ts` | Forward `highlight` messages to `selection.highlight` and call `selection.clear()` on channel close. |
| `packages/sdk/src/preview/channel.test.ts` | Add unit tests wiring `highlight`, `selectNode`, and channel close/reopen to `selectedNode` and `onselection`. |
| `packages/sdk/src/hoist.ts` | Add `selectedNode` and `onselection` to `Genoa` and wire `createSelectionBoard()`. |
| `packages/sdk/src/hoist.test.ts` | Add unit tests for rendering-only hoist and subscribing to `onselection` before `preview`. |
| `packages/sdk/README.md` | Document `selectedNode` and `onselection` with the 3D scene usage snippet. |

## Tests

### `packages/sdk/src/preview/selection.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.PREVIEW-6: highlight sets, replaces across pages, and deduplicates the same selection` | Listeners on `home` and `about` | Highlight `home/a`, repeat `home/a`, highlight `about/b`, then `about/c` | `home` gets `['a', undefined]`, `about` gets `['b', 'c']`, and `selected` matches each step |
| `SDK.PREVIEW-6: null highlight clears only the held page and ignores other pages` | Held selection `home/a` with listeners on `home` and `about` | Highlight `about/null`, then `home/null`, then `home/null` again | `about` is never called; `home` gets `undefined` once and `selected('home')` is `undefined` |
| `SDK.PREVIEW-6: selection is held without listeners and delivered synchronously on subscribe` | Empty board with no listeners | Highlight `home/a`, then subscribe to `home` and `about` | `home` listener receives `'a'` during `follow`; `about` listener is not called |
| `SDK.PREVIEW-6: clear notifies the held page and keeps listeners registered` | Held selection `home/a` with listener on `home` | Call `clear()`, then highlight `home/b` | Listener receives `undefined` then `'b'`; `selected('home')` becomes `undefined` then `'b'` |
| `SDK.PREVIEW-6: duplicate listeners are independent and stop is idempotent` | Same callback registered twice on `home` | Stop the first twice, then highlight `home/a` | Callback runs once for `'a'` |
| `SDK.PREVIEW-6: stopped, throwing, and superseded listeners follow delivery guarantees` | Three listeners on `home`: first stops second or throws or highlights `home/new` | Highlight `home/old` | Stopped listener is skipped, throwing listener logs to `console.error` while others run, and superseded listeners never receive `'old'` |

### `packages/sdk/src/preview/channel.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.PREVIEW-6, SDK.PREVIEW-2, SDK.J-2d: highlight messages update selectedNode and onselection before and after drafts` | Framed hoist with `onselection('home', fn)` and open `preview` | Parent posts `highlight` for `home/n1` (before any draft), repeats `home/n1`, then posts `home/null` | `selectedNode('home')` tracks `'n1'` then `undefined`, and `fn` receives `['n1', undefined]` |
| `SDK.PREVIEW-6, SDK.PREVIEW-5: selectNode does not change selectedNode without a highlight reply` | Open preview channel with `onselection('home', fn)` | Site calls `genoa.selectNode('home', 'n1')` | `selectedNode('home')` remains `undefined` and `fn` is not called |
| `SDK.PREVIEW-6, SDK.PREVIEW-2: closing or replacing the preview channel clears selection and keeps listeners` | Open channel with held `home/n1` and listener on `home` | Close channel, reopen `preview`, then parent posts `highlight` `home/n2` | Listener receives `undefined` on close and `'n2'` after reopen |

### `packages/sdk/src/hoist.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.INIT-1, SDK.PREVIEW-6: rendering hoist returns undefined from selectedNode and never calls onselection` | Rendering-only `hoistGenoa({})` | Call `selectedNode('home')` and `onselection('home', fn)` then stop twice | `selectedNode` is `undefined`, `fn` is never called, and stopping does not throw |
| `SDK.INIT-1, SDK.PREVIEW-6: onselection registered before preview receives highlights once opened` | Reading hoist in a framed window with `onselection('home', fn)` called before `preview` | Open `preview` and parent posts `highlight` `home/n1` | `fn` receives `'n1'` and `selectedNode('home')` returns `'n1'` |

## Steps

1. Baseline: run `pnpm --filter @genoacms/sdk run test` and `pnpm run docs:check`.
2. Tests: add the unit tests in `packages/sdk/src/preview/selection.test.ts`, `packages/sdk/src/preview/channel.test.ts`, and `packages/sdk/src/hoist.test.ts` as expected failures.
3. Implementation: create `packages/sdk/src/preview/selection.ts`, wire it into `packages/sdk/src/preview/channel.ts` and `packages/sdk/src/hoist.ts`, update `packages/sdk/README.md`, and remove expected-failure markers without changing assertions.
4. Run §Verification across `@genoacms/sdk` and the three framework packages to confirm type compatibility.
5. Update `docs/architecture/sdk.md` to current (remove `**New**` markers and `State: new (RFC-0075)`, list the test files on `SDK.PREVIEW-6`, and update `verified`), and set this RFC to `status: auditing` with `commits`. The falsification audit is skipped by the author's decision, so this RFC ends `auditing`.

## Verification

```bash
pnpm --filter @genoacms/sdk run build
# expected: 0 errors

pnpm --filter @genoacms/sdk run test
# expected: all tests pass, including SDK.PREVIEW-6, SDK.INIT-1, and SDK.J-2d

pnpm --filter @genoacms/svelte --filter @genoacms/react --filter @genoacms/vue run build
# expected: 0 errors

pnpm --filter @genoacms/svelte --filter @genoacms/react --filter @genoacms/vue run test
# expected: all tests pass

pnpm run docs:check
# expected: 0 error(s)
```

By the author's decision, the falsification audit (WORKFLOW §6.3) is skipped for this RFC, and the
RFC ends in `status: auditing` once its implementation commits land.
