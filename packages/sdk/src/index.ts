/**
 * The GenoaCMS client SDK.
 *
 * The package root is the **web** SDK: it fetches, verifies, executes and renders. Executing a
 * `web-esmodule` needs an ES module host and rendering is framework-specific, so neither is portable
 * and neither pretends to be — other platforms are third-party work against the verification
 * specification, and `@genoacms/sdk/verify` is the half that specification describes.
 *
 * A consumer that only wants a verdict imports `./verify` and never ships an executor it cannot use.
 * One that renders imports this and starts with `hoistGenoa`.
 */

export * from './verify/index.js'
export { hoistGenoa } from './hoist.js'
export type { Genoa, ReadingGenoa, ReadingOptions, RenderingOptions } from './hoist.js'
export type { Composition, CompositionFailureKind } from './composition.js'
export type { PreviewOptions, PreviewMessage } from './preview/channel.js'
export type { DraftComposition } from './preview/board.js'
export { renderResolved, isNode } from './execute/render.js'
export { defineRenderer } from './execute/renderer.js'
export { componentsUsed, missingComponents } from './execute/resolve.js'
export { loadModule, entryFunction, defaultLoader } from './execute/module.js'
export type {
  Rendered, RenderOptions, RenderCallOptions, PrebuiltComponents, ComponentFunction, RuntimeFunction, NodeFailure
} from './execute/render.js'
export type { ComponentRenderer, RuntimeProps, CompositionView, Viewed, Unmount } from './execute/renderer.js'
export type { Grants } from './execute/grants.js'
export type {
  ResolvedNode, ResolvedNodeBase, ResolvedPrebuiltNode, ResolvedDynamicNode, ResolvedValue,
  DocumentResolvers
} from './execute/resolve.js'
export type { ModuleLoader, ModuleNamespace, Loaded } from './execute/module.js'
