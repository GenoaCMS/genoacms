import { describe, it, expect, vi, afterEach } from 'vitest'
import fc from 'fast-check'
import { HostError } from '@genoacms/config/host'
import { UnsupportedQueryError } from '@genoacms/contracts/database'
import { StorageAccessDeniedError } from '@genoacms/contracts/storage'
import { ConflictError } from '#lib/script/components/conflict.js'
import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'
import { captureConsole } from '#lib/script/testing/host.js'
import { handle, request, callTool, toolRegistry, type Tool } from '#lib/script/testing/mcp.js'
import { importModule, principal, type Parsed } from '#lib/script/testing/requests.js'
import corePackage from '../../../../package.json'

vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).memoryProviders)

const TOOLS = [
  'list_components', 'get_component', 'create_component', 'update_component', 'get_component_source', 'save_component_source', 'remove_component_target',
  'publish_component', 'delete_component', 'list_compositions', 'get_composition', 'create_composition', 'add_node', 'set_values', 'move_node',
  'remove_node', 'set_preview_url', 'set_webhook_urls', 'build_composition', 'delete_composition',
  'list_collections', 'get_collection', 'list_documents', 'get_document', 'create_document', 'update_document', 'delete_document',
  'list_buckets', 'list_directory', 'get_object', 'upload_object', 'move_object', 'delete_object', 'create_directory',
  'move_directory', 'delete_directory'
]

const agent = principal(['compositions:read'], 'agent:site-builder')
const nobody = principal([], 'agent:nobody')

function stubRegistry (handler: Tool['handler']): Tool[] {
  return [{
    name: 'echo',
    description: 'Echoes its text.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
    handler
  }]
}

type Service = 'storage service' | 'database' | 'secret store' | 'configuration'

interface FailureCase {
  name: string
  service?: Service
  failure: () => Error
  message: string
}

type CallingService = <T>(service: Service, call: () => Promise<T>) => Promise<T>

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

const ADVICE = 'A change may have been made all the same, so read the object again before you repeat it.'
const UNSUPPORTED_QUERY = 'database/unsupported-query: The database needs an index for this query.'
const ACCESS_DENIED = 'storage/access-denied: The storage service refused access. Ask an administrator to check the storage permissions.'
const UNVERIFIABLE = 'collection/unverifiable: The signature of the collection\'s definition could not be verified. An administrator has to sign it again.'
const UNSEARCHABLE = 'collection/unsearchable-field: The collection\'s definition marks a field that cannot be searched. A developer has to correct it.'
const DAMAGED_POLICY = 'security-policy/damaged: The security policy is damaged. An administrator has to rewrite it on /configuration/security.'
const MISCONFIGURED = 'tools/failed: A service of the CMS is misconfigured, or a secret it needs cannot be read. An administrator has to check the configuration.'
const SIGNING_UNUSABLE = 'tools/failed: The signing keys of the CMS cannot be used. An administrator has to check them.'
const unreachable = (service: Service): string => `tools/failed: The ${service} could not be reached. It may be a short outage. ${ADVICE}`
const STORAGE_FAILED = `tools/failed: The storage service did not complete the request. It may be unavailable or overloaded. ${ADVICE}`
const DATABASE_FAILED = `tools/failed: The database did not complete the request. It may be unavailable, or it may refuse the data or the query. ${ADVICE}`
const SECRET_STORE_FAILED = 'tools/failed: The secret store did not complete the request. It may be unavailable, or it may refuse access. An administrator has to check it.'
const UNEXPECTED = 'tools/failed: An unexpected error occurred. The server log holds the cause.'

const SERVICES: Service[] = ['storage service', 'database', 'secret store']
const NETWORK_CODES = [
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'EPIPE', 'EHOSTUNREACH', 'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT', 'UND_ERR_SOCKET'
]
const SIGNING_CODES = [
  'signing/current-key-unavailable', 'registry/current-missing', 'registry/unusable', 'registry/unusable-after-race',
  'registry/unreadable-after-write', 'root-key/seed-not-base64', 'root-key/seed-wrong-size',
  'subordinate-key/seed-not-base64', 'subordinate-key/seed-wrong-size', 'subordinate-key/seed-mismatch',
  'subordinate-key/id-collision', 'registry/key-file-conflict', 'registry-sequence/unreadable'
]
const REFUSAL_CODES = [
  'documents/unreadable-field', 'database/invalid-query', 'database/key-immutable',
  'database/unsupported-value'
]
const MESSAGE_CODES = ['collection/unverifiable', 'collection/unsearchable-field', 'security-policy/damaged']
const LISTED_CODES = [...REFUSAL_CODES, ...SIGNING_CODES, ...MESSAGE_CODES]
const UNLISTED_LOOKALIKES = [
  'storage/delete-failed', 'storage/access-denied', 'storage/exists', 'bucket/not-found', 'compositions/no-such-composition',
  'documents/invalid', 'database/unsupported-query', 'conflict/modified-since', 'secrets/missing', 'tools/failed'
]

const codeWord = fc.stringMatching(/^[a-z][a-z-]{0,11}$/)
const unlistedCode = fc.oneof(fc.tuple(codeWord, codeWord).map(words => words.join('/')), fc.constantFrom(...UNLISTED_LOOKALIKES))
  .filter(code => !LISTED_CODES.includes(code))

const networkError = (code: string): Error => Object.assign(new Error(`connect ${code}`), { code })
const timeoutError = (): Error => Object.assign(new Error('the call took too long'), { name: 'TimeoutError' })

const named = (name: string): Error => Object.assign(new Error('from another copy'), { name })

const bareCase = (message: string, name: string, failure: () => Error): FailureCase => ({ name, failure, message })
const serviceCase = (message: string, service: Service, name: string, failure: () => Error): FailureCase =>
  ({ name: `${service}: ${name}`, service, failure, message })

const signingCases = (): FailureCase[] => SIGNING_CODES.flatMap(code => [
  bareCase(SIGNING_UNUSABLE, code, () => new Error(code)),
  bareCase(SIGNING_UNUSABLE, `${code} with a detail`, () => new Error(`${code}: detail`))
])

const unreachableCases = (): FailureCase[] => SERVICES.flatMap(service => [
  serviceCase(unreachable(service), service, 'TimeoutError', timeoutError),
  ...NETWORK_CODES.map(code => serviceCase(unreachable(service), service, code, () => networkError(code))),
  serviceCase(unreachable(service), service, 'a caused network error', () => new Error('call failed', { cause: networkError('ECONNREFUSED') }))
])

const FAILURE_CASES: FailureCase[] = [
  bareCase(UNSUPPORTED_QUERY, 'a missing index', () => new UnsupportedQueryError('index on posts.title')),
  bareCase(ACCESS_DENIED, 'refused access', () => new StorageAccessDeniedError({ bucket: 'b', name: 'x' })),
  bareCase(UNVERIFIABLE, 'an unverifiable definition', () => new Error('collection/unverifiable: the definition of \'posts\' did not verify (unsigned)')),
  bareCase(UNSEARCHABLE, 'an unsearchable field', () => new Error('collection/unsearchable-field: posts.tags')),
  bareCase(DAMAGED_POLICY, 'a damaged policy', () => new Error('security-policy/damaged: not JSON')),
  serviceCase(MISCONFIGURED, 'configuration', 'a failed construction', () => new Error('invalid_grant')),
  serviceCase(MISCONFIGURED, 'configuration', 'an unreachable secret store', () => networkError('ECONNREFUSED')),
  bareCase(MISCONFIGURED, 'a host error', () => new HostError('secrets/missing', 'a secret is absent')),
  ...signingCases(),
  ...unreachableCases(),
  serviceCase(STORAGE_FAILED, 'storage service', 'any error', () => new Error('503 Backend Error')),
  serviceCase(DATABASE_FAILED, 'database', 'any error', () => new Error('duplicate key value')),
  serviceCase(SECRET_STORE_FAILED, 'secret store', 'any error', () => new Error('quota exceeded')),
  bareCase(UNEXPECTED, 'any other error', () => new Error('something broke')),
  bareCase(UNEXPECTED, 'a network error of no service', () => networkError('ECONNREFUSED'))
]

async function callingServiceOfCore (): Promise<CallingService> {
  return (await importModule('#lib/script/failingService.server.js')).callingService
}

const throwing = (failure: unknown) => async (): Promise<never> => { throw failure }

async function throwingFrom (service: Service | undefined, failure: Error): Promise<() => Promise<never>> {
  if (service === undefined) return throwing(failure)
  const callingService = await callingServiceOfCore()
  return async () => await callingService(service, throwing(failure))
}

const causingAnother = (thrower: () => Promise<never>) => async (): Promise<never> => {
  try {
    return await thrower()
  } catch (error) {
    throw new Error('outer failure', { cause: error })
  }
}

const outcomeOf = async (thrower: () => Promise<unknown>) => await callTool(agent, 'echo', { text: 'hi' }, stubRegistry(thrower))

function referenceAfter (message: string, text: string, label?: string): string {
  const prefix = `${message} Reference: `
  expect(text.slice(0, prefix.length), label).toBe(prefix)
  const errorId = text.slice(prefix.length)
  expect(errorId, label).toMatch(UUID)
  return errorId
}

async function expectAnswer (thrower: () => Promise<unknown>, message: string, label: string): Promise<string> {
  const outcome = await outcomeOf(thrower)
  expect(outcome.isError, label).toBe(true)
  return referenceAfter(message, outcome.text, label)
}

afterEach(() => { vi.restoreAllMocks() })

describe('the MCP protocol', () => {
  it('AGENT.ENDPOINT-1: initialize names genoacms and the tools capability, at 2025-06-18', async () => {
    for (const asked of ['2025-06-18', '2024-11-05']) {
      const response = await request('initialize', { protocolVersion: asked, capabilities: {}, clientInfo: { name: 'test', version: '1' } }, agent, stubRegistry(async () => ({})))
      expect(response.result).toEqual({
        protocolVersion: '2025-06-18',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'genoacms', version: corePackage.version }
      })
    }
  })

  it('AGENT.ENDPOINT-1: ping answers {}, a notification has no response, an unknown method -32601', async () => {
    const registry = stubRegistry(async () => ({}))

    expect(await handle({ jsonrpc: '2.0', id: 7, method: 'ping' }, agent, registry)).toEqual({ jsonrpc: '2.0', id: 7, result: {} })
    expect(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }, agent, registry)).toBeUndefined()
    for (const method of ['resources/list', 'prompts/list', 'sampling/createMessage']) {
      const response = await handle({ jsonrpc: '2.0', id: 'x', method }, agent, registry)
      expect(response).toMatchObject({ jsonrpc: '2.0', id: 'x', error: { code: -32601 } })
    }
  })

  it('AGENT.ENDPOINT-4: tools/list lists every tool with its input schema, whatever the grants', async () => {
    const response = await request('tools/list', {}, nobody, await toolRegistry())

    const tools = response.result.tools as Array<{ name: string, description: string, inputSchema: Parsed }>
    expect(tools.map(tool => tool.name).sort()).toEqual([...TOOLS].sort())
    for (const tool of tools) {
      expect(typeof tool.description, tool.name).toBe('string')
      expect(tool.inputSchema, tool.name).toMatchObject({ type: 'object', additionalProperties: false })
    }
  })

  it('AGENT.ENDPOINT-4: arguments not matching the schema are a tool error, an unknown tool -32602', async () => {
    const handler = vi.fn(async () => ({}))
    const registry = stubRegistry(handler)

    for (const args of [{ text: 5 }, {}, { text: 'a', extra: true }]) {
      const outcome = await callTool(agent, 'echo', args, registry)
      expect(outcome.isError, JSON.stringify(args)).toBe(true)
      expect(outcome.text.startsWith('tools/invalid-arguments: '), outcome.text).toBe(true)
    }
    expect(handler).not.toHaveBeenCalled()

    const unknown = await request('tools/call', { name: 'no_such_tool', arguments: {} }, agent, registry)
    expect(unknown.error?.code).toBe(-32602)
  })

  it('AGENT.ENDPOINT-4, AGENT.F-8: a refusal keeps its text, any other failure answers a reference', async () => {
    const lines = captureConsole()

    const succeeded = await request('tools/call', { name: 'echo', arguments: { text: 'hi' } }, agent,
      stubRegistry(async (context, args) => ({ echoed: args.text, subject: context.subject })))
    expect(succeeded.result.isError ?? false).toBe(false)
    expect(succeeded.result.structuredContent).toEqual({ echoed: 'hi', subject: 'agent:site-builder' })
    expect(succeeded.result.content).toHaveLength(1)
    expect(succeeded.result.content[0].type).toBe('text')
    expect(JSON.parse(succeeded.result.content[0].text)).toEqual({ echoed: 'hi', subject: 'agent:site-builder' })

    const denial = new PermissionDeniedError('agent:site-builder', 'compositions:structure_edit')
    const refused = await request('tools/call', { name: 'echo', arguments: { text: 'hi' } }, agent, stubRegistry(async () => { throw denial }))
    expect(refused.result.isError).toBe(true)
    expect(refused.result.content).toEqual([{ type: 'text', text: denial.message }])
    expect(denial.message.startsWith('permission-denied:')).toBe(true)

    await expectAnswer(throwing(new TypeError('the disk caught fire')), UNEXPECTED, 'a TypeError')
    expect(lines.some(line => line.includes('the disk caught fire'))).toBe(true)
  })

  it('AGENT.ENDPOINT-4, AGENT.F-9: the form of a message makes no refusal', async () => {
    captureConsole()

    for (const message of ['storage/delete-failed: b/x: AccessDenied', 'database/invalid-queryX: y']) {
      await expectAnswer(throwing(new Error(message)), UNEXPECTED, message)
    }
  })

  it('AGENT.ENDPOINT-4: no undeclared message reaches the agent', async () => {
    captureConsole()

    await fc.assert(fc.asyncProperty(unlistedCode, fc.string({ unit: 'binary' }), async (code, detail) => {
      await expectAnswer(throwing(new Error(`${code}: ${detail}`)), UNEXPECTED, code)
    }))
  })

  it('AGENT.ENDPOINT-4: each kind of failure points to its likely cause', async () => {
    captureConsole()

    for (const { name, service, failure, message } of FAILURE_CASES) {
      await expectAnswer(await throwingFrom(service, failure()), message, `${name}, bare`)
      await expectAnswer(causingAnother(await throwingFrom(service, failure())), message, `${name}, as a cause`)
    }
  })

  it('AGENT.ENDPOINT-4, AGENT.F-9: a hint holds nothing the error said', async () => {
    const lines = captureConsole()
    const secretMissing = new HostError('secrets/missing', 'db.password points at \'db-password\'')
    const refusedConnection = Object.assign(new Error('connect ECONNREFUSED 10.0.0.5:5432'), { code: 'ECONNREFUSED' })

    const misconfigured = await outcomeOf(throwing(secretMissing))
    const unreached = await outcomeOf(await throwingFrom('database', refusedConnection))

    referenceAfter(MISCONFIGURED, misconfigured.text)
    referenceAfter(unreachable('database'), unreached.text)
    expect(misconfigured.text).not.toContain('db-password')
    expect(unreached.text).not.toContain('10.0.0.5')
    expect(lines.join('\n')).toContain('db-password')
    expect(lines.join('\n')).toContain('10.0.0.5')
  })

  it('AGENT.ENDPOINT-4: the more precise row wins', async () => {
    captureConsole()
    const denied = new StorageAccessDeniedError({ bucket: 'b', name: 'x' }, { cause: networkError('ETIMEDOUT') })
    const slowSecret = new HostError('provider/secret-unavailable', 'no answer', { cause: timeoutError() })

    await expectAnswer(await throwingFrom('storage service', denied), ACCESS_DENIED, 'refused access')
    const unusableRegistry = new Error('registry/unusable: no seed', { cause: slowSecret })
    const unverifiable = new Error('collection/unverifiable: the definition of \'posts\' did not verify (unsigned)')

    await expectAnswer(await throwingFrom('secret store', slowSecret), MISCONFIGURED, 'a host error')
    await expectAnswer(throwing(unusableRegistry), MISCONFIGURED, 'a signing error caused by a host error')
    await expectAnswer(await throwingFrom('storage service', unverifiable), UNVERIFIABLE, 'a damaged definition')
  })

  it('AGENT.ENDPOINT-4: a contract\'s error is recognised by its name', async () => {
    captureConsole()

    await expectAnswer(throwing(named('UnsupportedQueryError')), UNSUPPORTED_QUERY, 'a missing index')
    await expectAnswer(throwing(named('StorageAccessDeniedError')), ACCESS_DENIED, 'refused access')
  })

  it('AGENT.ENDPOINT-4: a longer signing code is none', async () => {
    captureConsole()

    await expectAnswer(throwing(new Error('registry/unusable-extra: x')), UNEXPECTED, 'a longer code')
  })

  it('AGENT.ENDPOINT-4, AGENT.F-12: a damaged policy never quotes its mark', async () => {
    const lines = captureConsole()

    const outcome = await outcomeOf(throwing(new Error('security-policy/damaged: policy-sequence/unreadable: NAME is \'VALUE\'')))

    referenceAfter(DAMAGED_POLICY, outcome.text)
    expect(outcome.text).not.toMatch(/NAME|VALUE/)
    expect(lines.join('\n')).toContain('NAME is \'VALUE\'')
  })

  it('AGENT.ENDPOINT-4: refused storage access has a message of its own', async () => {
    captureConsole()
    const denied = () => new StorageAccessDeniedError({ bucket: 'b', name: 'x' })

    for (const thrower of [throwing(denied()), causingAnother(throwing(denied()))]) {
      const outcome = await outcomeOf(thrower)

      referenceAfter(ACCESS_DENIED, outcome.text)
      expect(outcome.text).not.toContain('b/x')
    }
  })

  it('AGENT.ENDPOINT-4, AGENT.F-8: the log holds the whole error under the reference', async () => {
    const lines = captureConsole()
    const cause = new RangeError('the inner valve stuck')
    const failure = new Error('the pump stopped', { cause })

    const errorId = await expectAnswer(throwing(failure), UNEXPECTED, 'the pump')

    const log = lines.join('\n')
    const announced = `[genoacms:mcp] [${errorId}] echo failed`
    const tagged = `[genoacms:error] [${errorId}]`
    expect(log).toContain(announced)
    expect(log).toContain(tagged)
    expect(log.indexOf(announced)).toBeLessThan(log.indexOf(tagged))
    expect(log).toContain('the pump stopped')
    expect(log).toContain('the inner valve stuck')
    expect(log).toContain(failure.stack)
    expect(log).toContain(cause.stack)
  })

  it('AGENT.ENDPOINT-4: each failure has its own reference', async () => {
    captureConsole()
    const failing = throwing(new Error('always'))

    const first = await expectAnswer(failing, UNEXPECTED, 'first call')
    const second = await expectAnswer(failing, UNEXPECTED, 'second call')

    expect(second).not.toBe(first)
  })

  it('AGENT.ENDPOINT-4: a thrown value that is no error answers a reference', async () => {
    const lines = captureConsole()

    const outcome = await outcomeOf(throwing('boom'))

    referenceAfter(UNEXPECTED, outcome.text)
    expect(outcome.text).not.toContain('boom')
    expect(lines.join('\n')).toContain('boom')
  })

  it('AGENT.ENDPOINT-4: a refusal is not logged as a failure', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})

    const outcome = await outcomeOf(throwing(new ConflictError('composition home', '12')))

    expect(outcome).toMatchObject({ isError: true, text: 'conflict/modified-since: composition home has changed since version 12; read it again.' })
    expect(logged).not.toHaveBeenCalled()
  })
})
