import type { JsonValue } from '../src/verify/canonical.js'
import { publicationPath } from '../src/verify/client.js'
import * as keys from './keyManifests.js'

/** Signed page drafts (PRV-1), and the publications their trees pin. */

const DRAFT_DOCUMENT = 'genoacms.pageDraft.v1'
const TREE_DOCUMENT = 'genoacms.pageTree.v1'
const SIGNED_AT = 1_797_206_400_000
const PUBLICATION_ID = 'publication-1'
const OLDER_PUBLICATION_ID = 'publication-older'

const root = keys.rootKeypair(1)
const current = keys.subordinateKeypair(2)
const currentId = keys.keyIdOf(current.publicKey)

const manifest = () => keys.signedManifest(root, {
  sequence: 3,
  current: currentId,
  keys: [keys.entryOf(current, { createdAt: 1 })]
} as JsonValue)

interface Pinned { uid: string, publicationId: string, name: string }

const publication = (uid: string, name: string, prop: string, title: string, publicationId = PUBLICATION_ID) => ({
  uid,
  publicationId,
  publisherId: 'user-1',
  publishedAt: 1_700_000_000_000,
  note: 'released',
  type: 'prebuilt',
  name,
  attributes: { [prop]: { uid: prop, name: prop, schema: { title } } },
  attributeOrder: [prop]
})

const HERO = publication('hero', 'Hero', 'title', 'Title')
const OLDER_HERO = publication('hero', 'Hero', 'title', 'Title', OLDER_PUBLICATION_ID)
const BYLINE = publication('byline', 'Byline', 'authors', 'Authors')

const pathOf = (of: Pinned): string => publicationPath(of.uid, of.publicationId)

const nodeOf = (of: Pinned, data: Record<string, unknown>) =>
  ({ component: of.name, type: 'prebuilt', uid: of.uid, publicationId: of.publicationId, data })

const heroTree = (title: string, of: Pinned = HERO) => nodeOf(of, { Title: title })

const bylineTree = (...ids: string[]) =>
  nodeOf(BYLINE, { Authors: ids.map(id => ({ collection: 'authors', id })) })

/** The resolved node `heroTree` answers (RSL-1). */
const heroRoot = (title: string, of: Pinned = HERO) => ({
  component: 'Hero',
  name: 'Hero',
  uid: of.uid,
  publicationId: of.publicationId,
  type: 'prebuilt',
  values: { title },
  slots: []
})

const signed = (type: string, payload: unknown, key = current) =>
  keys.signedBySubordinate(key, type, payload as JsonValue)

const draftPayload = (tree: unknown, over: Record<string, unknown> = {}) =>
  ({ draft: true, name: 'home', signedAt: SIGNED_AT, root: tree, ...over })

const signedDraft = (tree: unknown, over: Record<string, unknown> = {}) =>
  signed(DRAFT_DOCUMENT, draftPayload(tree, over))

/** The instance's keys and publications, with no published page. */
const bucket = (): Record<string, unknown> => ({
  [keys.MANIFEST_PATH]: manifest(),
  [keys.keyFilePathOf(currentId)]: keys.keyFileOf(current),
  ...Object.fromEntries([HERO, OLDER_HERO, BYLINE]
    .map(one => [pathOf(one), signed('genoacms.componentPublication.v1', one)]))
})

export {
  DRAFT_DOCUMENT,
  TREE_DOCUMENT,
  SIGNED_AT,
  root,
  current,
  currentId,
  HERO,
  OLDER_HERO,
  BYLINE,
  pathOf,
  heroTree,
  bylineTree,
  heroRoot,
  signed,
  draftPayload,
  signedDraft,
  bucket
}
