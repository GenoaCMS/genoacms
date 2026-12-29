---
type: background
---

# Component code and publication: background

Why [`publication.md`](publication.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-4

**A description and its editing history are separate objects, and the description is written
first (CATALOG-1, HISTORY-1).** The history is a list of deep-diff steps beside the stored object.
*Why:* the description is what gets published and signed, and must not carry the author's
afternoon. With no transaction across two objects, writing the description first means a failure
loses undo depth, not correctness.
*Cost:* compositions still store their history inline in the entry, so their two halves are one object.

### D-5

**Each save records the step against what storage holds (HISTORY-1).** The previous state is read
from storage, not taken from the client.
*Why:* an undo replays the recorded step, and a client reporting its own "before" could make undo
restore a state that never existed.
*Cost:* a read before every write. A save that started from an older state than storage
holds is refused (HISTORY-2).

### D-6

**A dynamic component has one draft and no commits (CODE-1).** `body` is rewritten on every
save; `publishedBody` is what the last publication compiled. Publishing builds from the draft.
*Why:* publication is the only act that produces anything; a second gate in front of it had no
state of its own to record. Undo covers what commits were used for.
*Cost:* there is no stored revision between publications except the undo history.

### D-7

**A release is one signed document, written once (PUBLICATION-4, PUBLICATION-5).** It carries the description
and, for a dynamic component, the compiled bundles, each with its platform and guard ceilings. A
mutable pointer names the latest. Everything that can refuse runs before anything is written, and
the document is written before the pointer.
*Why:* two documents signed separately had to be checked against each other by every consumer. A
document consumers cache by path must never change under that path. A pointer to a missing document
is worse than a document nothing points to.
*Cost:* a consumer downloads bundles for platforms it cannot run. A failure between the two writes
leaves an unreferenced document behind.

### D-8

**No change, no publication (PUBLICATION-2).** A publication needs the description's digest, the body,
or the signature the body is wrapped in to differ from the last publication.
*Why:* a publication is a signed, permanent artifact and a new pin for compositions; one that says nothing
new is noise in the audit trail.
*Cost:* the signature is compared by the adapter's emitted text, so an adapter changing its output
makes every dynamic component publishable again.

### D-9

**The language adapter assembles and compiles; core never sees assembled source (PUBLICATION-3,
CODE-3).** Core passes the body and the shape. The adapter emits the signature, analyzes, compiles
and maps diagnostics back to the body's lines. The security policy is read once per publication,
and the same ceilings and origins are analyzed, compiled in and recorded.
*Why:* the entry function's syntax and the type each attribute becomes are facts about the target
language; a second emitter in core would drift from the one that compiles.
*Cost:* only one adapter exists, so the contract has not met a second language.

### D-30

**A dynamic component's parameter is its prop name, or nothing (CODE-3, PUBLICATION-1).** It supersedes the conversion of `schema.title` into an identifier, which only the adapter's source recorded. A name the adapter cannot declare is refused, never altered. Publishing checks prop names before analysis.
*Why:* a converted label changes the signature when the label changes, and differs from the name the publication signs. A suffixed name would be one the author never chose. The early check gives both kinds one refusal.
*Cost:* CATALOG-15 accepts words TypeScript reserves, so a dynamic component can save such a name and not publish it. A body written against converted names must be edited before it works again.

### D-46

**A dynamic component's language is chosen when it is created, and never changes (CODE-6).**
*Why:* a body in one language is no body in another, and neither is any step of its history. The kind of a component is
fixed for the same reason.
*Cost:* whoever chose the wrong language creates the component again, and places it again on its compositions.

### D-49

**A component is built for several targets, each from a body of its own (CODE-7, CODE-8, PUBLICATION-8).**

```text
Ghost skin        attributes: color, size          shared by both
  web-esmodule    const c = dom.element('canvas')  …
  wasm            const pixels = new Uint8Array(…) …
```

*Why:* U-29. A body for the web makes DOM nodes, so it would almost never compile for `wasm`. With shared attributes, an editor fills in one
set of fields, and each consumer gets the build it can run.
*Cost:* the bodies can drift apart, and nothing compares what they show. One mistake in one target keeps the others from being published, so that a
publication never lacks a target it says it has. A component published before has to be published again, and
its undo history is lost. Its code stays (U-32).

### D-52

**The rules for TypeScript stop mistakes and direct use. Whoever needs more uses Liquid (CODE-11, CODE-12).**

```ts
self.location.href                          // refused: self is not on the list
const reach = (() => 0)['constr' + 'uctor']  // not refused: no rule sees a name that is not written
```

*Why:* a list of refused names always misses some, as F-56 shows, and each browser adds more. A list of allowed names misses none. It is also
short enough to read. But no list sees a name that is put together while the component runs. To refuse that, every `list[key]` would have to be refused too, and much
ordinary code with it. A template in Liquid cannot express any of it (`language-adapter-liquid.md` LIQUID.ADAPTER-6), so the stronger guarantee is there already,
as a choice of the component's language (CODE-6). The author decided so on 2026-12-27.
*Cost:* the permission to write a component in TypeScript means trusting that person with the pages that show it. A name the list lacks needs a new release of
the adapter, and a component that used one has to be corrected before it is published again.

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-13 | *History.* **No server-side record says who edited what.** The dashboard's activity is the browser's own list of recently opened items. Only a publication names its publisher (PUBLICATION-4); a page tree records neither who built it nor when (TREE-1). | fixed, RFC-0052 (`70476dcd`, auditing; stays open without a logging provider per `activity.md` ACTIVITY.U-11) |
| F-14 | *History.* **Publishing reports a permission denial as a failed result (PUBLICATION-6),** where the document service of [`collections.md`](../collections.md) COLLECTIONS.DOCUMENT-5 throws it. The form logs every failure to the console. | fixed, RFC-0056 (`08a98222`) |
| F-16 | *History.* **A dynamic component was always created in `typescript` (CODE-1).** No operation set or changed `language`, so a second language adapter could be configured and never used. | fixed, RFC-0092 (`f2bb81f5`) |
| F-20 | **Since SvelteKit 3.1 (RFC-0043), the remote forms of saving a body, publishing and deleting a dynamic component fail (CODE-4, PUBLICATION-1, CATALOG-9).** Their inputs were plain named fields; SvelteKit 3.1 requires every field of a remote form to come from `form.fields.<name>.as(...)`, so each keystroke threw `form_field_unbound` and no submission reached the server. The Playwright suite in `packages/core/tests/`, which covered publishing, runs in no CI job, though RFC-0043 says it runs on `main`. Found 2026-11-01 in use, reproduced in Chromium. | fixed, with a regression test at level `e2e` |
| F-27 | *History.* **A publication signed by a revoked key cannot be signed again without changing the component (PUBLICATION-2).** Revoking a key makes every publication it signed stop verifying (SIGNING.SCREEN-4), and nothing re-signs them. Publishing again is how a component gets a fresh signature, but PUBLICATION-2 refuses it while the description's digest, the body and the emitted signature equal those of the pointer, and none of them records the key. Building a page does not help either: it pins the pointer's `publicationId` (TREE-2), which is the publication that no longer verifies. So every page pinning the component stops rendering it until someone edits the component and publishes the edit. Found 2026-11-20 by reading `hasChanged` in `packages/core/src/lib/script/components/publication/index.ts` against `revokeSubordinateKey` in `signing/registry.server.ts`. | fixed, RFC-0056 (`08a98222`) |
| F-29 | **The slot picker and the create-page dialog could stop showing `Loading components...` and `Could not load components: <message>`, and no test would notice (PUBLICATION-7).** Only `ComposableComponentsState.svelte` was mounted on its own; nothing verified that `Components.svelte` and `CreatePage.svelte` delegate to it. Found 2026-12-10 by the falsification audit of RFC-0054 (S-1). | fixed, RFC-0054 (`e21aecff`) |
| F-30 | **A slot could offer components its `items.enum` excludes, or hide the ones it lists, and no test would notice (PUBLICATION-7).** `getPossibleSubcomponents` in `Components.svelte` was untested at every level. Found 2026-12-10 by the falsification audit of RFC-0054 (S-1). | fixed, RFC-0054 (`e21aecff`) |
| F-31 | **The page editor could swallow a failed composable-components listing into an empty list, showing `<NothingToCompose />` instead of the error, and no test would notice (PUBLICATION-7).** No test checked that a failed publications listing reaches the page as a rejected `composableComponents` promise. Found 2026-12-10 by the falsification audit of RFC-0054 (S-1). | fixed, RFC-0054 (`e21aecff`) |
| F-33 | **A slot with `items.enum: []` could accept no component, or match `items.enum` by name prefix, and no test would notice (PUBLICATION-7, CATALOG-3).** The F-30 browser test checked absent `enum`, `['Hero', 'Card']`, and `['Unknown']`, omitting `[]` and prefix-sharing names. Found 2026-12-10 by the falsification re-audit of RFC-0054 (S-2). | fixed, RFC-0054 (`e0258434`) |
| F-52 | *History.* **A body saved while its component is being published is lost.** Breaks HISTORY-2, by which nothing is overwritten unnoticed. Publishing reads the definition, analyzes and compiles, and then writes back the definition it read, with no condition on its version. The step stays in the history, but the body is gone from the definition. Found 2026-12-27 by reading `advanceDefinition` while checking RFC-0096. | fixed, RFC-0096 (`7584051c`) |
| F-53 | *History.* **Code of a component can run without any limit.** Breaks nothing stated: no statement says what the limits are put into. The TypeScript adapter puts them into the entry function. A body that closes that function with a `}` of its own can declare functions after it, and a loop in one of those is not counted: a browser hangs, though the policy sets a ceiling. The security rules (`SAST`) do read that code. It takes the permission to write components. Found 2026-12-27 by a trial before RFC-0098. | fixed, RFC-0098 (`a26a8985`) |
| F-54 | *History.* **Some calls inside a component cost nothing.** Breaks nothing stated. The TypeScript adapter counts functions and methods, and leaves out getters, setters, constructors, the first values of fields, and the defaults of parameters. A getter that reads itself twice, 40 levels deep, holds the browser as an endless loop would. It takes the permission to write components. Found 2026-12-27 by an independent check of RFC-0098. | fixed, RFC-0098 (`a26a8985`) |
| F-56 | *Publication.* **Code of a component for the web can still reach the page around it, and run without any limit.** Breaks the purpose of the security rules (`SAST-01`, `SAST-02`, `SAST-05`), which no document lists yet. They refuse names one by one, such as `window` and `eval`, and miss others for the same things: `self`, `top`, `parent`, `frames`, `cookieStore`, `sessionStorage`, `location`. So `self['ev' + 'al']('…')` is published and runs. `WebAssembly` is missing too: a loop in its bytes spends nothing. It takes the permission to write components. Older than RFC-0098. Found 2026-12-27 by its second independent check. The author decided the same day: a list of the names a component may use replaces the lists of refused ones, in an RFC of its own after RFC-0100. | fixed, RFC-0101 (`0a93c15a`) |
| F-57 | *Publication.* **A component that only compares a value it was given could not be published.** Breaks the purpose of the security rule `SAST-11`, which no document lists yet. The TypeScript adapter took each operator ending in `=` for a write, so `passthrough.count !== 1` was refused, and `<=` too. Older than RFC-0100. Found 2026-12-27 while writing the skins of the game in C. | fixed (`8206ec64`) |
