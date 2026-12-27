import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createHash } from 'node:crypto'
import { memory } from '#lib/script/testing/memoryStorage.js'
import { declared, declareAgent, clearDeclarations, captureConsole } from '#lib/script/testing/host.js'
import { importModule, principal } from '#lib/script/testing/requests.js'
import { sign } from '#lib/script/signing/envelope.js'
import { signingKey } from '#lib/script/testing/signingKeys.js'

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { withDeclarations } = await import('#lib/script/testing/host.js')
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  return { host: withDeclarations(host) }
})
vi.mock('#lib/script/storage/providers.server.js', async () => {
  const { memoryProviders } = await import('#lib/script/testing/memoryStorage.js')
  return { ...memoryProviders, getObject: async (reference: Parameters<typeof memoryProviders.getObject>[0]) => await memoryProviders.getObject(reference) }
})
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)
vi.mock('#lib/script/securityPolicy/policy.server.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('#lib/script/securityPolicy/policy.server.js')>(),
  ...(await import('#lib/script/testing/signingKeys.js')).testPolicyReaders
}))

const AGENTS_PATH = '.genoacms/security/agents.json'
const REJECTED_DIRECTORY = '.genoacms/security/rejected/'
const DECLARED_TOKEN = 'declared-token-of-the-e2e-builder-0123456789'

const administration = async () => await importModule('#lib/script/agents/administration.server.js')
const authentication = async () => await importModule('#lib/script/agents/authenticate.server.js')

beforeEach(() => {
  memory.clear()
  clearDeclarations()
  declared.roles.Builder = [{ permission: 'compositions:read', resource: '*' }]
  declareAgent('agent:e2e-builder', DECLARED_TOKEN, ['Builder'])
})

describe('the agents manifest', () => {
  it('ACCESS.MANIFEST-2: readStoredAgentsForAdministration returns empty only on ObjectNotFoundError and propagates outages', async () => {
    const { readStoredAgentsForAdministration } = await importModule('#lib/script/agents/manifest.server.js')
    const { memoryProviders } = await import('#lib/script/testing/memoryStorage.js')

    expect(await readStoredAgentsForAdministration()).toEqual({ agents: [] })

    const outage = vi.spyOn(memoryProviders, 'getObject').mockRejectedValue(new Error('network unreachable'))
    try {
      await expect(readStoredAgentsForAdministration()).rejects.toThrow('network unreachable')
    } finally {
      outage.mockRestore()
    }
  })

  const failReading = async (): Promise<void> => {
    const { memoryProviders } = await import('#lib/script/testing/memoryStorage.js')
    vi.spyOn(memoryProviders, 'getObject').mockRejectedValue(new Error('storage unreachable'))
  }

  it.each([
    { name: 'cannot be read', text: '{}', reason: 'manifest/unreadable', arrange: failReading },
    { name: 'no JSON', text: 'not json', reason: 'manifest/not-json', arrange: undefined },
    { name: 'not signed', text: JSON.stringify({ agents: {} }), reason: 'manifest/unverified', arrange: undefined },
    { name: 'an invalid payload', text: JSON.stringify(sign('genoacms.agents.v1', { agents: 'none' }, signingKey)), reason: 'manifest/invalid', arrange: undefined }
  ])('ACCESS.CHANGE-1, AGENT.ACCOUNT-2: stored agents that cannot be read are refused, and the reason logged: $name', async ({ text, reason, arrange }) => {
    const { readStoredAgentsForAdministration } = await importModule('#lib/script/agents/manifest.server.js')
    memory.set(AGENTS_PATH, text)
    await arrange?.()
    const lines = captureConsole()
    try {
      const refusal = await readStoredAgentsForAdministration().then(() => undefined, (error: Error) => error.message)

      expect(refusal?.startsWith(`${reason}: ${AGENTS_PATH}`), refusal).toBe(true)
      expect(lines).toHaveLength(1)
      expect(lines[0]).toContain(`${reason}: ${AGENTS_PATH}`)
      if (arrange === undefined) expect(lines[0]).toContain(refusal)
      else expect(lines[0]).toContain('storage unreachable')
      expect(memory.text(AGENTS_PATH)).toBe(text)
    } finally {
      vi.restoreAllMocks()
    }
  })

  it('AGENT.ACCOUNT-2: the agents manifest round-trips, signed, and a tampered one is not trusted', async () => {
    captureConsole()
    const { createAgent } = await administration()
    const { agentForToken } = await authentication()
    const created = await createAgent(principal(['config:users:manage', 'config:roles:manage']), { name: 'writer', label: 'W', roles: ['Builder'] })
    expect(memory.json(AGENTS_PATH)).toMatchObject({ type: 'genoacms.agents.v1' })
    expect(await agentForToken(created.token)).toBe('agent:writer')

    const forged = 'gat_forged-token-that-nobody-issued-000000000'
    const tampered = memory.json(AGENTS_PATH)
    tampered.payload.agents['agent:writer'].tokenHash = createHash('sha256').update(forged, 'utf8').digest('hex')
    memory.set(AGENTS_PATH, JSON.stringify(tampered))

    expect(await agentForToken(forged)).toBeUndefined()
    expect(await agentForToken(created.token)).toBeUndefined()
    expect(memory.names().some(name => name.startsWith(REJECTED_DIRECTORY))).toBe(true)
    expect(await agentForToken(DECLARED_TOKEN)).toBe('agent:e2e-builder')
  })
})
