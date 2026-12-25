---
type: rfc
number: 68
title: Preview channel
status: auditing
commits: [159834b2, 239f09a4]
audit: []
depends: [67]
architecture: [architecture/sdk.md]
changes: [SDK.INIT-1 compatible, SDK.FRAMEWORK-2 compatible, SDK.PREVIEW-1 added, SDK.PREVIEW-2 added, SDK.PREVIEW-3 added]
commit-subject: "feat(sdk,svelte,react,vue,docs): preview channel for signed page drafts (RFC-0068)"
---

# RFC-0068: Preview channel

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

A site can now show the saved, unpublished draft of a page in place. After `genoa.preview({ origin })`,
the SDK accepts drafts that the page editor posts to the window, verifies them and renders them
instead of the published page.

Implements `sdk.md` SDK.U-7 (preview channel) and SDK.U-9 (preview decisions of issue #30), with SDK.D-10, SDK.D-13,
SDK.D-14 and SDK.D-15. This is the receiving side of issue #30, and it defines the format of a signed draft.
Building, signing and posting drafts in core stays under issue #30. Core must also answer each
`ready` with its latest draft of that page (SDK.PREVIEW-2).

A framework application adds one line:

```ts
const genoa = await hoistGenoa({ rootPublicKey, storage, components: svelte({ Hero }) })
genoa.preview({ origin: 'https://cms.example.com' })   // <GenoaPage> now shows drafts of its page
```

A site without a framework package also says which page it shows, and swaps it:

```ts
const page = await genoa.page('home')
genoa.ondraft('home', async draft => {            // undefined: the draft is discarded
  const next = await genoa.render(draft ?? page)
  if (next.ok) main.replaceChildren(next.value)
  else if (!draft) main.replaceChildren()       // nothing is published to go back to
})
```

## Specification

This RFC adds SDK.PREVIEW-1 (a signed page draft), SDK.PREVIEW-2 (the preview channel) and SDK.PREVIEW-3 (showing a draft) to
`sdk.md`, in a new group `SDK.PREVIEW`. It amends SDK.INIT-1 (hoisting) and SDK.FRAMEWORK-2 (framework
components), and adds use case SDK.J-2 with scenarios SDK.J-2a and SDK.J-2b.

`sdk.md` is the only architecture document that changes.

### Amended statements

#### SDK.INIT-1 · Hoisting the SDK (`sdk.md`)

As RFC-0067 gives it, with two methods more:

```ts
interface Genoa {
  render: (page: Page, options?: RenderCallOptions) => Promise<Rendered>   // SDK.RENDER-1
  view: <C>(page: Page, options?: RenderCallOptions) => Viewed<C>          // SDK.RENDER-3
  ondraft: (name: string, show: (draft?: DraftPage) => void) => () => void  // SDK.PREVIEW-2
}

interface ReadingGenoa extends Genoa {
  verifier: Verifier
  page: (name: string) => Promise<Page>                                    // SDK.RESOLVE-4
  preview: (options: PreviewOptions) => () => void                         // SDK.PREVIEW-2
}
```

The row of the rendering hoist becomes:

| Case | Condition | Outcome |
| :-- | :-- | :-- |
| Rendering hoist | Neither is given | Nothing is read, and the answer has no `page`, `verifier` or `preview` |

#### SDK.FRAMEWORK-2 · `<GenoaPage>` and `<Children>` (`sdk.md`)

Every framework package exports both, used as in this Svelte example:

```svelte
<GenoaPage page={data.page} />

<!-- inside the Gallery component, which receives { images, children } -->
<Children nodes={children} />
```

`<GenoaPage>` takes `page`, and optionally `passthrough`, `onrefused: (reason: string) => void` and
`onfailure: (failure: NodeFailure) => void`. `<Children>` takes `nodes`, a slot's value. `passthrough`
and `onfailure` are passed to `genoa.view` (SDK.RENDER-3), and act as on a `render` call (SDK.INIT-2, SDK.RENDER-1).

| Case | Outcome |
| :-- | :-- |
| `genoa.view` refuses the page (SDK.RENDER-3) | Nothing is rendered, and `onrefused` gets the reason, or `console.error` when it is absent |
| A prebuilt node | The registered component, in the framework's own tree, with the node's `values` as props |
| A slot prop | The child nodes, which the component renders with `<Children>` |
| A dynamic node, in a browser | Rendered by `view.render`, its DOM nodes placed in an element styled `display: contents` |
| A dynamic node, rendered on a server | An empty element, filled in the browser |
| Another `page` is passed, with no draft shown | The new page replaces the old |
| A draft of `page.name` is handed over (SDK.PREVIEW-3) | It is shown in place of `page`, as another page would be |
| A `page` of the same name is passed while a draft is shown | The draft stays |
| The draft is discarded (SDK.PREVIEW-2) | `page` is shown again |
| A `page` of another name is passed | The draft is dropped, and the new page is shown |
| A `page` of the dropped draft's name is passed later | `page` is shown, until `ondraft` hands over a draft |

A dynamic component's nodes are placed, never turned into markup. A prebuilt component's own error
inside the framework tree is handled as the framework handles any other.

| Used outside its provider | Fails with |
| :-- | :-- |
| `<GenoaPage>` outside a provided hoist | `genoa-not-provided: GenoaPage is outside a provided hoist` |
| `<Children>` outside a `<GenoaPage>` or a mounted component | `genoa-not-provided: Children is outside a GenoaPage or a mounted component` |

In a browser, a mounted `<GenoaPage>` says that `page.name` is shown, with `genoa.ondraft` (SDK.PREVIEW-2),
whether `page` is `ok` or not. It stops saying so when it is unmounted or given another name. A
server render says nothing.

### New statements

#### SDK.PREVIEW-1 · A signed page draft (`sdk.md`)

A page draft is a signed envelope (`signing.md` SIGNING.ENVELOPE-1) of the type `genoacms.pageDraft.v1`, signed by
a subordinate key. Its payload has exactly these members:

```ts
interface PageDraft {
  draft: true
  name: string             // the page's name
  signedAt: number         // when it was signed, ms since the Unix epoch; orders drafts (SDK.PREVIEW-3)
  root: ReadablePageNode   // SDK.READ-2, SDK.READ-3
}
```

`root` is the tree that building the saved page would write ([`components/`](../architecture/components/README.md) COMPONENTS.TREE-2,
COMPONENTS.TREE-3, COMPONENTS.TREE-5). A draft is never a published page: `verifier.pageTree`, and so `genoa.page`, refuses one with
`envelope-wrong-type: expected genoacms.pageTree.v1, found genoacms.pageDraft.v1` (SDK.READ-2).

`verifier.pageDraft(candidate: unknown): Promise<Verdict<PageDraft>>`, exported from
`@genoacms/sdk/verify`, verifies the envelope (`signing.md` SIGNING.VERIFY-1, SIGNING.ENVELOPE-5, SIGNING.ENVELOPE-6) and then refuses
with the first of these. A draft has no expiry, and its age is not judged.

| Case | Reason |
| :-- | :-- |
| The payload is not an object with exactly those four members | `page-draft-malformed: payload` |
| `draft` is not `true` | `page-draft-malformed: draft` |
| `name` is not a non-empty string | `page-draft-malformed: name` |
| `signedAt` is not a non-negative safe integer (`Number.isSafeInteger`) | `page-draft-malformed: signedAt` |
| `root` is not a tree (SDK.READ-2) | `page-draft-malformed: root: <SDK.READ-2's reason>` |

#### SDK.PREVIEW-2 · The preview channel (`sdk.md`)

```ts
interface PreviewOptions { origin: string }   // the origin of the page editor's window

type PreviewMessage =
  // the editor to the site; `draft` is the envelope of SDK.PREVIEW-1
  | { protocol: 'genoacms.preview.v1', kind: 'draft', id: string, draft: unknown }
  // the site to the editor
  | { protocol: 'genoacms.preview.v1', kind: 'ready', page: string }
  | { protocol: 'genoacms.preview.v1', kind: 'accepted', id: string }
  | { protocol: 'genoacms.preview.v1', kind: 'refused', id: string, reason: string }
```

`genoa.preview({ origin })` (SDK.INIT-1) opens the channel, and returns a function that closes it.
`genoa.ondraft(name, show)` says that the page `name` is shown, and returns a function that says it
no longer is. No channel is open until `preview` is called.

| Case | Outcome |
| :-- | :-- |
| `origin` does not parse, or is not an `http:` or `https:` origin as a URL parser writes it | `preview` throws `TypeError: preview origin must be an origin such as https://cms.example.com` |
| There is no window, or the window has no parent window | Nothing is listened to and nothing is sent |
| A `message` event from the parent window, its `origin` exactly equal to `origin`, holding a `draft` message with a string `id` | Handled by SDK.PREVIEW-3 |
| Any other `message` event, whatever its `data` | Ignored, with no reply |
| `preview` is called again, with a valid `origin` | The earlier channel is closed, as in the next row, and the new one opened |
| The channel is closed | Later messages are ignored, a draft still being resolved is dropped with no reply, and each listener holding a draft is given `undefined` |

`preview` judges `origin` first, before it looks for a window or touches an open channel. So an
invalid one throws on a server too, and a call that throws leaves the open channel working. The close
function of a channel that a later `preview` replaced does nothing.

Every message the site sends goes to the parent window, with `origin` as its target origin. An open
channel sends `ready` on every `ondraft` call, also for a page shown again. On opening, it sends one
for each page name already shown.

A listener added for a name whose draft is held is given that draft during the `ondraft` call. The
sender of drafts answers each `ready` with its latest draft of that page, when it has one (issue
#30). So a page shown again, its draft forgotten (SDK.PREVIEW-3), shows the published page until the sender
answers.

#### SDK.PREVIEW-3 · Showing a draft (`sdk.md`)

```pseudo
draft = verifier.pageDraft(message.draft)                 // SDK.PREVIEW-1
require a listener of draft.name
require draft.signedAt is not older than the one shown for draft.name
page = resolve draft.root with the hoisted documents      // SDK.RESOLVE-1, SDK.RESOLVE-3
require that genoa.view(page) accepts it                  // SDK.RENDER-3
require the listener and the order again
call every listener of draft.name with page               // kept in memory only
send accepted with the message's id
```

A listener is given a `DraftPage`, `{ ok: true, name, root }`, which is a `Page` (SDK.RESOLVE-4), or
`undefined` when the draft is discarded (SDK.PREVIEW-2). The SDK keeps a draft in memory only: it writes it
to no storage, web storage included, and to no cache. `genoa.page` never answers it. A failed
requirement sends `refused` with the message's `id` and this reason:

| Case | Reason |
| :-- | :-- |
| SDK.PREVIEW-1 refuses the draft | SDK.PREVIEW-1's, or the envelope's |
| No listener has the draft's name | `preview-page-not-shown: '<name>'` |
| A draft signed later is already shown for the name | `preview-draft-superseded: '<name>'` |
| Resolution refuses it (SDK.RESOLVE-1, SDK.RESOLVE-3) | that refusal's |
| `genoa.view` refuses it (SDK.RENDER-3) | `genoa.view`'s |
| Reading fails as SDK.RESOLVE-4 answers `unreachable` | the `unreachable` reason of SDK.RESOLVE-4 |
| Anything else is thrown | `preview-failed: <error>`, and the error goes to `console.error` |

A refused draft changes neither what is shown nor its time. A draft of a name with no listener is
refused before any publication it pins is read.

The order is judged again when a draft's resolution finishes. So a draft older than the one shown is
never shown, whatever order they finish in. Only a later `signedAt` supersedes. Of drafts of one page
with an equal `signedAt`, the one that finishes resolving last is shown.

The shown draft and its time are kept while the name has a listener. They are forgotten when its last
listener is gone, or the channel is closed. A listener that throws is reported to `console.error`, and
the others are still called.

### Use case and scenarios

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| SDK.J-2 | Preview a saved page | Author, Consuming site | |

**SDK.J-2a. A site shows the saved draft of a page.** SDK.INIT-1, SDK.PREVIEW-1, SDK.PREVIEW-2, SDK.PREVIEW-3, SDK.RESOLVE-1, SDK.FRAMEWORK-2.

```mermaid
sequenceDiagram
  actor A as Author
  participant P as Page editor
  participant C as Consuming site
  participant E as SDK
  participant S as Default bucket
  A->>P: open the page in the editor
  P->>C: load the site in a frame
  C->>E: hoistGenoa, then genoa.preview({ origin }) (SDK.INIT-1, SDK.PREVIEW-2)
  C->>E: show the page, with GenoaPage or genoa.ondraft(name) (SDK.FRAMEWORK-2, SDK.PREVIEW-2)
  E-->>P: ready, with the page's name (SDK.PREVIEW-2)
  opt the saved page differs from the published one
    P->>E: the signed draft of the saved page (SDK.PREVIEW-1, SDK.PREVIEW-2)
  end
  loop each later save
    A->>P: save the page
    P->>E: the signed draft of the saved page (SDK.PREVIEW-1, SDK.PREVIEW-2)
  end
  Note over P,E: the editor answers each ready with its latest draft (SDK.PREVIEW-2)
  E->>S: read the signing key's file and the pinned publications (SDK.PREVIEW-3, SDK.RESOLVE-1)
  E-->>C: the draft as a page, held in memory only (SDK.PREVIEW-3)
  C-->>A: the draft, in place of the published page (SDK.FRAMEWORK-2)
  E-->>P: accepted (SDK.PREVIEW-3)
```

**SDK.J-2b. A site refuses a draft.** SDK.PREVIEW-1, SDK.PREVIEW-2, SDK.PREVIEW-3.

```mermaid
sequenceDiagram
  participant P as Page editor
  participant E as SDK
  P->>E: a draft message (SDK.PREVIEW-2)
  alt not signed by this instance, or not a draft
    E-->>P: refused, with the reason (SDK.PREVIEW-1)
  else another page than the one shown, or an older draft
    E-->>P: refused, preview-page-not-shown or preview-draft-superseded (SDK.PREVIEW-3)
  else a component the site lacks, or a publication it cannot use
    E-->>P: refused, with the reason (SDK.PREVIEW-3)
  end
  Note over E: what is shown stays (SDK.PREVIEW-3)
```

### Target diagram

The component diagram of `sdk.md` gains the channel and its sender:

```mermaid
flowchart LR
  site[Consuming site]
  editor[Page editor of the CMS]
  subgraph sdk [SDK]
    hoist[Hoisting]
    verify[Verifier: fetch and verify]
    resolve[Resolution]
    render[Rendering and the renderer contract]
    preview[Preview channel]
  end
  site -->|hoistGenoa| hoist
  site -->|genoa.preview| preview
  editor -.->|signed drafts| preview
  preview --> verify
  preview -->|draft| resolve
  hoist -->|page| resolve
  hoist -->|render| render
  classDef new stroke:#1a7f37,stroke-width:3px
  class preview new
```

The system diagram of the documentation index does not change: core does not send drafts yet.

## Non-goals

- Core's sending side: building, signing and posting drafts, answering each `ready`, the permission
  to do so, and what the page editor shows. It stays under issue #30.
- Updates while typing, and any debouncing. A draft is sent when the editor opens a page whose saved state differs from its publication, after each save, and in answer to each `ready`.
- Data that a component fetches on a server.
- Sites that do not run the SDK.
- A preview key of its own, or any expiry of a draft.
- Running unpublished component code.
- Any change to publishing, page trees or publications.
- Showing drafts in a server render.

## Critique

**Pros**
- One line turns preview on in a framework application, and a site that never calls it listens to
  nothing.
- A draft is the same plain data a published page is, so every renderer shows it unchanged.
- The draft's own type keeps it off the published path, also for SDK versions without a preview.
- No new key, secret or service: the key that signs page trees signs drafts.
- Only published component code runs, since a draft pins publications as a build does.
- A page never published can be previewed.
- The editor learns why a draft was refused.

**Cons & trade-offs**
- Previewing needs a hoist that reads, in the browser. A site that renders its server's pages must add
  one, and reads the key manifest for every visitor unless it hoists so only when framed.
- The site's document resolvers must work in that browser.
- A site without a framework package writes the swap itself.
- `accepted` means the draft reached the site's listeners, not that every component drew.
- **Replay.** A draft has no expiry. What protects it is the origin check, its own type and flag, the
  page's name, and that the SDK keeps it in memory only.
- So a signed draft someone kept can be shown again at any later time, by a window of the CMS's origin
  that frames the site. It shows content this CMS signed, in that frame alone. Revoking the key ends
  it.
- Ordering by `signedAt` holds only while the page stays shown. After a reload, an older kept draft is
  accepted.

**Blindspots & missed edge cases**
- **Framing:** a site whose headers forbid framing by the CMS's origin cannot be previewed, and the
  SDK cannot tell.
- **No ready:** a site that answers 404 without showing the page never says it is shown. So a page
  never published stays unpreviewable there.
- **Stale publication:** a component edited and not republished can make a draft refuse with
  `node-missing-attribute`.
- **Unbuildable drafts:** a slot under its minimum fails the build, so no draft is sent. A component
  never published gives `node-unpublished`.
- **Unpublished documents:** resolvers run as the site's visitor, so a draft document they do not
  answer is left out.
- **Copies:** the SDK keeps no draft, but the site's listener is given plain data and could store it.
- **Kept nowhere:** the tests show only that `genoa.page` does not answer a draft and that web
  stores are untouched. A copy kept by any other means would pass them.
- **Stubbed window:** the channel tests run in Node. Real `MessageEvent` origins and `WindowProxy`
  identity are not exercised, so a browser run stays wanted.
- **Rotation:** the first draft signed by a new key can wait up to 5 seconds (SDK.READ-4).
- **Traffic:** every saved draft reads each publication it pins again.
- **Server clocks:** two server instances whose clocks disagree can stamp a later save earlier, and
  the SDK then refuses it as superseded.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

RFC-0067 is implemented first. Names below (`readNode`, `verifyDocument`, `readPage`, `resolveTree`,
`viewPage`) are those it leaves behind. SDK.INIT-1 and SDK.FRAMEWORK-2 are marked **New** (RFC-0068) in
`sdk.md`: RFC-0067 implements them as its own text gives them, and leaves those markers.

What this RFC relies on in core, read at `36a37633` (`sdk.md` SDK.S-2). Change nothing there:

- `pageEntryToReadableTree` builds a tree and writes nothing. `uploadReadablePageTree` and the
  webhooks are separate calls.
- Core's `DocumentType` union lacks `genoacms.pageDraft.v1`. The issue #30 work adds it.

### Draft reading (SDK.PREVIEW-1)

New `packages/sdk/src/verify/pageDraft.ts`:

```ts
const PAGE_DRAFT_DOCUMENT = 'genoacms.pageDraft.v1'
interface PageDraft { draft: true, name: string, signedAt: number, root: ReadablePageNode }
const readPageDraft = (payload: JsonValue): Read<PageDraft>
```

- `root` is read with `readNode` of `pageTree.ts`.
- `packages/sdk/src/verify/client.ts` adds `pageDraft (candidate: unknown): Promise<Verdict<PageDraft>>`,
  shaped as `pageEvent` is: `verifyDocument`, then `readPageDraft`.
- `packages/sdk/src/verify/index.ts` exports `PAGE_DRAFT_DOCUMENT`, `readPageDraft` and `PageDraft`.

### Listeners (SDK.PREVIEW-2, SDK.PREVIEW-3)

New `packages/sdk/src/preview/board.ts`, one board per hoisted answer:

```ts
type DraftPage = Extract<Page, { ok: true }>
type ShowDraft = (draft?: DraftPage) => void
interface DraftBoard {
  follow: (name: string, show: ShowDraft) => () => void
  follows: (name: string) => boolean
  followed: () => string[]
  isSuperseded: (name: string, signedAt: number) => boolean   // signedAt < the shown draft's
  show: (page: DraftPage, signedAt: number) => void
  discard: () => void                                          // undefined to holders, drafts and times forgotten
  onfollow: (hook: (name: string) => void) => () => void
}
const createDraftBoard = (): DraftBoard
```

- `follow` calls the `onfollow` hook on every registration, and gives the new listener a held draft
  before it returns.
- `show` keeps the page and its time for the name.
- `show` and `discard` catch what a listener throws, and pass it to `console.error`.
- Removing a name's last listener deletes its draft and time.

### Accepting a draft (SDK.PREVIEW-3)

New `packages/sdk/src/preview/accept.ts`:

```ts
interface Accepting {
  verifier: Verifier
  documents: DocumentResolvers
  board: DraftBoard
  view: (page: DraftPage) => Viewed
  isOpen: () => boolean
}
type Answer = { kind: 'accepted' } | { kind: 'refused', reason: string } | undefined   // undefined: closed
const acceptDraft = async (accepting: Accepting, candidate: unknown): Promise<Answer>
```

- One function per step of SDK.PREVIEW-3's `pseudo` block.
- `packages/sdk/src/page.ts`: split `readPage` so that resolving a tree, with its `unreachable`
  classification, is `pageOfTree (verifier, name, tree, documents): Promise<Page>`. Both callers use it.
- An `UnreachableError` from `verifier.pageDraft` answers `<reason>: <message>`, as `readPage` does.
- Any other throw answers `preview-failed: ${String(error)}` and calls `console.error(error)`.

### Channel (SDK.PREVIEW-2)

New `packages/sdk/src/preview/channel.ts`:

```ts
interface PreviewOptions { origin: string }
const openChannel = (accepting: Omit<Accepting, 'isOpen'>, options: PreviewOptions): () => void
```

- Read `window` at call time, never at module load.
- Valid origin: `new URL(origin).origin === origin` and the protocol is `http:` or `https:`. A URL that
  does not parse throws the same `TypeError`.
- A message is read when `event.source === window.parent`, `event.origin === origin`, and `data` has
  `protocol: 'genoacms.preview.v1'`, `kind: 'draft'` and a string `id`.
- Post with `window.parent.postMessage(message, origin)`.
- Closing removes the listener and the `onfollow` hook, then calls `board.discard()`. A channel
  already closed does nothing.
- The origin is checked before `window` is read.

`packages/sdk/src/hoist.ts` creates the board, gives every answer `ondraft`, and gives the reading
answer `preview`. It checks the options, then closes an open channel, then opens the new one. `packages/sdk/src/index.ts` exports the types
`PreviewOptions`, `PreviewMessage`, `DraftPage` and `PageDraft`.

### Framework packages (SDK.FRAMEWORK-2)

Each `GenoaPage` keeps a `draft`, shows `draft` when its name is `page.name` and `page` otherwise, and
follows in the browser only, keyed on `page.name` alone:

| Package | Follow in | Unfollow in |
| :-- | :-- | :-- |
| Svelte | `$effect` over a `$derived` name | its cleanup, which also clears `draft` (`$state.raw`) |
| React | `useEffect` on `[genoa, page.name]` | its cleanup, which also clears the state |
| Vue | `watch` of `() => page.name`, started in `onMounted` | `onCleanup`, which also clears the ref |

The view is derived again from whatever is shown.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/sdk/src/verify/pageDraft.ts`, `verify/client.ts`, `verify/index.ts` | The draft format and `verifier.pageDraft` (SDK.PREVIEW-1). |
| `packages/sdk/src/preview/board.ts`, `accept.ts`, `channel.ts` | Listeners, the steps of SDK.PREVIEW-3, the window channel (SDK.PREVIEW-2). |
| `packages/sdk/src/page.ts`, `hoist.ts`, `index.ts` | `pageOfTree` (SDK.PREVIEW-3), `ondraft` and `preview` (SDK.INIT-1). |
| `packages/sdk/README.md` | Preview: the call, the messages, the draft format. |
| `packages/svelte/src/GenoaPage.svelte` | Show drafts (SDK.FRAMEWORK-2). |
| `packages/react/src/GenoaPage.tsx` | Show drafts (SDK.FRAMEWORK-2). |
| `packages/vue/src/GenoaPage.ts` | Show drafts (SDK.FRAMEWORK-2). |
| Tests | The test files under `## Tests`. |
| `packages/docs/src/routes/guide/consumer/+page.md` | Turning preview on, the swap without a framework package, framing headers. |
| `.changeset/preview-channel.md` | `@genoacms/sdk` only, patch. The framework packages are not yet published, and first publish as `0.1.0` (RFC-0067). |
| `docs/architecture/sdk.md`, `docs/README.md`, `docs/MAP.md`, `docs/rfcs/README.md` | Updated to current after the code (Steps 5). |

## Tests

No assertion of an existing test changes.

Channel tests stub the global `window` with an `EventTarget` whose `parent` has a `postMessage` spy.
They dispatch `Object.assign(new Event('message'), { data, origin, source })`.

### `packages/sdk/src/verify/pageDraft.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.PREVIEW-1: a signed draft is accepted with its name, time and tree` | A draft signed by the current key | `verifier.pageDraft` | Valid, with `draft`, `name`, `signedAt` and `root` |
| `SDK.PREVIEW-1: a draft is never read as a published page` | A draft envelope stored at a page's path | `verifier.pageTree` | `envelope-wrong-type: expected genoacms.pageTree.v1, found genoacms.pageDraft.v1` |
| `SDK.PREVIEW-1: genoa.page refuses a draft stored at a page's path` | A draft envelope stored at the path of `home` | `genoa.page('home')` | `kind: 'refused'` with that reason |
| `SDK.PREVIEW-1: a published tree is not a draft` | A signed page tree | `verifier.pageDraft` | `envelope-wrong-type: expected genoacms.pageDraft.v1, found genoacms.pageTree.v1` |
| `SDK.PREVIEW-1: a changed payload is refused` | Drafts whose `name`, `signedAt` or `draft` was altered after signing | `verifier.pageDraft` | `envelope-signature-invalid` |
| `SDK.PREVIEW-1: a draft of a revoked key is refused` | A manifest revoking the signing key | `verifier.pageDraft` | `key-unresolvable: <keyId> is unknown or revoked` |
| `SDK.PREVIEW-1: a malformed payload is refused member by member` | Signed payloads, each breaking one row of the table | `verifier.pageDraft` | That row's `page-draft-malformed: …` |
| `SDK.PREVIEW-1: the age of a draft is not judged` | Drafts whose `signedAt` is 0 and far in the future | `verifier.pageDraft` | Valid |
| `SDK.PREVIEW-1: a signedAt beyond the safe integers is malformed` | A signed draft whose `signedAt` is 2^53 | `verifier.pageDraft` | `page-draft-malformed: signedAt` |

### `packages/sdk/src/preview/channel.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.PREVIEW-2: an origin that is not one is refused` | `*`, a path or trailing slash, `ftp:`, an upper-case host, a default port, no scheme, `null`, an empty string | `genoa.preview` on each, and on `http://localhost:5173` | Each throws the `TypeError`, the last does not |
| `SDK.PREVIEW-2: an invalid origin throws without a window too` | No `window` global | `genoa.preview` with `*` | Throws the `TypeError` |
| `SDK.PREVIEW-2: a call that throws leaves the open channel working` | A shown draft of `home` | `preview` with `*`, then a later draft | The call throws, the listener gets no `undefined`, and the draft is `accepted` |
| `SDK.PREVIEW-2: without a window nothing happens` | No `window` global | `genoa.preview` | Answers a close function, and throws nothing |
| `SDK.PREVIEW-2: without a parent window nothing is listened to` | `window.parent` is `window` | A valid draft message | No listener call, nothing posted |
| `SDK.PREVIEW-2: messages from elsewhere are ignored` | Other and look-alike origins, other sources, another protocol or kind, no string `id`, `data` that is no object | Each is dispatched, then a genuine draft | Only the genuine draft reaches the listener and is answered |
| `SDK.PREVIEW-2: ready is sent for every page shown, to the origin` | `home` followed twice before `preview` | `about` and `home` are followed, then `news` is followed, unfollowed and followed again | One `ready` per name on opening and one per later call, each with `origin` as target |
| `SDK.PREVIEW-2: a second preview replaces the channel` | A shown draft of `home` | `preview` with another origin | The listener gets `undefined`, `ready` goes to the new origin, and the first origin is ignored |
| `SDK.PREVIEW-2: the close function of a replaced channel does nothing` | A replaced channel, and a draft shown by the new one | The first close function, then a later draft | The listener gets no `undefined`, and the draft is `accepted` |
| `SDK.PREVIEW-2: a new listener gets the held draft at once` | An accepted draft of `home` | `home` and `about` are followed | The new listener of `home` has the draft when `ondraft` returns, `about` has none, and each sends `ready` |
| `SDK.PREVIEW-2: closing discards the draft` | An accepted draft | The close function, then a later draft and a new listener | The holder gets `undefined`, the new listener and the others nothing, and nothing more is posted |
| `SDK.PREVIEW-2, SDK.PREVIEW-3: a draft resolving at close is dropped` | A gated publication read | The channel is closed or replaced, then the gate opens | No listener call, no reply |
| `SDK.PREVIEW-3, SDK.J-2a: an accepted draft reaches every listener of its page` | Two listeners of `home` | A draft of `home` | Both get `{ ok: true, name: 'home', root }`, and `accepted` carries the `id` |
| `SDK.PREVIEW-3, SDK.RESOLVE-3, SDK.J-2a: a draft resolves its documents with the hoisted resolvers` | A draft with a reference | It is posted | The listener's page holds the resolver's document |
| `SDK.PREVIEW-3: a draft is kept nowhere` | No tree for `home`, watched web stores, an accepted draft | `genoa.page('home')`, before and after a tree is published | `absent`, then the published tree. No web store is touched |
| `SDK.PREVIEW-3, SDK.J-2b: a draft of a page not shown is refused` | A listener of `about` only | A draft of `home` | `preview-page-not-shown: 'home'`, no publication read |
| `SDK.PREVIEW-3, SDK.J-2b: an older draft never replaces a newer one` | A newer draft accepted | An older one | `preview-draft-superseded: 'home'`, the listener not called again |
| `SDK.PREVIEW-3: a draft signed at the same time replaces the shown one` | A draft accepted | Another with the same `signedAt` | `accepted`, and the listener gets the second |
| `SDK.PREVIEW-3: of equal drafts the one that finishes last is shown` | The first draft's publication read is gated | A second of equal `signedAt` is accepted, then the gate opens | The first is `accepted` too, and the listener gets it last |
| `SDK.PREVIEW-3: an older draft that finishes last is refused` | The older draft's publication read is gated | The newer is accepted, then the gate opens | The older answers `preview-draft-superseded: 'home'` |
| `SDK.PREVIEW-3: a page unshown during resolution is refused` | A gated publication read | The listener unregisters, then the gate opens | `preview-page-not-shown: 'home'` |
| `SDK.PREVIEW-3: the time is forgotten with the last listener` | Two listeners, a newer draft accepted | An older draft comes after one leaves, and again after both leave and a third follows | Superseded, then `accepted`. The third got only the older draft |
| `SDK.PREVIEW-3, SDK.J-2b: a draft that does not verify is refused` | A page tree, an altered draft, an unflagged one, an unsigned payload and no draft | Each is posted | Each is refused with its envelope or `page-draft-malformed` reason, the listener not called |
| `SDK.PREVIEW-3, SDK.J-2b: a draft that cannot be resolved changes nothing` | A shown draft | A draft of a later time with an unpublished node, then a sound one of a time between | `node-unpublished: …`, then `accepted` |
| `SDK.PREVIEW-3, SDK.J-2b: a draft using an unregistered component is refused` | A hoist lacking one component | It is posted | `component-not-supplied: …` |
| `SDK.PREVIEW-3: unreachable storage is answered as such` | A source and a resolver that throw `UnreachableError` | A draft needing each is posted | `fetch-failed: …` and `resolver-failed: …`, the listener not called |
| `SDK.PREVIEW-3: a key manifest that cannot be re-read is answered as unreachable` | A copy 60,000 ms old, a source then throwing `UnreachableError` | A draft is posted, so `verifier.pageDraft` throws | `refused` with `fetch-failed: …`, the listener not called |
| `SDK.PREVIEW-3: an unexpected error is answered and logged` | A resolver throwing a `TypeError` | A draft is posted | `preview-failed: TypeError: …`, and `console.error` got the error |
| `SDK.PREVIEW-3: a throwing listener does not stop the others` | Two listeners, the first throws | A draft is posted | The second is called, and `accepted` is sent |

### `packages/sdk/src/hoist.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.INIT-1, SDK.PREVIEW-2: only a reading hoist has preview` | A reading and a rendering hoist | Their members are read | Both have `ondraft`, and only the reading one has `preview` |

### `packages/svelte/src/page.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.FRAMEWORK-2, SDK.J-2a: a draft of the shown page replaces it` | A mounted `GenoaPage`, a spied `ondraft` | The listener gets a draft | Only the draft's content |
| `SDK.FRAMEWORK-2: a discarded draft gives the page back` | A shown draft | The listener gets `undefined` | The page's content |
| `SDK.FRAMEWORK-2: a page of the same name keeps the draft` | A shown draft | Another `page` of the name | The draft stays |
| `SDK.FRAMEWORK-2: a page of another name drops the draft` | A shown draft | A `page` of another name, then one of the first name | Each new page is shown, not the draft, and `ondraft` is called with the other name |
| `SDK.FRAMEWORK-2: a failed page shows a draft of its name` | A `page` of kind `absent` | The listener gets a draft | The draft's content |
| `SDK.FRAMEWORK-2: unmounting stops following` | A mounted `GenoaPage` | Unmounted | The unfollow function was called |
| `SDK.FRAMEWORK-2: a server render follows nothing` | A spied `ondraft` | Rendered with `svelte/server` | `ondraft` not called |

### `packages/react/src/page.test.tsx` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.FRAMEWORK-2, SDK.J-2a: a draft of the shown page replaces it` | A rendered `GenoaPage`, a spied `ondraft` | The listener gets a draft | Only the draft's content |
| `SDK.FRAMEWORK-2: a discarded draft gives the page back` | A shown draft | The listener gets `undefined` | The page's content |
| `SDK.FRAMEWORK-2: a page of the same name keeps the draft` | A shown draft | Another `page` of the name | The draft stays |
| `SDK.FRAMEWORK-2: a page of another name drops the draft` | A shown draft | A `page` of another name, then one of the first name | Each new page is shown, not the draft, and `ondraft` is called with the other name |
| `SDK.FRAMEWORK-2: a failed page shows a draft of its name` | A `page` of kind `absent` | The listener gets a draft | The draft's content |
| `SDK.FRAMEWORK-2: unmounting stops following` | A rendered `GenoaPage` | Unmounted | The unfollow function was called |
| `SDK.FRAMEWORK-2: a server render follows nothing` | A spied `ondraft` | `renderToString` | `ondraft` not called |

### `packages/vue/src/page.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.FRAMEWORK-2, SDK.J-2a: a draft of the shown page replaces it` | A mounted `GenoaPage`, a spied `ondraft` | The listener gets a draft | Only the draft's content |
| `SDK.FRAMEWORK-2: a discarded draft gives the page back` | A shown draft | The listener gets `undefined` | The page's content |
| `SDK.FRAMEWORK-2: a page of the same name keeps the draft` | A shown draft | Another `page` of the name | The draft stays |
| `SDK.FRAMEWORK-2: a page of another name drops the draft` | A shown draft | A `page` of another name, then one of the first name | Each new page is shown, not the draft, and `ondraft` is called with the other name |
| `SDK.FRAMEWORK-2: a failed page shows a draft of its name` | A `page` of kind `absent` | The listener gets a draft | The draft's content |
| `SDK.FRAMEWORK-2: unmounting stops following` | A mounted `GenoaPage` | Unmounted | The unfollow function was called |
| `SDK.FRAMEWORK-2: a server render follows nothing` | A spied `ondraft` | `renderToString` | `ondraft` not called |

## Steps

1. **Baseline:** RFC-0067 is implemented. Run the Verification commands and record the counts.
2. **Tests first:** an agent that has not seen the implementation writes the tests of `## Tests` with
   `it.fails`, and commits them on their own.
3. **Code:** the draft format, the board, accepting, the channel, `genoa.page`'s split and the hoist,
   in that order. Then the framework packages, the site docs and the changeset.
4. Remove every `it.fails` without changing an assertion, and commit with `commit-subject`.
5. **Documents to current:** remove the RFC-0068 markers of `sdk.md`, fill the `- Test:` lines, update
   `verified` and `docs/README.md`, regenerate `docs/MAP.md`, and set `status: auditing` with `commits`.
6. **Audit:** as below.

**Stop point:** core's sending side is not part of this RFC. Do not change `packages/core`.

## Verification

```bash
node docs/tools/check-docs.mjs docs
# 0 error(s)
pnpm --filter @genoacms/internal --filter @genoacms/sdk --filter @genoacms/svelte --filter @genoacms/react --filter @genoacms/vue test
# all pass, no it.fails left for RFC-0068
pnpm -r build
# 0 errors
node scripts/test-level.mjs unit
# all pass
```

No run against core is possible until issue #30's sending side exists, so the e2e level stays wanted.

Run a falsification audit of every statement in `changes`, and a scenario audit of SDK.J-2a and SDK.J-2b, by an
agent that wrote none of the code. Record them as Verification entries and name them in `audit`.
Findings are fixed by amending this RFC.
