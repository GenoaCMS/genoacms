# @genoacms/sdk

## 0.5.0

### Minor Changes

- [#83](https://github.com/GenoaCMS/genoacms/pull/83) [`7584051`](https://github.com/GenoaCMS/genoacms/commit/7584051ceecf36516e29d343a2a00bef9ed340ac) Thanks [@Hejtmus](https://github.com/Hejtmus)! - A dynamic component has targets: one body for each platform it is written for, all published together.

  Breaking: publish every dynamic component again and build every composition again, because the SDK refuses a publication made before. A language adapter declares `platforms` in its descriptor, takes a `platform` in every method and answers `platformBound`. The agent tool `save_component_source` takes `target`. A body saved while its component is being published is no longer lost.

- [#83](https://github.com/GenoaCMS/genoacms/pull/83) [`ea57a18`](https://github.com/GenoaCMS/genoacms/commit/ea57a18cf4985809e64ba217077608a6f9fa1398) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Before you update, take `pages:read`, `pages:content_edit`, `pages:structure_edit`, `pages:publish` and `pages:delete` out of every stored role. One stored role that still holds one sets all stored roles aside. A role of the config that holds one does not type-check, and nobody gets in until the config is corrected and deployed again.

  **Breaking:** pages are now called compositions, everywhere. No old name keeps working and nothing stored is moved, so update the CMS and its sites together.

  - Stored pages, their trees and build records are not listed and not served. The files stay under `.genoacms/pages/`; compositions are stored under `.genoacms/compositions/`. Change any storage rule or CDN rewrite of your own that names the old path.
  - The permissions are `compositions:read`, `compositions:content_edit`, `compositions:structure_edit`, `compositions:publish` and `compositions:delete`.
  - The screens are at `/components/compositions`, and reasons start with `compositions/`.
  - The signed types are `genoacms.compositionTree.v1`, `genoacms.compositionDraft.v1` and `genoacms.compositionWebhook.v1`. A document of an old type is refused with `envelope-wrong-type`.
  - A webhook receiver gets `composition.built` with the member `composition`. A failed delivery of a page can only be deleted.
  - The activity record names actions `composition.*` and their target `composition`. Entries written before keep the old names.
  - A link value holds `compositionName`.
  - The SDK: `genoa.composition()`, `Composition`, `CompositionView`, `DraftComposition`, `verifier.compositionTree()`, `compositionDraft()`, `compositionEvent()`, `compositionTreeDigest()`, and `<GenoaComposition composition>` in the Svelte, React and Vue packages.
  - The agent tools are `list_compositions`, `get_composition`, `create_composition`, `build_composition` and `delete_composition`, and tools take `composition` where they took `page`.

- [#72](https://github.com/GenoaCMS/genoacms/pull/72) [`5dc9854`](https://github.com/GenoaCMS/genoacms/commit/5dc985452f04361f663c0ad080bdbda409b5ec34) Thanks [@Hejtmus](https://github.com/Hejtmus)! - A previewed site can follow the node selected in the composition editor: `genoa.selectedNode(composition)` reads it, and `genoa.onselection(composition, listener)` is called when it changes. A renderer without DOM elements, such as a 3D scene, can then move to it.

  Breaking for code that implements the `Genoa` interface itself: it needs both new members.

- [#83](https://github.com/GenoaCMS/genoacms/pull/83) [`1392028`](https://github.com/GenoaCMS/genoacms/commit/1392028f8cc2c143d4dc7d0a7b24a931e5580685) Thanks [@Hejtmus](https://github.com/Hejtmus)! - A site can show components that were built for another platform than the browser's own. It says how with `runtimes`: a function beside a record of components, or a component of its framework, as in `svelte(components, { runtimes: { wasm: PixelCanvas } })`. `runWasm`, from `@genoacms/sdk/wasm`, runs a `wasm` build and everything below it, and answers its bytes. A site that registers no runtime behaves as before.

  A node gets the build for the same platform as the component above it, and a verifier takes the build for the first of its `platforms` that a publication has, no longer the first in the publication's own order.

### Patch Changes

- Updated dependencies [[`7584051`](https://github.com/GenoaCMS/genoacms/commit/7584051ceecf36516e29d343a2a00bef9ed340ac), [`ea57a18`](https://github.com/GenoaCMS/genoacms/commit/ea57a18cf4985809e64ba217077608a6f9fa1398)]:
  - @genoacms/internal@0.5.0

## 0.4.0

### Minor Changes

- [#59](https://github.com/GenoaCMS/genoacms/pull/59) [`52b315c`](https://github.com/GenoaCMS/genoacms/commit/52b315c81e2b6b05d5d9a1bf80df4b96e7883d26) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The preview shows the editor's unsaved page live. The browser signs each draft with a key the CMS delegates for ten minutes to one page; the SDK verifies that grant before the draft. Clicking an element in the preview selects its node in the editor, with `useGenoaNode` and `useGenoaNodeUid` in the framework packages and `genoa.selectNode` in the SDK. The editor previews at desktop, tablet and mobile widths.

  Breaking: `genoa.preview` refuses a draft that arrives without a grant, so the CMS and its consuming sites must be updated together. The framework packages now require `@genoacms/sdk` 0.4.0 or later.

## 0.3.0

### Minor Changes

- [#53](https://github.com/GenoaCMS/genoacms/pull/53) [`adf7f70`](https://github.com/GenoaCMS/genoacms/commit/adf7f704bd01e82890e4218326dfc0c6f9780655) Thanks [@Hejtmus](https://github.com/Hejtmus)! - A component attribute can reference documents of a collection (RFC-0064). The new attribute type `documentReference` holds a list of `{ collection, id }`, and may limit the collections it accepts and how many documents it holds. The page editor picks documents from the collection listing, and saving checks that each reference added names an accepted, existing collection the author may read. Agents set references with `set_values`. The TypeScript language adapter types such a parameter as `readonly unknown[]`.

  The published tree holds the references, not the documents. A site passes a resolver for each collection in `documents` of `hoistGenoa`, and its components receive the resolved documents.

  Breaking: a site on an earlier SDK refuses a page that holds references. Upgrade the site's `@genoacms/sdk` before an author uses the type.

- [#51](https://github.com/GenoaCMS/genoacms/pull/51) [`1e43fc5`](https://github.com/GenoaCMS/genoacms/commit/1e43fc5a6554b75f02fe320115afaa8729564ad3) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Breaking: `hoistGenoa` is the one place a site configures the SDK, with `components`, `documents` and `grants`. A page is read with `genoa.page(name)`, which answers `absent`, `refused` or `unreachable` in one shape, and rendered with `genoa.render(page)`. `resolvePage`, `renderPage`, `isChildren` and `genoa.pageTree` are removed; a resolved node lists its slots in `slots`. A component written in the CMS has no network unless the hoist grants `fetch`. A source of your own throws `UnreachableError` to be answered as unreachable. A long-lived verifier reads the key manifest again, so a rotated key needs no restart (RFC-0067).

  New: `defineRenderer`, the contract for framework integrations, and the packages `@genoacms/svelte`, `@genoacms/react` and `@genoacms/vue`.

- [#51](https://github.com/GenoaCMS/genoacms/pull/51) [`bd77215`](https://github.com/GenoaCMS/genoacms/commit/bd772155b483a57534148873b3ee1bb31e39e741) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Breaking: every component attribute now carries a qualifying prop name in `attribute.name`, enforced on save (non-empty) and publish (required) for both prebuilt and dynamic components, and required on MCP `update_component` (RFC-0066). The TypeScript language adapter names dynamic component parameters directly from `attribute.name` instead of deriving identifiers from `schema.title`, and removes `identifierFor`. In the SDK, `resolvePage` discriminates `ResolvedNode` by `type` with prebuilt `values` keyed by prop name via `attributeProps`, and `renderPage`/`renderResolved` invoke prebuilt components with a single named props object while dynamic components stay positional.

- [#53](https://github.com/GenoaCMS/genoacms/pull/53) [`adf7f70`](https://github.com/GenoaCMS/genoacms/commit/adf7f704bd01e82890e4218326dfc0c6f9780655) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Page webhooks: building a page sends a signed `page.built` event to the page's webhook URLs, at most 16, so a site rendered ahead of time learns what to render again (RFC-0065). URLs are set in the page's `Webhooks` dialog, or by an agent with `set_webhook_urls`. A failed delivery never fails the build: it is listed on `/configuration/webhooks`, where it can be sent again or deleted.

  An event is sent only to an origin the security policy lists in `webhookOrigins`, which is empty by default. The configuration accepts `security.webhookOrigins`, and a `webhooks` stanza with `attempts`, `attemptTimeoutSeconds`, `backoffMilliseconds` and `budgetSeconds`; a setting declared there cannot be changed on the screen. The screen requires the new permission `config:webhooks:manage`.

  In the SDK, `verifier.pageEvent` verifies and reads a received event, and `pageTreeDigest` gives the digest to compare with the event's `treeDigest`.

### Patch Changes

- [#51](https://github.com/GenoaCMS/genoacms/pull/51) [`239f09a`](https://github.com/GenoaCMS/genoacms/commit/239f09a40de804c86c474b28714812ed9d1ff611) Thanks [@Hejtmus](https://github.com/Hejtmus)! - A site can show the saved, unpublished draft of a page in place (RFC-0068). `genoa.preview({ origin })` accepts the signed drafts the page editor posts to the window, and `<GenoaPage>` shows a draft of its page. A site without a framework package follows a page with `genoa.ondraft`. `verifier.pageDraft` verifies and reads a draft. The page editor of `@genoacms/core` sends them (RFC-0069).

- Updated dependencies [[`adf7f70`](https://github.com/GenoaCMS/genoacms/commit/adf7f704bd01e82890e4218326dfc0c6f9780655), [`bd77215`](https://github.com/GenoaCMS/genoacms/commit/bd772155b483a57534148873b3ee1bb31e39e741), [`adf7f70`](https://github.com/GenoaCMS/genoacms/commit/adf7f704bd01e82890e4218326dfc0c6f9780655)]:
  - @genoacms/internal@0.4.0

## 0.2.1

### Patch Changes

- Updated dependencies [[`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee), [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee)]:
  - @genoacms/internal@0.3.0

## 0.2.0

### Minor Changes

- [`0d2fa49`](https://github.com/GenoaCMS/genoacms/commit/0d2fa496a5890a3227ef8852180ed075286710dd) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The key registry becomes a key manifest, `genoacms.keyRegistry.v2`: it lists each key with the
  SHA-256 of its public key, and each public key moves to a file of its own at
  `.genoacms/keys/public/<keyId>.json`, fetched only by a verifier that needs it. An envelope whose
  algorithm differs from the one its key was registered for is refused before its signature is checked.

  `@genoacms/core` no longer reads a `genoacms.keyRegistry.v1` registry: it refuses one with
  `registry/needs-migration`. Rotating writes the new key's file; revoking deletes the revoked key's
  file.

  `@genoacms/sdk` no longer reads a `genoacms.keyRegistry.v1` registry either. `verifyEnvelope` takes
  `{ alg, publicKey }` in place of a public key, `resolveKey` is removed, and `readKeyFile` and
  `keyFilePath` are added. `new Verifier({ …, minimumRegistrySequence })` takes the instance's secret
  mark and refuses a manifest below it.

### Patch Changes

- [`8acedc6`](https://github.com/GenoaCMS/genoacms/commit/8acedc65e678f2eec80980a025889f787d761157) Thanks [@Hejtmus](https://github.com/Hejtmus)! - `resolvePage` requests every publication a page pins at once instead of one node at a time, and the
  verifier loads the key registry while the first document is still downloading, sharing one load
  among concurrent verifications. Results are unchanged: a page with several faults still reports the
  first in depth-first page order.
