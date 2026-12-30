import type { AuthorizationConfig } from '@genoacms/config'
import type { Permission } from '@genoacms/internal/authorization'

const SITE_BUILDER_PERMISSIONS: Permission[] = [
  'components:read', 'components:register', 'components:modify', 'components:code',
  'compositions:read', 'compositions:content_edit', 'compositions:structure_edit', 'compositions:publish', 'compositions:delete'
]

const SITE_MEDIA_PERMISSIONS: Permission[] = ['storage:bucket:read', 'storage:bucket:write']

const SITE_MEDIA_BUCKET = 'genoacms-public'

// Authority: immutable at runtime, merged when authorization is read rather than written into
// the manifests, and deleting one revokes what it granted. Each person is keyed
// <provider>:<subject>, the provider being a key of the config's authentication.providers.
export const authorizationFor = (adminProvider: string): AuthorizationConfig => ({
  roles: {
    Administrator: [{ permission: '*', resource: '*' }],
    'Site builder': [
      ...SITE_BUILDER_PERMISSIONS.map(permission => ({ permission, resource: '*' as const })),
      ...SITE_MEDIA_PERMISSIONS.map(permission => ({ permission, resource: { scope: 'bucket' as const, id: SITE_MEDIA_BUCKET } }))
    ]
  },
  assignments: {
    [`${adminProvider}:cc0Xb1senAPCfF7oKfErZjXSeT03`]: ['Administrator'],
    'agent:claude': ['Site builder']
  }
})
