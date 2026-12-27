import {
  defineConfig, storageProvider, databaseProvider, authenticationProvider,
  secretsProvider, deploymentTarget, loggingProvider, env
} from '@genoacms/config'
import type {} from '@genoacms/adapter-gcp/storage'
import type {} from '@genoacms/adapter-gcp/database'
import type {} from '@genoacms/adapter-gcp/logging'
import type {} from '@genoacms/adapter-secrets-env'
import type {} from '@genoacms/authentication-adapter-array'
import type {} from '@genoacms/e2e-authentication'
import type {} from '@genoacms/adapter-node'
import type { Permission } from '@genoacms/internal/authorization'
import { collections } from './collections.js'
import { security } from './security.js'
import { languages } from './languages.js'

/** End-to-end tests (`e2e/`): the test project's bucket through ADC, users from the environment of each server run. */
const projectId = process.env.GENOACMS_TEST_GCP_PROJECT ?? 'genoacms'
const bucket = process.env.GENOACMS_TEST_GCP_BUCKET ?? 'genoacms-tests'
const BUILDER_PERMISSIONS: Permission[] = [
  'components:read', 'components:register', 'components:modify', 'components:code',
  'compositions:read', 'compositions:content_edit', 'compositions:structure_edit', 'compositions:publish', 'compositions:delete'
]
const loggingProjectId = process.env.GENOACMS_E2E_LOGGING_PROJECT ?? projectId
const logName = process.env.GENOACMS_E2E_LOG_NAME ?? 'genoacms-e2e'
const secretsPath = process.env.GENOACMS_E2E_SECRETS ?? '.genoacms/e2e-secrets.env'

export default defineConfig({
  authentication: {
    cookieName: '__session',
    providers: {
      primary: authenticationProvider('@genoacms/authentication-adapter-array', { credentials: env('GENOACMS_E2E_PRIMARY_USERS') }),
      secondary: authenticationProvider('@genoacms/authentication-adapter-array', { credentials: env('GENOACMS_E2E_SECONDARY_USERS') }),
      stepped: authenticationProvider('@genoacms/e2e-authentication', { users: env('GENOACMS_E2E_STEPPED_USERS') }, { label: 'Stepped' })
    },
    agents: {
      'agent:e2e-builder': { label: 'End-to-end builder', token: env('GENOACMS_E2E_AGENT_TOKEN') }
    },
    passkeys: { origin: process.env.GENOACMS_E2E_ORIGIN ?? 'http://localhost:3000' }
  },
  secrets: {
    prefix: 'E2E',
    providers: { local: secretsProvider('@genoacms/adapter-secrets-env', { path: secretsPath }) }
  },
  storage: {
    providers: { gcs: storageProvider('@genoacms/adapter-gcp/storage', { projectId }) },
    buckets: { [bucket]: { provider: 'gcs' } },
    defaultBucket: bucket
  },
  database: {
    providers: { firestore: databaseProvider('@genoacms/adapter-gcp/database', { projectId, databaseId: '(default)' }) },
    databases: { firestore: { provider: 'firestore', collections } }
  },
  logging: {
    providers: { cloudLogging: loggingProvider('@genoacms/adapter-gcp/logging', { projectId: loggingProjectId, logName }) }
  },
  languages,
  webhooks: { budgetSeconds: 8 },
  deployment: { targets: { local: deploymentTarget('@genoacms/adapter-node', { origin: process.env.GENOACMS_E2E_ORIGIN }) } },
  authorization: {
    roles: {
      Administrator: [{ permission: '*', resource: '*' }],
      TestReader: [{ permission: 'db:collection:read', resource: { scope: 'collection', id: 'test' } }],
      StorageReader: [{ permission: 'storage:bucket:read', resource: { scope: 'bucket', id: bucket } }],
      Builder: BUILDER_PERMISSIONS.map(permission => ({ permission, resource: '*' })),
      CompositionEditor: [
        { permission: 'components:read', resource: '*' },
        { permission: 'compositions:read', resource: '*' },
        { permission: 'compositions:content_edit', resource: '*' },
        { permission: 'db:collection:read', resource: { scope: 'collection', id: 'authors' } }
      ]
    },
    // <provider>:<subject>: the same subject on another provider is another principal.
    assignments: {
      'primary:e2e-ada': ['Administrator'],
      'secondary:e2e-ada': ['Administrator'],
      'secondary:e2e-bob': ['Administrator'],
      'stepped:e2e-grace': ['Administrator'],
      'stepped:e2e-hedy': ['Administrator'],
      'passkey:e2e-ida': ['Administrator'],
      'primary:e2e-carol': ['TestReader'],
      'primary:e2e-dan': ['StorageReader'],
      'primary:e2e-erin': ['CompositionEditor'],
      'agent:e2e-builder': ['Builder']
    }
  },
  security
})
