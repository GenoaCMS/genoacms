# @genoacms/svelte

## 0.2.0

### Minor Changes

- [#59](https://github.com/GenoaCMS/genoacms/pull/59) [`52b315c`](https://github.com/GenoaCMS/genoacms/commit/52b315c81e2b6b05d5d9a1bf80df4b96e7883d26) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The preview shows the editor's unsaved page live. The browser signs each draft with a key the CMS delegates for ten minutes to one page; the SDK verifies that grant before the draft. Clicking an element in the preview selects its node in the editor, with `useGenoaNode` and `useGenoaNodeUid` in the framework packages and `genoa.selectNode` in the SDK. The editor previews at desktop, tablet and mobile widths.

  Breaking: `genoa.preview` refuses a draft that arrives without a grant, so the CMS and its consuming sites must be updated together. The framework packages now require `@genoacms/sdk` 0.4.0 or later.

## 0.1.1

### Patch Changes

- [#54](https://github.com/GenoaCMS/genoacms/pull/54) [`d9100f4`](https://github.com/GenoaCMS/genoacms/commit/d9100f45f8cdb7c0e6953490bf199e33d3501bda) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Requires `@genoacms/sdk` 0.3.0 or later. An earlier SDK was accepted without a warning, and importing the package then failed.
