import { Verifier, type Source, type VerifierOptions } from './verify/client.js'
import { resolvePageWith, type DocumentResolvers, type Resolved } from './execute/resolve.js'
import { renderPageWith, type RenderOptions, type Rendered } from './execute/render.js'
import type { ReadablePageNode } from './verify/pageTree.js'

/** What a consumer tells the SDK once, when it starts. */
interface HoistOptions extends Omit<VerifierOptions, 'source'> {
  /** How the instance's documents are read. */
  storage: Source
  /** How the consumer's own documents are read, keyed by collection name. */
  documents?: DocumentResolvers
}

/** A hoisted SDK: its verifier's key manifest has been read and verified. */
interface Genoa {
  verifier: Verifier
  pageTree: (name: string) => ReturnType<Verifier['pageTree']>
  resolve: (tree: ReadablePageNode) => Promise<Resolved>
  render: (tree: ReadablePageNode, options?: RenderOptions) => Promise<Rendered>
}

// FD6
const requireTrustedRegistry = async (verifier: Verifier): Promise<void> => {
  const registry = await verifier.registry()
  if (!registry.valid) throw new Error(registry.reason)
}

const genoaOf = (verifier: Verifier, documents: DocumentResolvers): Genoa => ({
  verifier,
  pageTree: async name => await verifier.pageTree(name),
  resolve: async tree => await resolvePageWith(verifier, tree, documents),
  render: async (tree, options) => await renderPageWith(verifier, tree, documents, options)
})

/**
 * Initializes the SDK: reads and verifies the key manifest, and answers only once it can be trusted.
 *
 * Rejects with the error reading the manifest raised, or with an `Error` naming why it was refused.
 */
const hoistGenoa = async ({ storage, documents = {}, ...options }: HoistOptions): Promise<Genoa> => {
  const verifier = new Verifier({ ...options, source: storage }) // INI-1
  await requireTrustedRegistry(verifier)
  return genoaOf(verifier, documents)
}

export { hoistGenoa }
export type { Genoa, HoistOptions }
