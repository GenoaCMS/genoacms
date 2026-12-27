import type { JsonValue } from '../../sdk/src/verify/canonical'
import {
  MANIFEST_PATH, entryOf, keyFileOf, keyFilePathOf, keyIdOf, rootKeypair, signedBySubordinate, signedManifest,
  subordinateKeypair, toBase64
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

const keyDocuments = (): Documents => ({
  [MANIFEST_PATH]: manifestText(),
  [KEY_FILE_PATH]: JSON.stringify(keyFileOf(current)),
  [keyFilePathOf(keyIdOf(successor.publicKey))]: JSON.stringify(keyFileOf(successor))
})

export { MANIFEST_PATH, KEY_ID, KEY_FILE_PATH, ROOT_KEY, OTHER_ROOT_KEY, keyDocuments, manifestText, revokingManifestText, signed, toBase64 }
export type { Documents }
