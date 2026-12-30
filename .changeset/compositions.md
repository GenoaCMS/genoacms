---
'@genoacms/internal': minor
'@genoacms/sdk': minor
'@genoacms/svelte': minor
'@genoacms/react': minor
'@genoacms/vue': minor
'@genoacms/core': minor
---

Before you update, take `pages:read`, `pages:content_edit`, `pages:structure_edit`, `pages:publish` and `pages:delete` out of every stored role. One stored role that still holds one sets all stored roles aside. A role of the config that holds one does not type-check, and nobody gets in until the config is corrected and deployed again.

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
