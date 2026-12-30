import type { JsonValue } from '../../sdk/src/verify/canonical'
import {
  MANIFEST_PATH, MANIFEST_TYPE, entryOf, keyFileOf, keyFilePathOf, keyIdOf, rootKeypair, signedByRoot, signedBySubordinate,
  signedManifest, subordinateKeypair, toBase64
} from '../../sdk/test/keyManifests'

const root = rootKeypair(1)
const otherRoot = rootKeypair(9)
const current = subordinateKeypair(2)
const successor = subordinateKeypair(3)

const ROOT_KEY = toBase64(root.publicKey)
const OTHER_ROOT_KEY = toBase64(otherRoot.publicKey)
const KEY_ID = keyIdOf(current.publicKey)
const KEY_FILE_PATH = keyFilePathOf(KEY_ID)

type Documents = Record<string, string>

const manifestOf = (payload: JsonValue): string => JSON.stringify(signedManifest(root, payload))

const manifestText = (sequence = 4): string =>
  manifestOf({ sequence, current: KEY_ID, keys: [entryOf(current)] })

const revokingManifestText = (): string => manifestOf({
  sequence: 5,
  current: keyIdOf(successor.publicKey),
  keys: [entryOf(current, { revokedAt: 1_700_000_000_001 }), entryOf(successor)]
})

const signed = (type: string, payload: JsonValue): string =>
  JSON.stringify(signedBySubordinate(current, type, payload))

const manifestSignedBySubordinate = (): string => JSON.stringify(
  signedBySubordinate(current, MANIFEST_TYPE, { sequence: 4, current: KEY_ID, keys: [entryOf(current)] }))

const signedByRootAsCurrent = (type: string, payload: JsonValue): string =>
  JSON.stringify({ ...signedByRoot(root, type, payload), keyId: KEY_ID })

const ENTRY = entryOf(current)

const keyDocuments = (): Documents => ({
  [MANIFEST_PATH]: manifestText(),
  [KEY_FILE_PATH]: JSON.stringify(keyFileOf(current)),
  [keyFilePathOf(keyIdOf(successor.publicKey))]: JSON.stringify(keyFileOf(successor))
})


export {
  ENTRY, KEY_FILE_PATH, KEY_ID, MANIFEST_PATH, OTHER_ROOT_KEY, ROOT_KEY, keyDocuments, manifestOf, manifestSignedBySubordinate,
  manifestText, revokingManifestText, signed, signedByRootAsCurrent, toBase64
}
export type { Documents }
