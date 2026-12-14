import { Verifier, type Source, type VerifierOptions } from './verify/client.js'
import { grantedFetch, type Grants } from './execute/grants.js'
import {
  renderPageNode, viewPage,
  type PrebuiltComponents, type RenderCallOptions, type RenderSettings, type Rendered
} from './execute/render.js'
import { readPage, type Page } from './page.js'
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
}

/** A hoisted SDK that also reads them: its verifier's key manifest has been read and verified. */
interface ReadingGenoa extends Genoa {
  verifier: Verifier
  page: (name: string) => Promise<Page>
}

// INI-2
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

const renderingGenoa = (options: RenderingOptions): Genoa => ({
  render: async (page, call) => page.ok
    ? await renderPageNode(page.root, settingsFor(options, call))
    : { ok: false, reason: page.reason },
  view: (page, call) => viewPage(page, settingsFor(options, call))
})

// FD6
const requireTrustedRegistry = async (verifier: Verifier): Promise<void> => {
  const registry = await verifier.registry()
  if (!registry.valid) throw new Error(registry.reason)
}

const readingGenoa = async (
  { storage, documents = {}, rootPublicKey, platforms, minimumRegistrySequence, ...rendering }: ReadingOptions
): Promise<ReadingGenoa> => {
  const verifier = new Verifier({ rootPublicKey, platforms, minimumRegistrySequence, source: storage })
  await requireTrustedRegistry(verifier)
  return {
    ...renderingGenoa(rendering),
    verifier,
    page: async name => await readPage(verifier, name, documents)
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
  // INI-1
  if (isHalfConfigured(options as Partial<ReadingOptions>)) {
    throw new TypeError('rootPublicKey and storage are given together or not at all')
  }
  return 'storage' in options && options.storage !== undefined
    ? await readingGenoa(options)
    : renderingGenoa(options)
}

export { hoistGenoa }
export type { Genoa, ReadingGenoa, ReadingOptions, RenderingOptions }
