import type { JsonValue } from '../../sdk/src/verify/canonical'
import { castOf, gameScene, type Skins } from './game'
import { COLORS, documentsOf, nodeOf, pathOf, payloadOf, type Component, type Json, type Scene } from './scene'
import {
  ENTRY, KEY_FILE_PATH, KEY_ID, MANIFEST_PATH, OTHER_ROOT_KEY, manifestOf, manifestSignedBySubordinate, revokingManifestText,
  signed, signedByRootAsCurrent, type Documents
} from './signed'

const TREE_PATH = '.genoacms/compositions/readables/pacman'

interface Refusal { name: string, documents: Documents, rootKey?: string, path: string, reason: string }

interface Tampering { name: string, of: (skins: Skins) => Refusal }

const changed = (documents: Documents, path: string, from: string, to: string): Documents => {
  if (!documents[path].includes(from)) throw new Error(`demo-c/no-such-text: ${from}`)
  return { ...documents, [path]: documents[path].replace(from, to) }
}

const tampering = (name: string, path: string, reason: string, of: (documents: Documents, skins: Skins) => Documents, rootKey?: string): Tampering =>
  ({ name, of: skins => ({ name, path, reason, rootKey, documents: of(documentsOf(gameScene(skins)), skins) }) })

const publicKeyChanged = (documents: Documents): Documents => {
  const file = JSON.parse(documents[KEY_FILE_PATH]) as { publicKey: string }
  const other = file.publicKey[100] === 'A' ? 'B' : 'A'
  const publicKey = `${file.publicKey.slice(0, 100)}${other}${file.publicKey.slice(101)}`
  return changed(documents, KEY_FILE_PATH, file.publicKey, publicKey)
}

// WASM.CONSUMER-1
const UNVERIFIABLE: Tampering[] = [
  tampering('a byte of the manifest', MANIFEST_PATH, 'envelope-signature-invalid',
    documents => changed(documents, MANIFEST_PATH, '1700000000000', '1700000000001')),
  tampering('a byte of the tree', TREE_PATH, 'envelope-signature-invalid',
    documents => changed(documents, TREE_PATH, COLORS.bare, '#8a4fd2')),
  tampering('a byte of a publication', pathOf('pacmanHat'), 'envelope-signature-invalid',
    documents => changed(documents, pathOf('pacmanHat'), 'the game', 'the gamf')),
  tampering('a byte of a key file', KEY_FILE_PATH, `key-file-mismatch: ${KEY_ID} publicKey does not match the key manifest`,
    publicKeyChanged),
  tampering('a revoked key', TREE_PATH, `key-unresolvable: ${KEY_ID} is unknown or revoked`,
    documents => ({ ...documents, [MANIFEST_PATH]: revokingManifestText() })),
  tampering('another root', MANIFEST_PATH, 'envelope-signature-invalid', documents => documents, OTHER_ROOT_KEY)
]

const inKeyFile = (name: string, member: string, change: Json): Tampering =>
  tampering(name, KEY_FILE_PATH, `key-file-mismatch: ${KEY_ID} ${member} does not match the key manifest`,
    documents => ({ ...documents, [KEY_FILE_PATH]: JSON.stringify({ ...JSON.parse(documents[KEY_FILE_PATH]) as Json, ...change }) }))

const signatureChanged = (change: (signature: string) => string) => (documents: Documents): Documents => {
  const envelope = JSON.parse(documents[MANIFEST_PATH]) as { signature: string }
  return changed(documents, MANIFEST_PATH, envelope.signature, change(envelope.signature))
}

const withPaddingBits = (signature: string): string => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  const last = signature.replace(/=+$/, '').length - 1
  if (last === signature.length - 1) throw new Error('demo-c/no-padding')
  return `${signature.slice(0, last)}${alphabet[alphabet.indexOf(signature[last]) + 1]}${signature.slice(last + 1)}`
}

// SIGNING.ENVELOPE-1, SIGNING.ENVELOPE-6, SIGNING.REGISTRY-2
const MISMADE: Tampering[] = [
  tampering('a manifest signed by a key of the CMS', MANIFEST_PATH, 'envelope-algorithm-mismatch',
    documents => ({ ...documents, [MANIFEST_PATH]: manifestSignedBySubordinate() })),
  tampering('a tree signed by the root', TREE_PATH, 'envelope-algorithm-mismatch',
    (documents, skins) => ({ ...documents, [TREE_PATH]: signedByRootAsCurrent('genoacms.compositionTree.v1', gameScene(skins).tree) })),
  tampering('a manifest that is no envelope', MANIFEST_PATH, 'envelope-unknown-algorithm',
    documents => ({ ...documents, [MANIFEST_PATH]: '{}' })),
  tampering('a tree that is no envelope', TREE_PATH, 'not-an-envelope', documents => ({ ...documents, [TREE_PATH]: '{}' })),
  tampering('a signature with bits left over', MANIFEST_PATH, 'envelope-signature-not-base64', signatureChanged(withPaddingBits)),
  tampering('a signature without its padding', MANIFEST_PATH, 'envelope-signature-not-base64',
    signatureChanged(signature => signature.replace(/=+$/, ''))),
  inKeyFile('a key file of another key', 'keyId', { keyId: '0000000000000000' }),
  inKeyFile('a key file of another algorithm', 'alg', { alg: 'SLH-DSA-SHA2-128s' }),
  tampering('a key file with another member', KEY_FILE_PATH, 'key-file-mismatch',
    documents => ({ ...documents, [KEY_FILE_PATH]: JSON.stringify({ ...JSON.parse(documents[KEY_FILE_PATH]) as Json, extra: 1 }) }))
]

const MANIFEST = { sequence: 4, current: KEY_ID, keys: [ENTRY] }

const brokenManifest = (reason: string, change: Json): Tampering =>
  tampering(reason, MANIFEST_PATH, reason, documents => ({ ...documents, [MANIFEST_PATH]: manifestOf({ ...MANIFEST, ...change }) }))

const brokenEntry = (reason: string, change: Json): Tampering => brokenManifest(reason, { keys: [{ ...ENTRY, ...change }] })

// SIGNING.REGISTRY-1
const MANIFEST_RULES: Tampering[] = [
  brokenManifest('registry-unexpected-member', { extra: 1 }),
  brokenManifest('registry-sequence-not-a-positive-integer', { sequence: 0 }),
  brokenManifest('registry-missing-current', { current: '' }),
  brokenManifest('registry-keys-not-an-array', { keys: {} }),
  brokenManifest('registry-keys-empty', { keys: [] }),
  brokenManifest('registry-duplicate-key-id', { keys: [ENTRY, ENTRY] }),
  brokenManifest('registry-current-not-listed', { current: '0000000000000000' }),
  brokenEntry('registry-current-revoked', { revokedAt: 1 }),
  brokenEntry('registry-current-superseded', { supersededAt: 1 }),
  brokenEntry('registry-entry-missing-key-id', { keyId: '' }),
  brokenEntry('registry-entry-unexpected-member', { extra: 1 }),
  brokenEntry('registry-entry-wrong-algorithm', { alg: 'SLH-DSA-SHA2-128s' }),
  brokenEntry('registry-entry-digest-malformed', { digest: ENTRY.digest.toUpperCase() }),
  brokenEntry('registry-entry-digest-mismatch', { keyId: '0000000000000000' }),
  brokenEntry('registry-entry-moment-invalid', { createdAt: null })
]

const olderAtNewerPath = (documents: Documents, skins: Skins): Documents => {
  const older = { ...payloadOf(castOf(skins).hat), publicationId: 'pacmanHat-0' }
  return { ...documents, [pathOf('pacmanHat')]: signed('genoacms.componentPublication.v1', older) }
}

// WASM.CONSUMER-1
const MISPLACED: Tampering[] = [
  tampering('an older publication at a newer path', pathOf('pacmanHat'),
    'publication-wrong-publication: expected pacmanHat-1, found pacmanHat-0', olderAtNewerPath),
  tampering('another component’s publication', pathOf('pacmanHat'),
    'publication-wrong-component: expected pacmanHat-uid, found pacmanCrown-uid',
    documents => ({ ...documents, [pathOf('pacmanHat')]: documents[pathOf('pacmanCrown')] })),
  tampering('a tree signed as another type', TREE_PATH,
    'envelope-wrong-type: expected genoacms.compositionTree.v1, found genoacms.compositionDraft.v1',
    (documents, skins) => ({ ...documents, [TREE_PATH]: signed('genoacms.compositionDraft.v1', gameScene(skins).tree) }))
]

const dataOf = (node: Json): Json => node.data as Json
const ghostsOf = (scene: Scene): Json[] => dataOf(scene.tree).ghosts as Json[]
const bareGhostOf = (scene: Scene): Json => ghostsOf(scene)[2]
const hatNodeOf = (scene: Scene): Json => (dataOf(ghostsOf(scene)[0]).wears as Json[])[0]

const without = (record: Json, member: string): void => { delete record[member] }

const publicationNamed = (scene: Scene, name: string): { payload: JsonValue } => {
  const publication = scene.publications.find(({ path }) => path === pathOf(name))
  if (publication === undefined) throw new Error(`demo-c/no-publication: ${name}`)
  return publication
}

const payloadNamed = (scene: Scene, name: string): Json => publicationNamed(scene, name).payload as Json
const executablesOf = (scene: Scene): Json[] => payloadNamed(scene, 'pacmanHat').executables as Json[]
const attributeOf = (scene: Scene, name: string, title: string): Json =>
  (payloadNamed(scene, name).attributes as Record<string, Json>)[`${name}-${title}`]
const schemaOf = (scene: Scene, name: string, title: string): Json => attributeOf(scene, name, title).schema as Json

const broken = (name: string, path: string, reason: string, breaking: (scene: Scene) => void): Tampering => ({
  name,
  of: skins => {
    const scene = gameScene(skins)
    breaking(scene)
    return { name, path, reason, documents: documentsOf(scene) }
  }
})

const brokenTree = (reason: string, breaking: (scene: Scene) => void): Tampering =>
  broken(reason, TREE_PATH, reason, breaking)

const brokenPublication = (component: string, reason: string, breaking: (scene: Scene) => void): Tampering =>
  broken(reason, pathOf(component), reason, breaking)

const missingMember = (member: string, kebab: string): Tampering =>
  brokenPublication('pacmanHat', `publication-missing-${kebab}`, scene => without(payloadNamed(scene, 'pacmanHat'), member))

// SDK.READ-2
const TREE_RULES: Tampering[] = [
  brokenTree('node-not-an-object', scene => { ghostsOf(scene).push(5 as unknown as Json) }),
  brokenTree('node-missing-component', scene => { bareGhostOf(scene).component = '' }),
  brokenTree('node-unknown-type', scene => { bareGhostOf(scene).type = 'other' }),
  brokenTree('node-publication-id-not-a-string', scene => { bareGhostOf(scene).publicationId = 5 }),
  brokenTree('node-uid-not-a-string', scene => { bareGhostOf(scene).uid = 5 }),
  brokenTree('node-half-pinned', scene => without(bareGhostOf(scene), 'publicationId')),
  brokenTree('node-uid-unexpected', scene => { bareGhostOf(scene).nodeUid = 'n1' }),
  brokenTree('node-missing-data', scene => without(bareGhostOf(scene), 'data')),
  brokenTree('node-attribute-not-a-value', scene => { dataOf(bareGhostOf(scene)).color = {} })
]

// SDK.PUBLICATION-1
const PUBLICATION_RULES: Tampering[] = [
  brokenPublication('pacmanHat', 'publication-not-an-object', scene => { publicationNamed(scene, 'pacmanHat').payload = 'hat' }),
  missingMember('uid', 'uid'),
  missingMember('publicationId', 'publication-id'),
  missingMember('publisherId', 'publisher-id'),
  missingMember('publishedAt', 'published-at'),
  missingMember('note', 'note'),
  missingMember('name', 'name'),
  missingMember('attributes', 'attributes'),
  missingMember('attributeOrder', 'attribute-order'),
  brokenPublication('pacmanHat', 'publication-unknown-type', scene => { payloadNamed(scene, 'pacmanHat').type = 'other' }),
  brokenPublication('pacmanCrown', 'publication-unexpected-executables', scene => {
    payloadNamed(scene, 'pacmanCrown').executables = executablesOf(scene)
  }),
  brokenPublication('pacmanHat', 'publication-missing-executables', scene => { payloadNamed(scene, 'pacmanHat').executables = [] }),
  brokenPublication('pacmanHat', 'executable-not-an-object', scene => { payloadNamed(scene, 'pacmanHat').executables = [5] }),
  brokenPublication('pacmanHat', 'executable-missing-platform', scene => without(executablesOf(scene)[0], 'platform')),
  brokenPublication('pacmanHat', 'executable-missing-compiled-at', scene => without(executablesOf(scene)[0], 'compiledAt')),
  brokenPublication('pacmanHat', 'executable-missing-code', scene => { executablesOf(scene)[0].executableCode = '' }),
  brokenPublication('pacmanHat', 'executable-unknown-encoding', scene => { executablesOf(scene)[0].encoding = 'hex' }),
  brokenPublication('pacmanHat', 'executable-missing-platform-bound', scene => without(executablesOf(scene)[0], 'platformBound')),
  brokenPublication('pacmanHat', 'executable-missing-ceilings', scene => without(executablesOf(scene)[0], 'ceilings')),
  brokenPublication('pacmanHat', 'publication-duplicate-platforms', scene => {
    executablesOf(scene).push({ ...executablesOf(scene)[0] })
  }),
  brokenPublication('pacmanHat', 'publication-wrong-type', scene => { hatNodeOf(scene).type = 'prebuilt' })
]

// SDK.PUBLICATION-2
const PARAMETER_RULES: Tampering[] = [
  brokenPublication('pacmanHat', 'publication-unknown-attribute', scene => {
    payloadNamed(scene, 'pacmanHat').attributeOrder = ['pacmanHat-color', 'nothing']
  }),
  brokenPublication('pacmanHat', 'publication-attribute-missing-schema', scene => without(attributeOf(scene, 'pacmanHat', 'color'), 'schema')),
  brokenPublication('pacmanHat', 'publication-attribute-unnamed', scene => without(schemaOf(scene, 'pacmanHat', 'color'), 'title')),
  brokenPublication('pacmanGhost', 'publication-duplicate-attribute-name', scene => { schemaOf(scene, 'pacmanGhost', 'wears').title = 'color ' }),
  brokenPublication('pacmanCrown', 'publication-attribute-missing-prop-name', scene => without(attributeOf(scene, 'pacmanCrown', 'color'), 'name')),
  brokenPublication('pacmanCrown', 'publication-attribute-invalid-prop-name', scene => { attributeOf(scene, 'pacmanCrown', 'color').name = '1x' }),
  brokenPublication('pacmanCrown', 'publication-attribute-reserved-prop-name', scene => { attributeOf(scene, 'pacmanCrown', 'color').name = 'key' }),
  brokenPublication('pacmanGame', 'publication-duplicate-prop-name', scene => { attributeOf(scene, 'pacmanGame', 'ghosts').name = 'player' })
]

const RULE_BREAKING: Tampering[] = [...MANIFEST_RULES, ...TREE_RULES, ...PUBLICATION_RULES, ...PARAMETER_RULES]

const hatWithoutParameter = (skins: Skins): Scene => {
  const scene = gameScene(skins)
  dataOf(bareGhostOf(scene)).unlisted = [hatNodeOf(scene)]
  dataOf(ghostsOf(scene)[0]).wears = []
  return scene
}

// WASM.CONSUMER-1
const forgedHatWithoutParameter = (skins: Skins): Documents =>
  changed(documentsOf(hatWithoutParameter(skins)), pathOf('pacmanHat'), 'the game', 'the gamf')

// SDK.RESOLVE-1
const UNRESOLVABLE: Tampering[] = [
  brokenTree('node-unpublished', scene => {
    without(bareGhostOf(scene), 'uid')
    without(bareGhostOf(scene), 'publicationId')
  }),
  brokenTree('node-missing-attribute', scene => without(dataOf(hatNodeOf(scene)), 'color'))
]

interface Inability { name: string, documents: (skins: Skins) => Documents, line: string, verdict: RegExp }

const WEB_SKIN: Component = { name: 'webSkin', type: 'dynamic', attributes: [], platform: 'web-esmodule' }
const SHIELD: Component = { name: 'pacmanShield', type: 'prebuilt', attributes: [] }
const SITE_PAGE: Component = { name: 'sitePage', type: 'prebuilt', attributes: [['player', 'components'], ['ghosts', 'components']] }

const INABILITIES: Inability[] = [
  {
    name: 'a component for the web only',
    documents: skins => documentsOf(gameScene(skins, { ghosts: [nodeOf(WEB_SKIN)], extra: [WEB_SKIN] })),
    line: 'refused: webSkin: publication-unsupported-platform\n',
    verdict: /^publication-unsupported-platform: /
  },
  {
    name: 'an unregistered prebuilt',
    documents: skins => documentsOf(gameScene(skins, { ghosts: [nodeOf(SHIELD)], extra: [SHIELD] })),
    line: 'refused: pacmanShield: component-not-supplied\n',
    verdict: /^accepted$/
  },
  {
    name: 'another root',
    documents: skins => documentsOf(gameScene(skins, { root: SITE_PAGE })),
    line: 'refused: sitePage: not-the-game\n',
    verdict: /^accepted$/
  }
]

const escaped = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')

const codeOf = (reason: string): string => reason.split(/: | \(/)[0]

// WASM.CONSUMER-3
const exactRefusal = (path: string, reason: string): RegExp =>
  new RegExp(`^refused: ${escaped(path)}: (?:${escaped(reason)}|${escaped(codeOf(reason))})\\n$`)

const codedRefusal = (path: string, code: string): RegExp =>
  new RegExp(`^refused: ${escaped(path)}: ${escaped(code)}(?:(?::| \\()[^\\n]*)?\\n$`)

export {
  TREE_PATH, MISMADE, UNVERIFIABLE, MISPLACED, RULE_BREAKING, UNRESOLVABLE, INABILITIES, exactRefusal, codedRefusal,
  forgedHatWithoutParameter
}
export type { Refusal, Tampering, Inability }
