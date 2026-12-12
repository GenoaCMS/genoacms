import type { AuthorizationConfig } from '@genoacms/config'

export const authorization: AuthorizationConfig = {
  // Authority, not seeding: what is declared here is immutable at runtime, and removed from the
  // instance when removed from here. At least one assignment is needed to administer a new site.
  roles: {
    Administrator: [{ permission: '*', resource: '*' }]
  },
  assignments: {
    // TODO: the principal key of your first administrator, <provider>:<subject>, the provider being
    // a key of authentication.providers and the subject as it issues it — never an email address.
    // This bootstraps the permission system.
    // '<provider>:<subject-from-your-authentication-provider>': ['Administrator']
  }
}
