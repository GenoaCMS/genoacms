import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { memory, refuseStorage } from '#lib/script/testing/memoryStorage.js'
import type { LogRecord } from '@genoacms/contracts/logging'
import { declared, declareAgent, clearDeclarations, captureConsole, setLoggingAdapter, clearLoggingAdapter } from '#lib/script/testing/host.js'
import { callEndpoint, endpointEvent } from '#lib/script/testing/mcp.js'
import { importModule, principal } from '#lib/script/testing/requests.js'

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

const TOKEN = 'declared-token-of-the-site-builder-0123456789'
const WRONG = 'gat_this-token-was-never-issued-to-any-agent-00'

const initialize = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } }
const ROLELESS_TOKEN = 'declared-token-of-an-agent-without-roles-0123'

const listCompositions = { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'list_compositions', arguments: {} } }
const listTools = { jsonrpc: '2.0', id: 2, method: 'tools/list' }
const initialized = { jsonrpc: '2.0', method: 'notifications/initialized' }

async function expectUnauthorized (response: Response): Promise<void> {
  expect(response.status).toBe(401)
  expect(response.headers.get('www-authenticate')).toBe('Bearer realm="genoacms"')
  const body = await response.text()
  expect(body.includes('jsonrpc')).toBe(false)
}

interface ListedTool { name: string, inputSchema: unknown }

const propertyNames = (schema: unknown): string[] => typeof schema !== 'object' || schema === null
  ? []
  : Object.entries(schema).flatMap(([key, value]) =>
    [...(key === 'properties' ? Object.keys(value as object) : []), ...propertyNames(value)])

beforeEach(() => {
  memory.clear()
  clearDeclarations()
  declared.roles['Composition builder'] = [{ permission: 'compositions:read', resource: '*' }]
  declareAgent('agent:site-builder', TOKEN, ['Composition builder'])
  declareAgent('agent:roleless', ROLELESS_TOKEN, [])
})

afterEach(() => {
  clearLoggingAdapter()
  vi.restoreAllMocks()
})

describe('the MCP endpoint', () => {
  it('AGENT.ENDPOINT-2: no header, a wrong token and a cookie alone each answer 401 with WWW-Authenticate', async () => {
    await expectUnauthorized(await callEndpoint({ body: initialize }))
    await expectUnauthorized(await callEndpoint({ token: WRONG, body: initialize }))
    await expectUnauthorized(await callEndpoint({ cookie: `__session=${TOKEN}`, body: initialize }))
    await expectUnauthorized(await callEndpoint({ authorization: `Basic ${TOKEN}`, body: initialize }))

    expect((await callEndpoint({ token: TOKEN, body: initialize })).status).toBe(200)
  })

  it('AGENT.ENDPOINT-1: GET and DELETE answer 405; a notification 202; never Mcp-Session-Id', async () => {
    const responses: Response[] = []
    const call = async (...args: Parameters<typeof callEndpoint>): Promise<Response> => {
      const response = await callEndpoint(...args)
      responses.push(response)
      return response
    }

    expect((await call({ method: 'GET', token: TOKEN })).status).toBe(405)
    expect((await call({ method: 'DELETE', token: TOKEN })).status).toBe(405)

    const notification = await call({ token: TOKEN, body: initialized })
    expect(notification.status).toBe(202)
    expect(await notification.text()).toBe('')

    const answered = await call({ token: TOKEN, body: initialize })
    expect(answered.status).toBe(200)
    expect(answered.headers.get('content-type')).toMatch(/^application\/json/)
    expect(await answered.json()).toMatchObject({ jsonrpc: '2.0', id: 1, result: { serverInfo: { name: 'genoacms' } } })

    for (const response of responses) expect(response.headers.has('mcp-session-id')).toBe(false)
  })

  it('AGENT.ENDPOINT-2: no log line holds the token', async () => {
    const lines = captureConsole()

    await expectUnauthorized(await callEndpoint({ token: WRONG, body: initialize }))
    const admitted = await callEndpoint({ token: TOKEN, body: listTools })
    expect(admitted.status).toBe(200)
    await callEndpoint({ token: TOKEN, body: { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_composition', arguments: { name: 'absent' } } } })

    for (const line of lines) {
      expect(line).not.toContain(TOKEN)
      expect(line).not.toContain(WRONG)
    }
  })

  it.each(['roles.json', 'users.json'])('AGENT.ACCOUNT-6, ACCESS.DECLARATION-3: while %s cannot be read, a stored agent is answered 503 and no denial is recorded', async (manifest) => {
    const records: LogRecord[] = []
    captureConsole()
    const { createAgent } = await importModule('#lib/script/agents/administration.server.js')
    const { token } = await createAgent(principal(['config:users:manage', 'config:roles:manage']), { name: 'writer', label: 'W', roles: ['Composition builder'] })
    expect((await callEndpoint({ token, body: listTools })).status).toBe(200)
    setLoggingAdapter({ write: async (record) => { records.push(record) } })
    refuseStorage('getObject', `.genoacms/security/${manifest}`, 'storage/outage')

    for (const body of [listCompositions, listTools, initialize, initialized, '{', [listTools]]) {
      const refused = await callEndpoint({ token, body })
      expect(refused.status, JSON.stringify(body)).toBe(503)
      expect(await refused.text()).toBe('')
    }

    expect(records).toEqual([])
    const declaredAnswer = await callEndpoint({ token: TOKEN, body: listCompositions })
    expect(await declaredAnswer.json()).toMatchObject({ result: { structuredContent: expect.any(Object) } })
  })

  it('AGENT.TOOL-8, AGENT.TOOL-9, AGENT.TOOL-15: the tools name compositions, and none names a page', async () => {
    const response = await callEndpoint({ token: TOKEN, body: listTools })
    const { result } = await response.json() as { result: { tools: ListedTool[] } }
    const names = result.tools.map(tool => tool.name)
    const arguments_ = result.tools.flatMap(tool => propertyNames(tool.inputSchema))

    expect(names).toEqual(expect.arrayContaining(
      ['list_compositions', 'get_composition', 'create_composition', 'build_composition', 'delete_composition']
    ))
    expect([...names, ...arguments_].filter(name => /page/i.test(name) && name !== 'pageToken')).toEqual([])
  })

  it('AGENT.ACCOUNT-6: an agent without roles is answered, and denied what it asks for', async () => {
    expect((await callEndpoint({ token: ROLELESS_TOKEN, body: listTools })).status).toBe(200)
    expect(await (await callEndpoint({ token: ROLELESS_TOKEN, body: listCompositions })).json()).toMatchObject({ result: { isError: true } })
  })

  it('ACTIVITY.RECORD-6: an MCP call records the request\'s address', async () => {
    const records: LogRecord[] = []
    setLoggingAdapter({ write: async (record) => { records.push(record) } })
    const route = await importModule('/src/routes/mcp/+server')
    const event = { ...endpointEvent({ token: TOKEN, body: { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'create_composition', arguments: { name: 'about', component: 'x' } } } }), getClientAddress: () => '203.0.113.7' }

    await route.POST(event)

    expect(records.map(record => (record.payload as { payload: { actor: { address: string } } }).payload.actor.address)).toEqual(['203.0.113.7'])
  })
})
