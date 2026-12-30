import { WILDCARD, type Grant } from '#lib/script/authorization/grants.js'
import type { Permission } from '#lib/script/authorization/permissions.js'

/**
 * The permission matrix: the roles under test and what each is expected to be allowed.
 *
 * **Data only, and deliberately separate from the test that runs it.** The expectations are written
 * by hand from the permission taxonomy — never derived from the `requirePermission` calls they check —
 * so the matrix is able to disagree with the implementation. A table generated from the code could
 * only ever confirm the code.
 *
 * It lives outside the test file so the same declaration produces both the assertions and the
 * published table, and the thesis cannot quote a matrix that differs from the one that was run.
 *
 * **The roles below are invented for this matrix.** GenoaCMS ships exactly one role, `SuperAdmin`
 * (`roles.ts`); everything else is defined by an operator at runtime. These stand in for the kinds of
 * role the taxonomy describes — a copywriter, a designer, a storage manager — so the matrix exercises
 * realistic combinations. Nothing here is loaded by the CMS, which is why it sits in `evidence/`
 * rather than beside the authorization modules.
 */

/** The resources the resource-scoped grants name. Operations are exercised against these. */
const BUCKET = 'media'
const COLLECTION = 'articles'

/**
 * Every gated service function, by name.
 *
 * The test asserts this list against the services' actual exports, so a function added without being
 * placed here fails rather than quietly escaping the matrix.
 */
const matrixOperations = [
  // storage
  'getUserBucketReferences',
  'listUserDirectory',
  'getUserSignedURL',
  'processUserDirectoryContents',
  'uploadUserObject',
  'uploadUserObjects',
  'createUserDirectory',
  'moveUserObject',
  'moveUserItems',
  'moveUserDirectory',
  'deleteUserObject',
  'deleteUserItems',
  'deleteUserDirectory',
  'requireUserWrites',
  'requireUserDeletes',
  // database
  'getUserCollectionReferences',
  'getUserCollectionReference',
  'getUserCollection',
  'getUserSearchableFields',
  'getUserDocument',
  'createUserDocument',
  'updateUserDocument',
  'deleteUserDocument',
  'deleteUserDocuments',
  // dynamic components
  'listUserComponents',
  'getUserComponent',
  'getUserComponentDefinition',
  'getUserComponentDefinitionVersioned',
  'getUserComponentSignature',
  'openUserComponentSource',
  'readUserComponentTargets',
  'createUserComponent',
  'saveUserComponentBody',
  'saveUserComponentBodyAddingTarget',
  'addUserComponentTarget',
  'removeUserComponentTarget',
  'undoUserComponentBody',
  'redoUserComponentBody',
  'getUserComponentDefinitionDepth',
  'deleteUserComponent',
  // publication
  'publishUserComponent',
  'getUserPublishedComponent',
  'listUserComposableComponents',
  // prebuilt components
  'registerUserComponentHeader',
  'listUserComponentHeaders',
  'getUserComponentHeader',
  'getUserComponentHeaderVersioned',
  'updateUserComponentHeader',
  'getUserComponentHeaderDepth',
  'undoUserComponentHeader',
  'redoUserComponentHeader',
  'deleteUserComponentHeader',
  'listUserCompositionsPinningComponent',
  // compositions
  'listUserCompositions',
  'listUserCompositionSummaries',
  'getUserCompositionEntry',
  'getUserCompositionEntryVersioned',
  'openUserCompositionEntry',
  'issueUserPreviewGrant',
  'resolveUserPreviewComponentPin',
  'resolveUserPreviewLinkURL',
  'resolveUserPreviewStorageURL',
  'createUserComposition',
  'editUserNode',
  'saveUserCompositionContents',
  'buildUserCompositionContents',
  'addUserChildNode',
  'moveUserNode',
  'removeUserNode',
  'setUserValues',
  'setUserPreviewURL',
  'setUserWebhookURLs',
  'stepUserComposition',
  'saveUserCompositionContent',
  'saveUserCompositionStructure',
  'revertUserCompositionEntry',
  'generateUserReadableCompositionTree',
  'deleteUserComposition',
  'deleteUserCompositions',
  // configuration
  'listUserRolesAndAccounts',
  'listGrantableResources',
  'createUserRole',
  'updateUserRole',
  'deleteUserRole',
  'upsertUserAccount',
  'createUserPasskeyAccount',
  'createUserSetupLink',
  'assignUserAccountRoles',
  'removeUserAccount',
  // signing keys
  'listUserSigningKeys',
  'rotateUserSubordinateKey',
  'revokeUserSubordinateKey',
  // security policy
  'readUserSecurityPolicy',
  'updateUserSecurityPolicy',
  // webhooks
  'readUserWebhookScreen',
  'saveUserWebhookSettings',
  'resendUserDelivery',
  'deleteUserDelivery'
] as const

const bucketGrant = (permission: Permission): Grant =>
  ({ permission, resource: { scope: 'bucket', id: BUCKET } } as Grant)
const collectionGrant = (permission: Permission): Grant =>
  ({ permission, resource: { scope: 'collection', id: COLLECTION } } as Grant)
const instanceGrant = (permission: Permission): Grant =>
  ({ permission, resource: WILDCARD } as Grant)

interface RoleUnderTest {
  grants: Grant[]
  allowed: string[]
}

const rolesUnderTest: Record<string, RoleUnderTest> = {
  Nobody: {
    grants: [],
    allowed: []
  },
  StorageReader: {
    grants: [bucketGrant('storage:bucket:read')],
    allowed: ['getUserBucketReferences', 'listUserDirectory', 'getUserSignedURL', 'processUserDirectoryContents']
  },
  /**
   * Write without read. Present because the catalog is filtered on *any* bucket-scoped grant
   * rather than on `read`: this role must still see the bucket it may upload to, and no
   * other role in this table would catch the filter narrowing back to `read`.
   */
  StorageUploader: {
    grants: [bucketGrant('storage:bucket:write')],
    allowed: [
      'getUserBucketReferences', 'uploadUserObject', 'uploadUserObjects', 'createUserDirectory',
      'moveUserObject', 'moveUserItems', 'moveUserDirectory', 'requireUserWrites'
    ]
  },
  StorageContributor: {
    grants: [bucketGrant('storage:bucket:read'), bucketGrant('storage:bucket:write')],
    allowed: [
      'getUserBucketReferences', 'listUserDirectory', 'getUserSignedURL', 'processUserDirectoryContents',
      'uploadUserObject', 'uploadUserObjects', 'createUserDirectory', 'moveUserObject', 'moveUserItems', 'moveUserDirectory', 'requireUserWrites'
    ]
  },
  StorageManager: {
    grants: [
      bucketGrant('storage:bucket:read'),
      bucketGrant('storage:bucket:write'),
      bucketGrant('storage:bucket:delete')
    ],
    allowed: [
      'getUserBucketReferences', 'listUserDirectory', 'getUserSignedURL', 'processUserDirectoryContents',
      'uploadUserObject', 'uploadUserObjects', 'createUserDirectory', 'moveUserObject', 'moveUserItems', 'moveUserDirectory',
      'deleteUserObject', 'deleteUserItems', 'deleteUserDirectory', 'requireUserWrites', 'requireUserDeletes'
    ]
  },
  DataReader: {
    grants: [collectionGrant('db:collection:read')],
    allowed: [
      'getUserCollectionReferences', 'getUserCollectionReference',
      'getUserCollection', 'getUserSearchableFields', 'getUserDocument'
    ]
  },
  /** The collection counterpart of `StorageUploader`, guarding the same catalog property. */
  DataWriter: {
    grants: [collectionGrant('db:collection:write')],
    allowed: [
      'getUserCollectionReferences', 'createUserDocument', 'updateUserDocument'
    ]
  },
  DataEditor: {
    grants: [collectionGrant('db:collection:read'), collectionGrant('db:collection:write')],
    allowed: [
      'getUserCollectionReferences', 'getUserCollectionReference',
      'getUserCollection', 'getUserSearchableFields', 'getUserDocument',
      'createUserDocument', 'updateUserDocument'
    ]
  },
  DataManager: {
    grants: [
      collectionGrant('db:collection:read'),
      collectionGrant('db:collection:write'),
      collectionGrant('db:collection:delete')
    ],
    allowed: [
      'getUserCollectionReferences', 'getUserCollectionReference',
      'getUserCollection', 'getUserSearchableFields', 'getUserDocument',
      'createUserDocument', 'updateUserDocument', 'deleteUserDocument', 'deleteUserDocuments'
    ]
  },
  Copywriter: {
    grants: [instanceGrant('compositions:read'), instanceGrant('compositions:content_edit')],
    allowed: [
      'listUserCompositions', 'listUserCompositionSummaries', 'getUserCompositionEntry', 'getUserCompositionEntryVersioned', 'openUserCompositionEntry',
      'issueUserPreviewGrant', 'resolveUserPreviewComponentPin', 'resolveUserPreviewLinkURL', 'resolveUserPreviewStorageURL',
      'saveUserCompositionContent', 'editUserNode', 'saveUserCompositionContents', 'setUserValues', 'setUserPreviewURL'
    ]
  },
  Designer: {
    grants: [
      instanceGrant('compositions:read'),
      instanceGrant('compositions:content_edit'),
      instanceGrant('compositions:structure_edit')
    ],
    allowed: [
      'listUserCompositions', 'listUserCompositionSummaries', 'getUserCompositionEntry', 'getUserCompositionEntryVersioned', 'openUserCompositionEntry',
      'issueUserPreviewGrant', 'resolveUserPreviewComponentPin', 'resolveUserPreviewLinkURL', 'resolveUserPreviewStorageURL',
      'saveUserCompositionContent', 'saveUserCompositionStructure', 'revertUserCompositionEntry',
      'createUserComposition', 'editUserNode', 'saveUserCompositionContents', 'addUserChildNode', 'moveUserNode', 'removeUserNode',
      'setUserValues', 'setUserPreviewURL', 'stepUserComposition'
    ]
  },
  /** Removes compositions without being able to write one, which is what compositions:delete exists to express. */
  CompositionRemover: {
    grants: [instanceGrant('compositions:delete')],
    allowed: ['deleteUserComposition', 'deleteUserCompositions']
  },
  Publisher: {
    grants: [
      instanceGrant('compositions:read'),
      instanceGrant('compositions:content_edit'),
      instanceGrant('compositions:publish')
    ],
    allowed: [
      'listUserCompositions', 'listUserCompositionSummaries', 'getUserCompositionEntry', 'getUserCompositionEntryVersioned', 'openUserCompositionEntry',
      'issueUserPreviewGrant', 'resolveUserPreviewComponentPin', 'resolveUserPreviewLinkURL', 'resolveUserPreviewStorageURL',
      'saveUserCompositionContent', 'generateUserReadableCompositionTree', 'setUserWebhookURLs',
      'editUserNode', 'saveUserCompositionContents', 'buildUserCompositionContents', 'setUserValues', 'setUserPreviewURL'
    ]
  },
  /**
   * Everything a component's source can be: reading it and writing it.
   *
   * **One role where there were two.** `view_code` and `edit` used to separate reading source from
   * writing it, and the matrix carried a role for each — a reviewer who could read and not write.
   * `components:code` covers both, so that arrangement is no longer expressible and the role that
   * demonstrated it is gone rather than left asserting a separation the permissions do not make.
   *
   * **It cannot publish**, and that is the interesting line. Publishing is an act on the whole
   * component: it signs the description as well as the code, so it demands `components:modify`,
   * which this role does not hold. Authoring a component's source is not authority to release it
   * under a description one may not edit.
   */
  ComponentDeveloper: {
    grants: [instanceGrant('components:read'), instanceGrant('components:code')],
    allowed: [
      'listUserComponentHeaders', 'getUserComponentHeader', 'getUserComponentHeaderVersioned', 'getUserComponentHeaderDepth',
      'listUserComponents', 'getUserComponent', 'getUserComponentDefinition', 'getUserComponentDefinitionVersioned',
      'getUserComponentSignature', 'openUserComponentSource', 'readUserComponentTargets', 'saveUserComponentBody', 'undoUserComponentBody',
      'saveUserComponentBodyAddingTarget', 'addUserComponentTarget', 'removeUserComponentTarget',
      'redoUserComponentBody', 'getUserComponentDefinitionDepth', 'getUserPublishedComponent',
      'listUserComposableComponents'
    ]
  },
  ComponentCurator: {
    grants: [
      instanceGrant('components:read'),
      instanceGrant('components:modify')
    ],
    /*
     * The catalog permission covers coded components too: their names are catalog information, and
     * what distinguishes them — their source — is `components:code`.
     *
     * **This role publishes**, and the component under test is prebuilt. A prebuilt component has
     * no code, so releasing one is releasing a description, which is exactly what `modify` governs.
     * A *dynamic* component would additionally demand `components:code` and be refused here — a
     * distinction the matrix cannot express, because it exercises one component and that check
     * depends on which. `publication/user.server.test.ts` is where it is asserted.
     */
    allowed: [
      'listUserComponentHeaders', 'getUserComponentHeader', 'getUserComponentHeaderVersioned', 'getUserComponentHeaderDepth',
      'updateUserComponentHeader', 'undoUserComponentHeader', 'redoUserComponentHeader',
      'listUserComponents', 'getUserComponent',
      'publishUserComponent', 'getUserPublishedComponent', 'listUserComposableComponents'
    ]
  },
  ComponentRegistrar: {
    grants: [
      instanceGrant('components:read'),
      instanceGrant('components:register')
    ],
    // Registering covers a component's **existence**, of either kind: the same permission creates a
    // prebuilt component's description and brings a coded component into being with its source.
    allowed: [
      'listUserComponentHeaders', 'getUserComponentHeader', 'getUserComponentHeaderVersioned', 'getUserComponentHeaderDepth',
      'registerUserComponentHeader', 'deleteUserComponentHeader',
      'listUserComponents', 'getUserComponent', 'getUserPublishedComponent',
      'listUserComposableComponents', 'createUserComponent', 'deleteUserComponent',
      // Q4's warning rides on the permission that deletes, not on `compositions:read`. Gating it on the
      // composition domain would hide it from exactly this role — the one that deletes components — and an
      // empty list meaning "you may not see this" reads as "nothing depends on it".
      'listUserCompositionsPinningComponent'
    ]
  },
  RoleAdministrator: {
    grants: [instanceGrant('config:roles:manage')],
    allowed: [
      'listUserRolesAndAccounts', 'listGrantableResources',
      'createUserRole', 'updateUserRole', 'deleteUserRole'
    ]
  },
  AccountAdministrator: {
    grants: [instanceGrant('config:users:manage')],
    allowed: ['listUserRolesAndAccounts', 'upsertUserAccount', 'createUserPasskeyAccount', 'removeUserAccount']
  },
  IdentityAdministrator: {
    grants: [instanceGrant('config:users:manage'), instanceGrant('config:roles:manage')],
    allowed: [
      'listUserRolesAndAccounts', 'listGrantableResources',
      'createUserRole', 'updateUserRole', 'deleteUserRole',
      'upsertUserAccount', 'createUserPasskeyAccount', 'createUserSetupLink',
      'removeUserAccount', 'assignUserAccountRoles'
    ]
  },
  /**
   * Administers the signing keys and nothing else.
   *
   * Present to make the absence of a `config:keys:read` visible: reading the registry sits in the
   * same allow-list as rotating it, because the registry is published for consumers to fetch and a
   * read permission would withhold nothing.
   */
  KeyAdministrator: {
    grants: [instanceGrant('config:keys:manage')],
    allowed: ['listUserSigningKeys', 'rotateUserSubordinateKey', 'revokeUserSubordinateKey']
  },
  /**
   * Administers the security policy and nothing else.
   *
   * Reading and writing sit in one allow-list, as they do for the keys, but for the opposite reason:
   * the registry is published so a read permission would withhold nothing, while this document is
   * private and a principal who could read the ceilings without changing them has no use for the
   * screen the permission exists to serve.
   *
   * **It holds nothing over the keys**, which is the point of the row: the policy says when
   * subordinate keys rotate, and a security administrator changing that interval still cannot rotate
   * or revoke one.
   */
  SecurityAdministrator: {
    grants: [instanceGrant('config:security:manage')],
    allowed: ['readUserSecurityPolicy', 'updateUserSecurityPolicy']
  },
  // WEBHOOKS.SETTINGS-4, ACCESS.CHECK-3
  WebhookAdministrator: {
    grants: [instanceGrant('config:webhooks:manage' as Permission)],
    allowed: ['readUserWebhookScreen', 'saveUserWebhookSettings', 'resendUserDelivery', 'deleteUserDelivery']
  },
  SuperAdmin: {
    grants: [{ permission: WILDCARD, resource: WILDCARD }],
    allowed: [...matrixOperations]
  }
}

export {
  BUCKET,
  COLLECTION,
  matrixOperations,
  rolesUnderTest
}

export type {
  RoleUnderTest
}
