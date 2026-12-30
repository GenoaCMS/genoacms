# @genoacms/svelte

## 0.3.0

### Minor Changes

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

- [#83](https://github.com/GenoaCMS/genoacms/pull/83) [`1392028`](https://github.com/GenoaCMS/genoacms/commit/1392028f8cc2c143d4dc7d0a7b24a931e5580685) Thanks [@Hejtmus](https://github.com/Hejtmus)! - A site can show components that were built for another platform than the browser's own. It says how with `runtimes`: a function beside a record of components, or a component of its framework, as in `svelte(components, { runtimes: { wasm: PixelCanvas } })`. `runWasm`, from `@genoacms/sdk/wasm`, runs a `wasm` build and everything below it, and answers its bytes. A site that registers no runtime behaves as before.

  A node gets the build for the same platform as the component above it, and a verifier takes the build for the first of its `platforms` that a publication has, no longer the first in the publication's own order.

## 0.2.0

### Minor Changes

- [#59](https://github.com/GenoaCMS/genoacms/pull/59) [`52b315c`](https://github.com/GenoaCMS/genoacms/commit/52b315c81e2b6b05d5d9a1bf80df4b96e7883d26) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The preview shows the editor's unsaved page live. The browser signs each draft with a key the CMS delegates for ten minutes to one page; the SDK verifies that grant before the draft. Clicking an element in the preview selects its node in the editor, with `useGenoaNode` and `useGenoaNodeUid` in the framework packages and `genoa.selectNode` in the SDK. The editor previews at desktop, tablet and mobile widths.

  Breaking: `genoa.preview` refuses a draft that arrives without a grant, so the CMS and its consuming sites must be updated together. The framework packages now require `@genoacms/sdk` 0.4.0 or later.

## 0.1.1

### Patch Changes

- [#54](https://github.com/GenoaCMS/genoacms/pull/54) [`d9100f4`](https://github.com/GenoaCMS/genoacms/commit/d9100f45f8cdb7c0e6953490bf199e33d3501bda) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Requires `@genoacms/sdk` 0.3.0 or later. An earlier SDK was accepted without a warning, and importing the package then failed.
