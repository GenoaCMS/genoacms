import { createHash } from 'node:crypto'
import { stringify as stringifyFlatted, parse as parseFlatted } from 'flatted'
import { sign } from '#lib/script/signing/envelope.js'
import { memory } from './memoryStorage'
import { signingKey } from './signingKeys'
import type { Parsed } from './requests'

type Json = Record<string, Parsed>

const headerPath = (uid: string): string => `.genoacms/components/headers/${uid}.json`
const headerHistoryPath = (uid: string): string => `.genoacms/components/headers/${uid}.history`
const definitionPath = (uid: string): string => `.genoacms/components/dynamic/${uid}/data.json`
const definitionHistoryPath = (uid: string): string => `.genoacms/components/dynamic/${uid}/history.json`
const pointerPath = (uid: string): string => `.genoacms/components/publications/${uid}.json`
const entryPath = (name: string): string => `.genoacms/compositions/entries/${name}`
const treePath = (name: string): string => `.genoacms/compositions/readables/${name}`

/** Stores a header (COMPONENTS.CATALOG-1), and a source definition for a dynamic one (COMPONENTS.CODE-1). */
function storeComponent (stored: Json, body = ''): void {
  memory.set(headerPath(stored.uid), JSON.stringify(stored))
  if (stored.type === 'dynamic') {
    const targets = { 'web-esmodule': { body, publishedBody: '', publishedSignature: '' } }
    memory.set(definitionPath(stored.uid), stringifyFlatted({ uid: stored.uid, language: 'typescript', targets }))
  }
}

/** The publication id the fixtures give a component: a UUID, as COMPONENTS.PUBLICATION-4 and COMPONENTS.PUBLICATION-5 require. */
function publicationIdOf (uid: string): string {
  const hex = createHash('sha256').update(`publication-of-${uid}`).digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

/** Stores a publication pointer (COMPONENTS.PUBLICATION-5), which is what makes a component composable (COMPONENTS.PUBLICATION-7). */
function storePublication (uid: string, publicationId = publicationIdOf(uid)): void {
  memory.set(pointerPath(uid), stringifyFlatted({ uid, publicationId, publisherId: 'subject-1', publishedAt: 1_000, note: '', headerDigest: 'digest' }))
}

function storePublishedComponent (stored: Json): void {
  storeComponent(stored)
  storePublication(stored.uid)
}

function storeComposition (entry: Json): void {
  memory.set(entryPath(entry.name), stringifyFlatted(entry))
}

/** Stores a published composition tree (COMPONENTS.TREE-1), signed by the test key, whose root pins the component. */
function storeTreePinning (name: string, uid: string): void {
  const tree = { component: 'Pinned', type: 'prebuilt', uid, publicationId: publicationIdOf(uid), data: {} }
  memory.set(treePath(name), JSON.stringify({ ...sign('genoacms.compositionTree.v1', tree, signingKey), payload: tree }))
}

function readFlatted (name: string): Parsed {
  const text = memory.text(name)
  return text === undefined ? undefined : parseFlatted(text)
}

const storedComposition = (name: string): Parsed => readFlatted(entryPath(name))
const storedHeader = (uid: string): Parsed => memory.json(headerPath(uid))
const storedDefinition = (uid: string): Parsed => readFlatted(definitionPath(uid))

export {
  publicationIdOf,
  storeComponent,
  storePublication,
  storePublishedComponent,
  storeComposition,
  storeTreePinning,
  storedComposition,
  storedHeader,
  storedDefinition,
  readFlatted,
  headerPath,
  headerHistoryPath,
  definitionPath,
  definitionHistoryPath,
  pointerPath,
  entryPath,
  treePath
}
