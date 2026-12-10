import { describe, it, expect, vi, beforeEach } from 'vitest'
import { memory } from '#lib/script/testing/memoryStorage.js'
import { clearDeclarations } from '#lib/script/testing/host.js'
import { principal, type Parsed } from '#lib/script/testing/requests.js'

const database = vi.hoisted(() => ({ unavailable: false }))

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { withDeclarations } = await import('#lib/script/testing/host.js')
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  return { host: withDeclarations(host) }
})
vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).memoryProviders)
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)
vi.mock('#lib/script/database/database.server.js', () => ({
  getCollectionReferences: () => {
    if (database.unavailable) throw new Error('database/unavailable')
    return []
  },
  getCollectionReference: async () => { throw new Error('collection/not-found') }
}))

const { load } = await import('./+page.server')

const ROLES_PATH = '.genoacms/security/roles.json'
const AGENTS_PATH = '.genoacms/security/agents.json'
const administrator = principal(['config:roles:manage', 'config:users:manage'])

async function thrownBy (run: () => Promise<unknown>): Promise<Parsed> {
  try {
    await run()
    return undefined
  } catch (error) {
    return error
  }
}

beforeEach(() => {
  memory.clear()
  clearDeclarations()
  database.unavailable = false
  memory.set(ROLES_PATH, 'not json')
})

describe('opening the IAM screen', () => {
  it('ENF-3, ADM-1: /configuration/iam answers 503 for unreadable manifests even when agents or resources fail', async () => {
    const unreadable = { status: 503, body: { message: `manifest/not-json: ${ROLES_PATH}` } }

    memory.set(AGENTS_PATH, 'not json')
    expect(await thrownBy(async () => await load({ locals: { auth: administrator } } as never)), 'agents').toMatchObject(unreadable)

    memory.clear()
    memory.set(ROLES_PATH, 'not json')
    database.unavailable = true
    expect(await thrownBy(async () => await load({ locals: { auth: administrator } } as never)), 'resources').toMatchObject(unreadable)
  })
})
