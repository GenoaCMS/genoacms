import { join } from 'path'
import { isNotFound } from '@genoacms/contracts/storage'
import type { ReadableCompositionNode } from './types'
import type { DocumentType, SignedEnvelope } from '#lib/script/signing/envelope.js'
import type { JsonValue } from '#lib/script/signing/canonical.js'
import { sign } from '#lib/script/signing/envelope.js'
import { getCurrentSigningKey } from '#lib/script/signing/keyResolution.server.js'
import { readSignedDocument } from '#lib/script/signing/signedDocument.server.js'
import {
  getInternalObjectJSON,
  uploadInternalObjectJSON
} from '#lib/script/storage/storage.server.js'

/**
 * The published composition tree: signed on the way out, verified on the way back.
 *
 * ## Why the tree is signed and not merely stored
 *
 * The tree is the document a visitor is served. It names, for every node, which component to run and
 * which revision of it — so anyone able to write to the bucket could repoint a composition at a different
 * component, or at a different revision of the same one, **without touching a single signature**.
 * The executables would still verify perfectly; they would simply be the wrong ones.
 *
 * Signing the executables alone secures *what a component is* and leaves *which components a composition
 * has* unprotected. The consumer's chain has to reach the composition, or the last link is missing.
 *
 * ## Written whole, and mutable by design
 *
 * Unlike an executable, this path is rewritten: republishing a composition is how an author changes what is
 * served, and the tree is keyed by composition name rather than by revision. A consumer therefore
 * revalidates it, and the revision pins inside it are what make the artifacts underneath cacheable
 * forever.
 */

const compositionReadableTreePath = join('.genoacms', 'compositions', 'readables')

const COMPOSITION_TREE_DOCUMENT: DocumentType = 'genoacms.compositionTree.v1'

/** An envelope known to carry a composition tree. See `executable.ts` for why `Omit` and not a generic. */
type SignedCompositionTree = Omit<SignedEnvelope, 'payload'> & { payload: ReadableCompositionNode }

// COMPONENTS.COMPOSITION-11
const readableCompositionTreePath = (name: string): string => `${compositionReadableTreePath}/${name}`

/**
 * Signs a built tree and publishes it.
 *
 * The signature is taken over the tree as built, so what is verified downstream is exactly what was
 * written — including the revision each node was pinned to.
 */
const uploadReadableCompositionTree = async (
  name: string,
  tree: ReadableCompositionNode
): Promise<void> => {
  const envelope = sign(COMPOSITION_TREE_DOCUMENT, tree as unknown as JsonValue, await getCurrentSigningKey())
  await uploadInternalObjectJSON(readableCompositionTreePath(name), { ...envelope, payload: tree })
}

/**
 * Reads a published tree back, verified.
 *
 * **Fails closed.** A tree that does not verify is not returned in a degraded form, because there is
 * no safe degraded form: rendering it would be rendering whatever an attacker wrote, and the
 * plausible tampering — swapping one component reference for another — leaves a document that looks
 * entirely ordinary.
 *
 * A composition that was never published has no tree. That is an ordinary state and is reported as `null`
 * rather than as a verification failure, which is a different thing and deserves a different answer.
 */
const getReadableCompositionTree = async (name: string): Promise<ReadableCompositionNode | null> => {
  let candidate: unknown
  try {
    candidate = await getInternalObjectJSON(readableCompositionTreePath(name))
  } catch (error) {
    if (isNotFound(error)) return null
    throw error
  }

  const verified = await readSignedDocument(candidate, COMPOSITION_TREE_DOCUMENT)
  if (!verified.ok) {
    throw new Error(
      `compositions/tree-unverifiable: the published tree for '${name}' did not verify (${verified.reason}). ` +
      'It is left in place for inspection and is not served.'
    )
  }
  return verified.payload as unknown as ReadableCompositionNode
}

export {
  COMPOSITION_TREE_DOCUMENT,
  compositionReadableTreePath,
  readableCompositionTreePath,
  uploadReadableCompositionTree,
  getReadableCompositionTree
}

export type {
  SignedCompositionTree
}
