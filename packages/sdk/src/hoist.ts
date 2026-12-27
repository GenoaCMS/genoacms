import { Verifier, type Source, type VerifierOptions } from './verify/client.js'
import { WEB_ESMODULE } from './verify/publication.js'
import { grantedFetch, type Grants } from './execute/grants.js'
import {
  renderCompositionNode, viewComposition,
  type PrebuiltComponents, type RenderCallOptions, type RenderSettings, type Rendered, type RuntimeFunction
} from './execute/render.js'
import { readComposition, type Composition } from './composition.js'
import { createDraftBoard, type DraftBoard, type ShowDraft } from './preview/board.js'
import { openChannel, requireOrigin, type OpenChannel, type PreviewOptions } from './preview/channel.js'
import { createSelectionBoard, type SelectionBoard } from './preview/selection.js'
import type { Accepting } from './preview/accept.js'
import { isRenderer, registeredRuntimes, type ComponentRenderer, type Viewed } from './execute/renderer.js'
import type { DocumentResolvers } from './execute/resolve.js'
import type { ModuleLoader } from './execute/module.js'

/** What a site that only renders tells the SDK. */
interface RenderingOptions {
  /** The site's own components: a record of functions by publication name, or a renderer. */
  components?: PrebuiltComponents | ComponentRenderer
  /**
   * How a build for another platform than `web-esmodule` is shown, by platform, beside a record of components.
   * A renderer brings its own.
   */
  runtimes?: Record<string, RuntimeFunction>
  /** What components written in the CMS are given. */
  grants?: Grants
  /** How source text becomes a module. */
  loader?: ModuleLoader
}

/** What a site that reads compositions tells the SDK. */
interface ReadingOptions extends RenderingOptions, Omit<VerifierOptions, 'source'> {
  /** How the instance's documents are read. */
  storage: Source
  /** How the consumer's own documents are read, keyed by collection name. */
  documents?: DocumentResolvers
  /**
   * The platforms whose builds are read, `web-esmodule` and then those of the runtimes when absent. A server
   * that only reads, for a browser that renders, names them.
   */
  platforms?: readonly string[]
}

/** A hoisted SDK that renders compositions. */
interface Genoa {
  render: (composition: Composition, options?: RenderCallOptions) => Promise<Rendered>
  view: <C>(composition: Composition, options?: RenderCallOptions) => Viewed<C>
  /**
   * Says that the composition `name` is shown, so that a preview may hand `show` a draft of it. Answers a
   * function that says it no longer is.
   */
  ondraft: (name: string, show: ShowDraft) => () => void
  /**
   * Tells the composition editor that the node `nodeUid` of `composition` was chosen, for a renderer that has no DOM
   * element to click. Does nothing while no preview channel is open.
   */
  selectNode: (composition: string, nodeUid: string) => void
  /** The node of `composition` selected in the composition editor, or `undefined` when none is, or outside a preview. */
  selectedNode: (composition: string) => string | undefined
  /** Calls `listener` when the node of `composition` selected in the composition editor changes, with `undefined` when none is selected any more, and at once when one already is. Answers a function that stops it. */
  onselection: (composition: string, listener: (nodeUid?: string) => void) => () => void
}

/** A hoisted SDK that also reads them: its verifier's key manifest has been read and verified. */
interface ReadingGenoa extends Genoa {
  verifier: Verifier
  composition: (name: string) => Promise<Composition>
  /** Accepts the drafts the composition editor posts to this window. Answers a function that stops. */
  preview: (options: PreviewOptions) => () => void
}

// SDK.INIT-2
const passthroughFor = (
  hoisted: Record<string, unknown> = {}, call?: Record<string, unknown>
): Record<string, unknown> => call === undefined ? hoisted : { ...hoisted, ...call }

const settingsFor = (
  { components = {}, runtimes, grants = {}, loader }: RenderingOptions, call: RenderCallOptions = {}
): RenderSettings => ({
  components,
  runtimes,
  passthrough: passthroughFor(grants.passthrough, call.passthrough),
  document: grants.document,
  fetch: grantedFetch(grants.fetch),
  loader,
  onfailure: call.onfailure
})

const renderingGenoa = (
  options: RenderingOptions, board: DraftBoard = createDraftBoard(), selectNode: Genoa['selectNode'] = () => {},
  selection: SelectionBoard = createSelectionBoard()
): Genoa => ({
  ondraft: board.follow,
  selectNode,
  selectedNode: selection.selected,
  onselection: selection.follow,
  render: async (composition, call) => composition.ok
    ? await renderCompositionNode(composition.root, settingsFor(options, call))
    : { ok: false, reason: composition.reason },
  view: (composition, call) => viewComposition(composition, settingsFor(options, call))
})

// SDK.D-6
const requireTrustedRegistry = async (verifier: Verifier): Promise<void> => {
  const registry = await verifier.registry()
  if (!registry.valid) throw new Error(registry.reason)
}

// SDK.PREVIEW-2, SDK.PREVIEW-5
const previewing = (accepting: Omit<Accepting, 'isOpen'> & { selection: SelectionBoard }) => {
  let channel: OpenChannel | undefined
  const preview: ReadingGenoa['preview'] = options => {
    requireOrigin(options)
    channel?.close()
    channel = openChannel(accepting, options)
    return channel.close
  }
  const selectNode: Genoa['selectNode'] = (composition, nodeUid) => { channel?.select(composition, nodeUid) }
  return { preview, selectNode }
}

// SDK.INIT-1, SDK.RESOLVE-5
const platformsOf = ({ platforms, components, runtimes }: ReadingOptions): readonly string[] => {
  if (platforms !== undefined) return platforms
  const others = registeredRuntimes(components, runtimes).filter(platform => platform !== WEB_ESMODULE)
  return [WEB_ESMODULE, ...others]
}

const readingGenoa = async (options: ReadingOptions): Promise<ReadingGenoa> => {
  const { storage, documents = {}, rootPublicKey, minimumRegistrySequence, ...rendering } = options
  const platforms = platformsOf(options)
  const verifier = new Verifier({ rootPublicKey, platforms, minimumRegistrySequence, source: storage })
  await requireTrustedRegistry(verifier)
  const board = createDraftBoard()
  const selection = createSelectionBoard()
  let selecting: Genoa['selectNode'] = () => {}
  const genoa = renderingGenoa(rendering, board, (composition, nodeUid) => { selecting(composition, nodeUid) }, selection)
  const { preview, selectNode } = previewing({ verifier, documents, platforms, board, selection, view: composition => genoa.view(composition) })
  selecting = selectNode
  return {
    ...genoa,
    verifier,
    composition: async name => await readComposition(verifier, name, documents, platforms),
    preview
  }
}

const isHalfConfigured = ({ rootPublicKey, storage }: Partial<ReadingOptions>): boolean =>
  (rootPublicKey === undefined) !== (storage === undefined)

const bringsRuntimesTwice = ({ components, runtimes }: RenderingOptions): boolean =>
  runtimes !== undefined && isRenderer(components)

/**
 * The one place a site configures the SDK.
 *
 * Given `rootPublicKey` and `storage` it reads and verifies the key manifest, and answers only once
 * it can be trusted: it rejects with the error reading the manifest raised, or with an `Error` naming
 * why it was refused. Given neither, nothing is read and the answer only renders.
 */
function hoistGenoa (options: ReadingOptions): Promise<ReadingGenoa>
function hoistGenoa (options: RenderingOptions): Promise<Genoa>
async function hoistGenoa (options: ReadingOptions | RenderingOptions): Promise<Genoa> {
  // SDK.INIT-1
  if (isHalfConfigured(options as Partial<ReadingOptions>)) {
    throw new TypeError('rootPublicKey and storage are given together or not at all')
  }
  // SDK.RENDER-4
  if (bringsRuntimesTwice(options)) throw new TypeError('a renderer brings its own runtimes')
  return 'storage' in options && options.storage !== undefined
    ? await readingGenoa(options)
    : renderingGenoa(options)
}

export { hoistGenoa }
export type { Genoa, ReadingGenoa, ReadingOptions, RenderingOptions }
