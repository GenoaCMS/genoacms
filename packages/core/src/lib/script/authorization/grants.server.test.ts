import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { memory, refuseStorage } from '#lib/script/testing/memoryStorage.js'
import { declared, clearDeclarations } from '#lib/script/testing/host.js'
import { signingKey } from '#lib/script/testing/signingKeys.js'
import { sign } from '#lib/script/signing/envelope.js'
import type { JsonValue } from '#lib/script/signing/canonical.js'
import { serializeRolesManifest, serializeUsersManifest } from './manifests'
import type { Role } from './roles'

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { withDeclarations } = await import('#lib/script/testing/host.js')
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  return { host: withDeclarations(host) }
})
vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).spyableProviders)
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)
vi.mock('#lib/script/securityPolicy/policy.server.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('#lib/script/securityPolicy/policy.server.js')>(),
  ...(await import('#lib/script/testing/signingKeys.js')).testPolicyReaders
}))

const { getAuthContext } = await import('./grants.server')

const ROLES_PATH = '.genoacms/security/roles.json'
const USERS_PATH = '.genoacms/security/users.json'
const STORED = 'array:stored-1'
const DECLARED = 'array:declared-1'
const READER: Role = { name: 'Reader', grants: [{ permission: 'compositions:read', resource: '*' }] }

const signed = (type: 'genoacms.roles.v1' | 'genoacms.users.v1', payload: object): string =>
  JSON.stringify(sign(type, payload as JsonValue, signingKey))

beforeEach(() => {
  memory.clear()
  clearDeclarations()
  declared.roles.Declared = READER.grants
  declared.assignments[DECLARED] = ['Declared']
  memory.set(ROLES_PATH, signed('genoacms.roles.v1', serializeRolesManifest([READER])))
  memory.set(USERS_PATH, signed('genoacms.users.v1', serializeUsersManifest([{ subject: STORED, email: 'ada@example.com', roles: ['Reader'] }])))
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => { vi.restoreAllMocks() })

describe('the context of a principal', () => {
  it('ACCESS.RESOLUTION-3, ACCESS.CHECK-2: a known principal gets its grants, and an unknown one nothing', async () => {
    expect(await getAuthContext(STORED)).toMatchObject({ subject: STORED, grants: READER.grants })
    expect(await getAuthContext('array:stranger')).toBeUndefined()
  })

  it.each([ROLES_PATH, USERS_PATH])('ACCESS.CHECK-2, ACCESS.DECLARATION-3: while %s cannot be read, a stored account is unavailable and a declared one works', async (path) => {
    refuseStorage('getObject', path, 'storage/outage')

    expect(await getAuthContext(STORED)).toBe('unavailable')
    expect(await getAuthContext(DECLARED)).toMatchObject({ subject: DECLARED, grants: READER.grants })
  })

  it('ACCESS.CHECK-2, ACCESS.MANIFEST-3: the reading that rejects roles.json takes no stored account for an unknown one', async () => {
    memory.set(ROLES_PATH, '{"damaged":true}')

    expect(await getAuthContext(STORED)).toBe('unavailable')
    expect(await getAuthContext(STORED)).toMatchObject({ subject: STORED, grants: [] })
  })

  it('ACCESS.CHECK-2, ACCESS.MANIFEST-3: the reading that rejects users.json cannot tell, and the next one can', async () => {
    memory.set(USERS_PATH, '{"damaged":true}')

    expect(await getAuthContext(STORED)).toBe('unavailable')
    expect(await getAuthContext(STORED)).toBeUndefined()
  })
})
