import { describe, it, expect, vi, beforeEach } from 'vitest'
import { BUCKET, COLLECTION, matrixOperations, rolesUnderTest } from './permissionMatrix'
import type { AuthContext } from '#lib/script/authorization/context.js'
import type { Grant } from '#lib/script/authorization/grants.js'
import type { UserRecord } from '#lib/script/authorization/manifests.js'

/**
 * **The exhaustive permission matrix.**
 *
 * Every (role × service-layer function) pair is invoked against the **real** gated service and
 * checked against an independently declared expectation. Two properties make this evidence rather
 * than a restatement of the implementation:
 *
 * 1. **The expectations are hand-written**, as an allow-list per role. They are not derived from the
 *    `requirePermission` calls under test, so the matrix can disagree with the code — which is the
 *    only way a test can find a wrong mapping rather than confirm one.
 * 2. **Coverage is enforced by construction.** The operation table is checked against the modules'
 *    actual exports, so adding a service function without placing it in the matrix fails. A function
 *    that forgot its check appears as an *unexpected allow* — the fail-closed property is
 *    detectable by construction rather than by review.
 *
 * Only the primary (unprivileged) layers are stubbed. Nothing between the call and the check is
 * mocked, so a missing check has nowhere to hide.
 *
 * **Not covered here:** the field-level assertions the matrix also calls for — new-field default deny and
 * write-merge integrity — because field masking is step 17 and is not built. They are absent rather
 * than approximated, and the evidence must report them as such.
 */

// ---------------------------------------------------------------------------------------------
// The primary layers. Every one records nothing and simply succeeds, so any allow is a real allow.
// ---------------------------------------------------------------------------------------------

vi.mock('#lib/script/storage/storage.server.js', () => ({
  defaultBucketId: 'media',
  getBucketReferences: () => [{ name: 'media' }],
  getObject: async () => ({ data: '' }),
  getObjectString: async () => '',
  getObjectJSON: async () => ({}),
  getObjectFlatted: async () => ({}),
  uploadObject: async () => {},
  moveObject: async () => {},
  deleteObject: async () => {},
  getPublicURL: () => 'url',
  getSignedURL: async () => 'signed',
  listDirectory: async () => ({ directories: [], files: [] }),
  createDirectory: async () => {},
  moveDirectory: async () => {},
  deleteDirectory: async () => {},
  processDirectoryContents: async () => ({ directories: [], files: [] }),
  isDirectoryExisting: () => true
}))

/**
 * The stored document the field-level assertions read and write.
 *
 * Shared with the mock below so a write can be observed: the masking evidence is about what reaches
 * the database, which a mock returning `{}` could not show.
 */
const storedDocument = { title: 'Ships', body: 'text', internal_cost: 12 }
const written: Array<Record<string, unknown>> = []

vi.mock('#lib/script/database/database.server.js', () => ({
  getCollectionReferences: () => ['articles'],
  getCollectionReference: async () => ({ name: 'articles', schema: {} }),
  getCollection: async () => ({ documents: [{ reference: {}, data: { ...storedDocument } }] }),
  getDocument: async () => ({ reference: {}, data: { ...storedDocument } }),
  createDocument: async (_ref: unknown, document: Record<string, unknown>) => {
    written.push(document)
    return { data: document }
  },
  updateDocument: async (_ref: unknown, document: Record<string, unknown>) => {
    written.push(document)
  },
  deleteDocument: async () => {}
}))

vi.mock('#lib/script/components/editor/index.js', () => ({
  createComponent: async () => 'uid-1',
  listOrCreateComponentList: async () => [],
  getComponent: async () => ({ uid: 'uid-1', name: 'hero' }),
  // `language` is what resolves the adapter, and the signature preview needs one. Without it the
  // operation fails for a reason that has nothing to do with the permission under test.
  getComponentDefiniton: async () => ({
    uid: 'uid-1', language: 'typescript', targets: { 'web-esmodule': { body: '', publishedBody: '', publishedSignature: '' } }
  }),
  deleteComponent: async () => {}
}))

vi.mock('#lib/script/components/componentHeader/io.server.js', () => ({
  listOrCreateComponentHeaderList: async () => [],
  // A prebuilt entry, because the prebuilt service refuses a reference that names anything else —
  // and this file is testing the permission gate, not that refusal. `coded-1` is the one dynamic
  // component, for the editor, which refuses a prebuilt one (COMPONENTS.CODE-2).
  getComponentHeader: async (uid: string) => uid === 'coded-1'
    ? { uid, type: 'dynamic', name: 'Coded', attributes: {}, attributeOrder: [] }
    : { uid: 'hero', type: 'prebuilt', name: 'Hero', attributes: {}, attributeOrder: [] },
  getComponentHeaderVersioned: async () => ({
    header: { uid: 'hero', type: 'prebuilt', name: 'Hero', attributes: {}, attributeOrder: [] }, version: 'v1'
  }),
  uploadComponentHeader: async () => {},
  deleteComponentHeader: async () => {},
  getComponentHeaderHistory: async () => ({ history: [], future: [] }),
  uploadComponentHeaderHistory: async () => {}
}))

// The definition's editing history, stubbed like the other primary layers: the matrix is about
// which principal may call what, not about what reaches the bucket.
vi.mock('#lib/script/components/editor/editing.server.js', () => ({
  getComponentDefinitionVersioned: async () => ({
    definition: { uid: 'uid-1', language: 'typescript', targets: { 'web-esmodule': { body: '', publishedBody: '', publishedSignature: '' } } }, version: 'v1'
  }),
  saveComponentBody: async () => ({ historyLength: 1, futureLength: 0, version: 'v2' }),
  saveComponentBodyAddingTarget: async () => ({ historyLength: 1, futureLength: 0, version: 'v2' }),
  addTarget: async () => ({ historyLength: 1, futureLength: 0, version: 'v2' }),
  removeTarget: async () => ({ historyLength: 1, futureLength: 0, version: 'v2' }),
  undoComponentBody: async () => ({ uid: 'uid-1' }),
  redoComponentBody: async () => ({ uid: 'uid-1' }),
  getComponentDefinitionDepth: async () => ({ historyLength: 0, futureLength: 0 })
}))

// The primary layer behind Q4's warning. Stubbed like every other, so a denial means the operation
// never ran rather than that a scan of the bucket failed somewhere inside it.
vi.mock('#lib/script/components/composition/tree/dependents.server.js', () => ({
  listCompositionsPinning: async () => ({ compositions: [], unreadable: [] }),
  // Permits, so the matrix measures the *permission* rather than the dependants rule. What happens
  // when a composition does depend on the component is `dependents.server.test.ts`'s.
  requireNoPublishedDependents: async () => {}
}))

// Storage-level, mocked because deleting a component header now removes its publications too.
vi.mock('#lib/script/components/publication/io.server.js', () => ({
  deleteComponentPublications: async () => {},
  getPublishedComponent: async () => null
}))

vi.mock('#lib/script/components/publication/index.js', () => ({
  publishComponent: async () => ({
    uid: 'uid-1',
    publicationId: 'pub-1',
    publisherId: 'subject-1',
    publishedAt: 0,
    note: 'n',
    headerDigest: 'd'
  }),
  getPublishedComponent: async () => null,
  listComposableComponentHeaders: async () => []
}))

vi.mock('#lib/script/components/composition/composition.server.js', () => ({
  listCompositionEntries: async () => [],
  listCompositionSummaries: async () => [],
  getCompositionEntry: async () => ({ name: 'home' }),
  getCompositionEntryVersioned: async () => ({ composition: { name: 'home', history: [], future: [] }, version: 'v1' }),
  readStoredCompositionEntry: async () => ({ stored: { name: 'home', history: [], future: [] }, version: 'v1' }),
  openCompositionEntry: async () => ({ composition: { name: 'home', history: [], future: [] }, version: 'v1', headers: [] }),
  isCompositionBuilt: async () => false,
  sharedHeaderReader: () => async () => null,
  rebuiltComposition: async (composition: unknown) => ({ composition, headers: new Map() }),
  // Stands for a whole-composition save: the outcome is handed to the authorization the service passes.
  applyCompositionContents: async (_name: string, _version: string, _submitted: unknown, authorize?: (result: unknown) => void | Promise<void>) => {
    await authorize?.({ ok: true, content: true, structure: false, addedReferences: [], changedNodeUids: [] })
    return { version: 'v2', result: { ok: true }, composition: { name: 'home', history: [], future: [] }, headers: new Map() }
  },
  saveCompositionEntry: async () => 'v2',
  createCompositionIfAbsent: async () => 'v1',
  setWebhookURLs: async () => 'v2',
  // Stands for an edit of a value: the outcome is handed to the authorization the service passes.
  applyCompositionEdit: async (_name: string, _version: string, _headers: string[], _edit: unknown, authorize?: (result: unknown) => void | Promise<void>) => {
    await authorize?.({ ok: true, content: true, structure: false, addedReferences: [] })
    return { version: 'v2', result: { ok: true, node: 'n' } }
  },
  uploadCompositionEntry: async () => {},
  generateReadableCompositionTree: async () => {},
  deleteCompositionEntry: async () => {}
}))

vi.mock('#lib/script/components/composition/preview/grant.server.js', () => ({
  signPreviewGrant: async () => ({ grant: {}, issuedAt: 0, expiresAt: 1, publications: {}, compositionURLs: {}, storageURLs: {} })
}))

vi.mock('#lib/script/components/composition/tree/index.js', () => ({
  readsOfOneBuild: () => ({}),
  publishedReference: async () => ({ type: 'prebuilt' }),
  getStorageResourceURL: async () => '',
  compositionEntryToReadableTree: async () => ({})
}))

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  return {
    host: new Proxy(host, {
      get: (target, key) => key === 'passkeys' ? { origin: 'https://cms.example.com' } : Reflect.get(target, key)
    })
  }
})

vi.mock('#lib/script/passkeys/store.server.js', () => ({
  readPasskeys: async () => ({ sequence: 1, endedAt: 0, people: {} })
}))

vi.mock('#lib/script/passkeys/people.server.js', () => ({
  knownPerson: async (_document: unknown, subject: string) => ({ subject, email: '', declared: false })
}))

vi.mock('#lib/script/passkeys/links.server.js', () => ({
  createSetupLink: async () => 'https://cms.example.com/passkey#token'
}))

vi.mock('#lib/script/authorization/declared.server.js', () => ({
  isAdministrationLocked: () => false
}))

/**
 * A registry with one superseded key beside the current one, so revocation has something legitimate
 * to name. Revoking the *current* key would take the rotate-first path, which is the primary
 * layer's behavior rather than an authorization question.
 */
const registryFixture = {
  sequence: 3,
  current: 'key-current',
  keys: [
    { keyId: 'key-old', alg: 'ML-DSA-65', publicKey: 'AA==', createdAt: 1, supersededAt: 2 },
    { keyId: 'key-current', alg: 'ML-DSA-65', publicKey: 'BB==', createdAt: 2 }
  ]
}

vi.mock('#lib/script/signing/keyResolution.server.js', () => ({
  getRegistry: async () => registryFixture,
  rotateSubordinateKey: async () => registryFixture,
  revokeSubordinateKey: async () => registryFixture
}))

vi.mock('#lib/script/signing/rootKey.server.js', () => ({
  getRootPublicKey: async () => ({ keyId: 'root-1', alg: 'SLH-DSA-SHA2-128s', publicKey: 'AA==' })
}))

const POLICY = {
  subordinateKeyRotationDays: 90,
  accessTokenMinutes: 15,
  grantCacheSeconds: 30,
  refreshTokenDays: 14,
  maxFuel: 1_000_000,
  maxDepth: 100,
  maxAllocation: 10_000_000,
  signInFailuresPerPair: 5,
  signInFailuresPerAddress: 50,
  signInWindowMinutes: 15,
  fetchOrigins: [],
  webhookOrigins: []
}

vi.mock('#lib/script/securityPolicy/policy.server.js', () => ({
  loadSecurityPolicy: async () => POLICY,
  governingPolicy: async () => ({ ok: true, policy: POLICY }),
  readStoredPolicy: async () => ({ policy: POLICY, version: 'v1' }),
  writePolicy: async () => undefined
}))

vi.mock('#lib/script/authorization/administration.server.js', async () => {
  const { changesRoles } = await import('#lib/script/authorization/administration.js')
  return {
    loadAdministrationState: async () => ({
      ok: true,
      value: { roles: [], users: [], declared: { roles: [], users: [] } }
    }),
    createRole: async () => ({ ok: true }),
    updateRole: async () => ({ ok: true }),
    deleteRole: async () => ({ ok: true }),
    upsertAccount: async (record: UserRecord, authorizeRoleChange: (changes: boolean) => void) => {
      authorizeRoleChange(changesRoles([], record))
      return { ok: true }
    },
    assignAccountRoles: async () => ({ ok: true }),
    removeAccount: async () => ({ ok: true })
  }
})

vi.mock('#lib/script/webhooks/settings.server.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  readStoredSettings: async () => ({ state: 'absent' }),
  writeStoredSettings: async () => undefined
}))

vi.mock('#lib/script/webhooks/records.server.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listDeliveryRecords: async () => [],
  resendDelivery: async () => ({ delivered: [], failed: [] }),
  deleteDelivery: async () => undefined
}))

const { createAuthContext } = await import('#lib/script/authorization/context.js')
const { WILDCARD } = await import('#lib/script/authorization/grants.js')
const { resolveSubject } = await import('#lib/script/authorization/resolution.js')
const { PermissionDeniedError } = await import('#lib/script/authorization/enforce.js')

const storage = await import('#lib/script/storage/user.server.js')
const database = await import('#lib/script/database/user.server.js')
const components = await import('#lib/script/components/componentHeader/user.server.js')
const editor = await import('#lib/script/components/editor/user.server.js')
const publication = await import('#lib/script/components/publication/user.server.js')
const compositionsService = await import('#lib/script/components/composition/user.server.js')
const configuration = await import('#lib/script/configuration/user.server.js')
const signing = await import('#lib/script/signing/user.server.js')
const securityPolicy = await import('#lib/script/securityPolicy/user.server.js')
const { importModule } = await import('#lib/script/testing/requests.js')
const webhooks = async (): Promise<Record<string, (...parameters: unknown[]) => unknown>> =>
  await importModule('#lib/script/webhooks/user.server.js')
const compositionsAfterRFC0065 = async (): Promise<Record<string, (...parameters: unknown[]) => unknown>> =>
  await importModule('#lib/script/components/composition/user.server.js')

const awaitingRFC0065: ReadonlySet<string> = new Set([
  'setUserWebhookURLs', 'readUserWebhookScreen', 'saveUserWebhookSettings', 'resendUserDelivery', 'deleteUserDelivery'
])
const DELIVERY_ID = '0b5c6a3e-2f4d-4c8a-9e1b-7d3f5a6c8e90'

// ---------------------------------------------------------------------------------------------
// The operation table: every gated service function, invoked for real.
// ---------------------------------------------------------------------------------------------

const objectRef = { bucket: BUCKET, name: 'photo.jpg' }
const directoryRef = { bucket: BUCKET, name: 'folder/' }
const collectionRef = { name: COLLECTION, schema: {} } as never
const documentRef = { collection: collectionRef, id: 'doc-1' } as never
const compositionEntry = { name: 'home' } as never
// `attributes` is present because saving a header checks that no two of them share a name before it
// reaches storage. Empty rather than populated: this file answers which permission each operation
// demands, and a header that failed that check would never reach the permission at all.
const componentHeader = { uid: 'hero', attributes: {} } as never
const accountRecord = { subject: 's-1', email: 's-1@example.com', roles: [] }
const roleRecord = { name: 'Editor', grants: [] }

/**
 * Filtering operations do not throw; they return a narrowed list. "Allowed" for those means the
 * resource was visible, which is the same authorization question in a different shape.
 */
const visible = (result: unknown[]): void => {
  if (result.length === 0) throw new PermissionDeniedError('subject', 'storage:bucket:read', BUCKET)
}

/** A selection reports a refused item rather than throwing; the matrix asks whether the first item was refused. */
const firstFailureThrown = (outcome: { failed: Array<{ error: unknown }> }): void => {
  if (outcome.failed.length > 0) throw outcome.failed[0].error
}

const operations: Record<string, (ctx: AuthContext) => unknown> = {
  // storage
  getUserBucketReferences: ctx => visible(storage.getUserBucketReferences(ctx)),
  listUserDirectory: ctx => storage.listUserDirectory(ctx, directoryRef),
  getUserSignedURL: ctx => storage.getUserSignedURL(ctx, objectRef),
  processUserDirectoryContents: ctx =>
    storage.processUserDirectoryContents(ctx, BUCKET, { directories: [], files: [] }),
  uploadUserObject: ctx => storage.uploadUserObject(ctx, objectRef, 'data'),
  uploadUserObjects: async ctx => { firstFailureThrown(await storage.uploadUserObjects(ctx, [{ reference: objectRef, data: 'data' }])) },
  createUserDirectory: ctx => storage.createUserDirectory(ctx, directoryRef),
  moveUserObject: ctx => storage.moveUserObject(ctx, objectRef, 'moved.jpg'),
  moveUserItems: async ctx => { firstFailureThrown(await storage.moveUserItems(ctx, '', [{ reference: objectRef, destination: 'moved.jpg' }], () => undefined)) },
  moveUserDirectory: ctx => storage.moveUserDirectory(ctx, directoryRef, 'other/'),
  deleteUserObject: ctx => storage.deleteUserObject(ctx, objectRef),
  deleteUserItems: async ctx => { firstFailureThrown(await storage.deleteUserItems(ctx, [objectRef])) },
  deleteUserDirectory: ctx => storage.deleteUserDirectory(ctx, directoryRef),
  requireUserWrites: ctx => storage.requireUserWrites(ctx, [objectRef]),
  requireUserDeletes: ctx => storage.requireUserDeletes(ctx, [objectRef]),

  // database
  getUserCollectionReferences: ctx => visible(database.getUserCollectionReferences(ctx)),
  getUserCollectionReference: ctx => database.getUserCollectionReference(ctx, COLLECTION),
  getUserCollection: ctx => database.getUserCollection(ctx, collectionRef),
  getUserSearchableFields: ctx => database.getUserSearchableFields(ctx, collectionRef),
  getUserDocument: ctx => database.getUserDocument(ctx, documentRef),
  createUserDocument: ctx => database.createUserDocument(ctx, collectionRef, {}),
  updateUserDocument: ctx => database.updateUserDocument(ctx, documentRef, {}),
  deleteUserDocument: ctx => database.deleteUserDocument(ctx, documentRef),
  deleteUserDocuments: async ctx => { firstFailureThrown(await database.deleteUserDocuments(ctx, collectionRef as never, ['doc-1'])) },

  // dynamic components
  listUserComponents: ctx => editor.listUserComponents(ctx),
  getUserComponent: ctx => editor.getUserComponent(ctx, 'uid-1'),
  getUserComponentDefinition: ctx => editor.getUserComponentDefinition(ctx, 'uid-1'),
  getUserComponentDefinitionVersioned: ctx => editor.getUserComponentDefinitionVersioned(ctx, 'uid-1'),
  getUserComponentSignature: ctx => editor.getUserComponentSignature(ctx, 'uid-1', 'web-esmodule'),
  readUserComponentTargets: ctx => editor.readUserComponentTargets(ctx, 'coded-1'),
  openUserComponentSource: ctx => editor.openUserComponentSource(ctx, 'coded-1'),
  createUserComponent: ctx => editor.createUserComponent(ctx, 'hero'),
  saveUserComponentBody: ctx => editor.saveUserComponentBody(ctx, 'uid-1', 'web-esmodule', 'return 1', 'v1'),
  saveUserComponentBodyAddingTarget: ctx => editor.saveUserComponentBodyAddingTarget(ctx, 'uid-1', 'web-esmodule', 'return 1', 'v1'),
  addUserComponentTarget: ctx => editor.addUserComponentTarget(ctx, 'uid-1', 'web-esmodule', 'v1'),
  removeUserComponentTarget: ctx => editor.removeUserComponentTarget(ctx, 'uid-1', 'web-esmodule', 'v1'),
  undoUserComponentBody: ctx => editor.undoUserComponentBody(ctx, 'uid-1', 'v1'),
  redoUserComponentBody: ctx => editor.redoUserComponentBody(ctx, 'uid-1', 'v1'),
  getUserComponentDefinitionDepth: ctx => editor.getUserComponentDefinitionDepth(ctx, 'uid-1'),
  publishUserComponent: ctx =>
    publication.publishUserComponent(ctx, { componentId: 'uid-1', note: 'n' }),
  getUserPublishedComponent: ctx => publication.getUserPublishedComponent(ctx, 'uid-1'),
  listUserComposableComponents: ctx => publication.listUserComposableComponents(ctx),
  deleteUserComponent: ctx => editor.deleteUserComponent(ctx, { uid: 'uid-1', name: 'hero' } as never),

  // prebuilt components
  registerUserComponentHeader: ctx => components.registerUserComponentHeader(ctx, { name: 'Hero', type: 'prebuilt' }),
  listUserComponentHeaders: ctx => components.listUserComponentHeaders(ctx),
  getUserComponentHeader: ctx => components.getUserComponentHeader(ctx, 'hero'),
  getUserComponentHeaderVersioned: ctx => components.getUserComponentHeaderVersioned(ctx, 'hero'),
  updateUserComponentHeader: ctx => components.updateUserComponentHeader(ctx, componentHeader, 'v1'),
  getUserComponentHeaderDepth: ctx => components.getUserComponentHeaderDepth(ctx, 'hero'),
  undoUserComponentHeader: ctx => components.undoUserComponentHeader(ctx, 'hero', 'v1'),
  redoUserComponentHeader: ctx => components.redoUserComponentHeader(ctx, 'hero', 'v1'),
  deleteUserComponentHeader: ctx => components.deleteUserComponentHeader(ctx, 'hero'),
  listUserCompositionsPinningComponent: ctx => components.listUserCompositionsPinningComponent(ctx, 'uid-1'),

  // compositions
  listUserCompositions: ctx => compositionsService.listUserCompositions(ctx),
  listUserCompositionSummaries: ctx => compositionsService.listUserCompositionSummaries(ctx),
  getUserCompositionEntry: ctx => compositionsService.getUserCompositionEntry(ctx, 'home'),
  getUserCompositionEntryVersioned: ctx => compositionsService.getUserCompositionEntryVersioned(ctx, 'home'),
  openUserCompositionEntry: ctx => compositionsService.openUserCompositionEntry(ctx, 'home'),
  issueUserPreviewGrant: ctx => compositionsService.issueUserPreviewGrant(ctx, 'home', 'key'),
  resolveUserPreviewComponentPin: ctx => compositionsService.resolveUserPreviewComponentPin(ctx, 'uid-1'),
  resolveUserPreviewLinkURL: ctx => compositionsService.resolveUserPreviewLinkURL(ctx, 'home'),
  resolveUserPreviewStorageURL: ctx => compositionsService.resolveUserPreviewStorageURL(ctx, { bucket: BUCKET, name: 'photo.jpg' }),
  createUserComposition: ctx => compositionsService.createUserComposition(ctx, 'about', 'uid-1'),
  editUserNode: ctx => compositionsService.editUserNode(ctx, 'home', 'v1', {}),
  saveUserCompositionContents: ctx => compositionsService.saveUserCompositionContents(ctx, 'home', 'v1', {}),
  buildUserCompositionContents: ctx => compositionsService.buildUserCompositionContents(ctx, 'home', 'v1', {}),
  addUserChildNode: ctx => compositionsService.addUserChildNode(ctx, 'home', 'v1', { parent: 'root', slot: 'slot', componentUID: 'uid-1' }),
  moveUserNode: ctx => compositionsService.moveUserNode(ctx, 'home', 'v1', { node: 'n', parent: 'root', slot: 'slot' }),
  removeUserNode: ctx => compositionsService.removeUserNode(ctx, 'home', 'v1', 'n'),
  setUserValues: ctx => compositionsService.setUserValues(ctx, 'home', 'v1', 'n', {}),
  setUserPreviewURL: ctx => compositionsService.setUserPreviewURL(ctx, 'home', 'v1', 'https://example.com'),
  setUserWebhookURLs: async ctx => await (await compositionsAfterRFC0065()).setUserWebhookURLs(ctx, 'home', 'v1', []),
  stepUserComposition: ctx => compositionsService.stepUserComposition(ctx, 'home', 'v1', 'undo'),
  saveUserCompositionContent: ctx => compositionsService.saveUserCompositionContent(ctx, compositionEntry, 'v1'),
  saveUserCompositionStructure: ctx => compositionsService.saveUserCompositionStructure(ctx, compositionEntry, 'v1'),
  revertUserCompositionEntry: ctx => compositionsService.revertUserCompositionEntry(ctx, compositionEntry, 'v1'),
  generateUserReadableCompositionTree: ctx => compositionsService.generateUserReadableCompositionTree(ctx, compositionEntry),
  deleteUserComposition: ctx => compositionsService.deleteUserComposition(ctx, 'home'),
  deleteUserCompositions: async ctx => { firstFailureThrown(await compositionsService.deleteUserCompositions(ctx, ['home'])) },

  // configuration
  listUserRolesAndAccounts: ctx => configuration.listUserRolesAndAccounts(ctx),
  listGrantableResources: ctx => configuration.listGrantableResources(ctx),
  createUserRole: ctx => configuration.createUserRole(ctx, roleRecord),
  updateUserRole: ctx => configuration.updateUserRole(ctx, roleRecord),
  deleteUserRole: ctx => configuration.deleteUserRole(ctx, 'Editor'),
  upsertUserAccount: ctx => configuration.upsertUserAccount(ctx, accountRecord),
  createUserPasskeyAccount: ctx => configuration.createUserPasskeyAccount(ctx, { email: '', roles: [] }),
  createUserSetupLink: ctx => configuration.createUserSetupLink(ctx, 'passkey:s-1'),
  assignUserAccountRoles: ctx => configuration.assignUserAccountRoles(ctx, 's-1', []),
  removeUserAccount: ctx => configuration.removeUserAccount(ctx, 's-1'),

  // signing keys
  listUserSigningKeys: ctx => signing.listUserSigningKeys(ctx),
  rotateUserSubordinateKey: ctx => signing.rotateUserSubordinateKey(ctx),
  revokeUserSubordinateKey: ctx => signing.revokeUserSubordinateKey(ctx, 'key-old'),

  // security policy
  readUserSecurityPolicy: ctx => securityPolicy.readUserSecurityPolicy(ctx),
  updateUserSecurityPolicy: ctx => securityPolicy.updateUserSecurityPolicy(ctx, POLICY, 'v1'),

  // webhooks
  readUserWebhookScreen: async ctx => await (await webhooks()).readUserWebhookScreen(ctx),
  saveUserWebhookSettings: async ctx => await (await webhooks()).saveUserWebhookSettings(ctx, {}, 'v1'),
  resendUserDelivery: async ctx => await (await webhooks()).resendUserDelivery(ctx, DELIVERY_ID),
  deleteUserDelivery: async ctx => await (await webhooks()).deleteUserDelivery(ctx, DELIVERY_ID)
}

// ---------------------------------------------------------------------------------------------
// The roles, and what each is expected to be allowed. Written by hand, from the taxonomy in
// the permission taxonomy — never derived from the checks under test.
// ---------------------------------------------------------------------------------------------

const operationNames = Object.keys(operations)
const roleNames = Object.keys(rolesUnderTest)

const contextFor = (roleName: string): AuthContext =>
  createAuthContext(`subject-${roleName}`, rolesUnderTest[roleName].grants)

/** Runs one cell of the matrix. Returns whether the operation was permitted. */
const isAllowed = async (roleName: string, operation: string): Promise<boolean> => {
  try {
    await operations[operation](contextFor(roleName))
    return true
  } catch (error) {
    if (error instanceof PermissionDeniedError) return false
    throw error
  }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('the matrix is complete over the service surface', () => {
  /**
   * Guards the claim of exhaustiveness. Without this, adding a gated function would silently sit
   * outside the matrix and never be checked against any role.
   */
  const services: Record<string, Record<string, unknown>> = {
    storage,
    database,
    components,
    editor,
    publication,
    compositions: compositionsService,
    configuration,
    signing
  }

  it.each(Object.keys(services))('covers every export of the %s service', (name) => {
    // Classes are excluded: a service module may export an error type, and an error is not an
    // operation with a permission to check. Everything callable that is not a constructor is.
    const isClass = (value: unknown): boolean =>
      typeof value === 'function' && /^class[\s{]/.test(Function.prototype.toString.call(value))

    const exported = Object.keys(services[name])
      .filter(key => typeof services[name][key] === 'function' && !isClass(services[name][key]))

    expect(operationNames).toEqual(expect.arrayContaining(exported))
  })

  it('ACCESS.CHECK-1: covers every export of the webhooks service', async () => {
    const service = await webhooks()
    const exported = Object.keys(service).filter(key => typeof service[key] === 'function')

    expect(exported.length).toBeGreaterThan(0)
    expect(operationNames).toEqual(expect.arrayContaining(exported))
  })

  it('declares exactly the operations the matrix names', () => {
    // Keeps the published table and the invoked set identical: an operation declared but never
    // invoked would appear in the thesis as evidence without having been tested.
    expect([...operationNames].sort()).toEqual([...matrixOperations].sort())
  })

  it('names only operations that exist', () => {
    for (const roleName of roleNames) {
      for (const allowed of rolesUnderTest[roleName].allowed) {
        expect(operationNames).toContain(allowed)
      }
    }
  })
})

describe('the permission matrix', () => {
  const cells = roleNames.flatMap(roleName =>
    operationNames.map(operation => ({
      roleName,
      operation,
      expected: rolesUnderTest[roleName].allowed.includes(operation)
    }))
  )

  it.each(cells)('ACCESS.CHECK-1, ACCESS.CHECK-3: $roleName $operation → allowed=$expected', async ({ roleName, operation, expected }) => {
    expect(await isAllowed(roleName, operation)).toBe(expected)
  })
})

describe('default deny', () => {
  it('refuses a principal with no grants at every service function', async () => {
    // The first additional assertion, stated directly rather than inferred from the matrix.
    for (const operation of operationNames) {
      expect(await isAllowed('Nobody', operation)).toBe(false)
    }
  })

  it('ACCESS.CHECK-1: refuses a principal with no grants at RFC-0065\'s service functions', async () => {
    for (const operation of awaitingRFC0065) {
      expect(await isAllowed('Nobody', operation)).toBe(false)
    }
  })

  it('is what an unknown principal resolves to, and what an unavailable source yields', () => {
    // The bridge between resolution and this matrix. `Nobody` above is shown to be denied at every
    // function; this establishes that both fail-closed paths land there, so the
    // matrix covers them without re-running every cell.
    const unknown = resolveSubject('never-provisioned', {
      available: true, roles: [], users: []
    })
    expect(unknown.known).toBe(false)
    expect(unknown.context.grants).toEqual([])

    const unavailable = resolveSubject('any-subject', {
      available: false, reason: 'manifest-rejected'
    })
    expect(unavailable.known).toBe(false)
    expect(unavailable.context.grants).toEqual([])

    expect(rolesUnderTest.Nobody.grants).toEqual([])
  })
})

/**
 * **Field-level masking**, the part of this evidence that was reported as absent until it landed.
 *
 * Driven through the same gated service the matrix uses, so these are assertions about the product
 * rather than about the masking helpers, which are unit-tested separately.
 */
describe('field-level masking', () => {
  const fieldGrant = (permission: string, fields?: string[]): Grant => ({
    permission,
    resource: { scope: 'collection', id: COLLECTION },
    ...(fields === undefined ? {} : { fields })
  } as Grant)

  /** Reads title and body, writes only body — "may see the cost but not change it", inverted. */
  const restricted = () => createAuthContext('restricted', [
    fieldGrant('db:collection:read', ['title', 'body']),
    fieldGrant('db:collection:write', ['body'])
  ])

  beforeEach(() => {
    written.length = 0
  })

  it('strips an unreadable field from a document', async () => {
    const snapshot = await database.getUserDocument(restricted(), documentRef)

    expect(snapshot?.data).toEqual({ title: 'Ships', body: 'text' })
    expect(snapshot?.data).not.toHaveProperty('internal_cost')
  })

  it('strips it from every document in a collection', async () => {
    const { documents } = await database.getUserCollection(restricted(), collectionRef)

    expect(documents[0].data).not.toHaveProperty('internal_cost')
  })

  it('denies a field the grant does not name, including one added later', async () => {
    // New-field default deny: the grant names what existed when it was written.
    const snapshot = await database.getUserDocument(
      createAuthContext('reader', [fieldGrant('db:collection:read', ['title'])]),
      documentRef
    )

    expect(snapshot?.data).toEqual({ title: 'Ships' })
  })

  it('keeps an unwritable field when the submission omits it', async () => {
    // Write-merge integrity: omitting a field the principal cannot see is not an instruction to
    // clear it. A blind overwrite would erase internal_cost here.
    await database.updateUserDocument(restricted(), documentRef, { body: 'new' } as never)

    expect(written[0]).toEqual({ body: 'new' })
  })

  it('ignores an unwritable field the submission does set', async () => {
    await database.updateUserDocument(
      restricted(),
      documentRef,
      { body: 'new', internal_cost: 0 } as never
    )

    expect(written[0]).not.toHaveProperty('internal_cost')
  })

  it('takes only writable fields when creating', async () => {
    await database.createUserDocument(
      restricted(),
      collectionRef,
      { body: 'new', internal_cost: 0 } as never
    )

    expect(written[0]).toEqual({ body: 'new' })
  })

  it('leaves the writes of an unrestricted principal untouched', async () => {
    const admin = createAuthContext('admin', [{ permission: WILDCARD, resource: WILDCARD }])
    await database.updateUserDocument(admin, documentRef, { body: 'new' } as never)

    // Masking must change nothing for anyone who was not restricted.
    expect(written[0]).toEqual({ body: 'new' })
  })
})

describe('a Tier-1 declared administrator', () => {
  it('is permitted everywhere, so recovery is always possible', async () => {
    // An instance whose manifests are unreadable must still have an identity that can act.
    // It is now an ordinary declared assignment carrying the wildcard grant, resolved without
    // storage, rather than a special-cased seed administrator.
    const declaredAdmin = createAuthContext('declared-admin', [{ permission: WILDCARD, resource: WILDCARD }], true)
    for (const operation of operationNames) {
      let permitted = true
      try {
        await operations[operation](declaredAdmin)
      } catch (error) {
        if (!(error instanceof PermissionDeniedError)) throw error
        permitted = false
      }
      expect(permitted).toBe(true)
    }
  })
})

describe('a Tier-1 declared administrator, at RFC-0065\'s service functions', () => {
  it('ACCESS.CHECK-3, COMPONENTS.COMPOSITION-10: is permitted there too', async () => {
    const declaredAdmin = createAuthContext('declared-admin', [{ permission: WILDCARD, resource: WILDCARD }], true)
    for (const operation of awaitingRFC0065) {
      await operations[operation](declaredAdmin)
    }
  })
})
