import { Verifier, type Source, type VerifierOptions } from './verify/client.js'
import { grantedFetch, type Grants } from './execute/grants.js'
import {
  renderPageNode, viewPage,
  type PrebuiltComponents, type RenderCallOptions, type RenderSettings, type Rendered
} from './execute/render.js'
import { readPage, type Page } from './page.js'
import { createDraftBoard, type DraftBoard, type ShowDraft } from './preview/board.js'
import { openChannel, requireOrigin, type OpenChannel, type PreviewOptions } from './preview/channel.js'
import { createSelectionBoard, type SelectionBoard } from './preview/selection.js'
import type { Accepting } from './preview/accept.js'
import type { ComponentRenderer, Viewed } from './execute/renderer.js'
import type { DocumentResolvers } from './execute/resolve.js'
import type { ModuleLoader } from './execute/module.js'

/** What a site that only renders tells the SDK. */
interface RenderingOptions {
  /** The site's own components: a record of functions by publication name, or a renderer. */
  components?: PrebuiltComponents | ComponentRenderer
  /** What components written in the CMS are given. */
  grants?: Grants
  /** How source text becomes a module. */
  loader?: ModuleLoader
}

/** What a site that reads pages tells the SDK. */
interface ReadingOptions extends RenderingOptions, Omit<VerifierOptions, 'source'> {
  /** How the instance's documents are read. */
  storage: Source
  /** How the consumer's own documents are read, keyed by collection name. */
  documents?: DocumentResolvers
}

/** A hoisted SDK that renders pages. */
interface Genoa {
  render: (page: Page, options?: RenderCallOptions) => Promise<Rendered>
  view: <C>(page: Page, options?: RenderCallOptions) => Viewed<C>
  /**
   * Says that the page `name` is shown, so that a preview may hand `show` a draft of it. Answers a
   * function that says it no longer is.
   */
  ondraft: (name: string, show: ShowDraft) => () => void
  /**
   * Tells the page editor that the node `nodeUid` of `page` was chosen, for a renderer that has no DOM
   * element to click. Does nothing while no preview channel is open.
   */
  selectNode: (page: string, nodeUid: string) => void
  /** The node of `page` selected in the page editor, or `undefined` when none is, or outside a preview. */
  selectedNode: (page: string) => string | undefined
  /** Calls `listener` when the node of `page` selected in the page editor changes, with `undefined` when none is selected any more, and at once when one already is. Answers a function that stops it. */
  onselection: (page: string, listener: (nodeUid?: string) => void) => () => void
}

/** A hoisted SDK that also reads them: its verifier's key manifest has been read and verified. */
interface ReadingGenoa extends Genoa {
  verifier: Verifier
  page: (name: string) => Promise<Page>
  /** Accepts the drafts the page editor posts to this window. Answers a function that stops. */
  preview: (options: PreviewOptions) => () => void
}

// SDK.INIT-2
const passthroughFor = (
  hoisted: Record<string, unknown> = {}, call?: Record<string, unknown>
): Record<string, unknown> => call === undefined ? hoisted : { ...hoisted, ...call }

const settingsFor = (
  { components = {}, grants = {}, loader }: RenderingOptions, call: RenderCallOptions = {}
): RenderSettings => ({
  components,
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
  render: async (page, call) => page.ok
    ? await renderPageNode(page.root, settingsFor(options, call))
    : { ok: false, reason: page.reason },
  view: (page, call) => viewPage(page, settingsFor(options, call))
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
  const selectNode: Genoa['selectNode'] = (page, nodeUid) => { channel?.select(page, nodeUid) }
  return { preview, selectNode }
}

const readingGenoa = async (
  { storage, documents = {}, rootPublicKey, platforms, minimumRegistrySequence, ...rendering }: ReadingOptions
): Promise<ReadingGenoa> => {
  const verifier = new Verifier({ rootPublicKey, platforms, minimumRegistrySequence, source: storage })
  await requireTrustedRegistry(verifier)
  const board = createDraftBoard()
  const selection = createSelectionBoard()
  let selecting: Genoa['selectNode'] = () => {}
  const genoa = renderingGenoa(rendering, board, (page, nodeUid) => { selecting(page, nodeUid) }, selection)
  const { preview, selectNode } = previewing({ verifier, documents, board, selection, view: page => genoa.view(page) })
  selecting = selectNode
  return {
    ...genoa,
    verifier,
    page: async name => await readPage(verifier, name, documents),
    preview
  }
}

const isHalfConfigured = ({ rootPublicKey, storage }: Partial<ReadingOptions>): boolean =>
  (rootPublicKey === undefined) !== (storage === undefined)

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
  return 'storage' in options && options.storage !== undefined
    ? await readingGenoa(options)
    : renderingGenoa(options)
}

export { hoistGenoa }
export type { Genoa, ReadingGenoa, ReadingOptions, RenderingOptions }
