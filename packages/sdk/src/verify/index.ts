/**
 * Fetching and verifying, with nothing that assumes a browser.
 *
 * This is the portable half of the SDK: the part a second-language implementer mirrors, and the part
 * run against the conformance corpus. Nothing here touches the DOM or executes anything, so a
 * server-side consumer can import it and ship no executor at all.
 *
 * Executing and rendering live behind the package root, and are web-only by nature.
 */

export {
  Verifier, UnreachableError, REGISTRY_PATH, keyFilePath, compositionTreePath, publicationPath, httpSource
} from './client.js'
export type { VerifierOptions, Verdict, Source, PublishedComponent } from './client.js'

export { canonicalize, digest, CanonicalizationError } from './canonical.js'
export type { JsonValue } from './canonical.js'

export { ALGORITHMS, ROOT_ALGORITHM, isAlgorithmName, getAlgorithm } from './algorithms.js'
export type { VerificationAlgorithm } from './algorithms.js'

export { readEnvelope, peekUnverifiedHeader, rejectBeforeKey, verifyEnvelope, fromBase64 } from './envelope.js'
export type { SignedEnvelope, UnverifiedHeader, VerificationKey, VerificationResult } from './envelope.js'

export { KEY_REGISTRY_DOCUMENT, deriveKeyId, readRegistry, readKeyFile } from './registry.js'
export type { KeyRegistry, RegistryKey, KeyFile, ResolvedKey } from './registry.js'

export { COMPOSITION_TREE_DOCUMENT, readCompositionTree, readNode, walkTree, pinnedPublications } from './compositionTree.js'
export type { ReadableCompositionNode, ReadableAttributeValue, DocumentReference, PublicationPin, Read } from './compositionTree.js'

export { COMPOSITION_DRAFT_DOCUMENT, readCompositionDraft } from './compositionDraft.js'
export type { CompositionDraft } from './compositionDraft.js'

export { PREVIEW_GRANT_DOCUMENT, MAX_PREVIEW_GRANT_TTL_MS, readPreviewGrant } from './previewGrant.js'
export type { PreviewGrant, VerifiedPreviewGrant } from './previewGrant.js'

export { COMPOSITION_EVENT_DOCUMENT, readCompositionEvent, compositionTreeDigest } from './compositionEvent.js'
export type { CompositionEvent } from './compositionEvent.js'

export {
  PUBLICATION_DOCUMENT, WEB_ESMODULE, readPublication, matchesPin, runnableOn, attributeNames, attributeProps
} from './publication.js'
export type { ComponentPublication, PublishedExecutable, ComponentType, AttributeProp } from './publication.js'
