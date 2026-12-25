import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import procedure from './procedure.js'

const calls: string[] = []
const functionExists = { value: false }
const SERVICE = 'projects/p/locations/r/services/genoacms-service'
const deployedFunction = { url: 'https://fn.example', serviceConfig: { service: SERVICE } }
const operation = (result: () => Promise<unknown[]> = async () => [deployedFunction]) => ({ promise: result })
const notFound = Object.assign(new Error('not found'), { code: 5 })
const client = {
  locationPath: (project: string, region: string) => `projects/${project}/locations/${region}`,
  functionPath: (project: string, region: string, name: string) => `projects/${project}/locations/${region}/functions/${name}`,
  generateUploadUrl: vi.fn(async () => { calls.push('generateUploadUrl'); return [{ uploadUrl: 'https://upload.example', storageSource: { bucket: 'b', object: 'o' } }] }),
  getFunction: vi.fn(async () => { calls.push('getFunction'); if (!functionExists.value) throw notFound }),
  createFunction: vi.fn(async () => { calls.push('createFunction'); return [operation()] }),
  updateFunction: vi.fn(async () => { calls.push('updateFunction'); return [operation()] })
}
const clientOptions: unknown[] = []
vi.mock('@google-cloud/functions', () => ({ v2: { FunctionServiceClient: vi.fn(function (options: unknown) { clientOptions.push(options); return client }) } }))

const CLOUD_RUN = 'https://run.googleapis.com/v2/'
interface IamRequest { url: string, method: string, headers: Headers, policy?: any }
const iamRequests: IamRequest[] = []
const iam: { policy: unknown, failure?: { method: string, response: () => Response } } = { policy: {} }
const authOptions: unknown[] = []
vi.mock('google-auth-library', () => ({
  GoogleAuth: class {
    constructor (options: unknown) { authOptions.push(options) }
    async getAccessToken (): Promise<string> { return 'operator-token' }
  }
}))

function answerIam (url: string, init: { method?: string, headers?: HeadersInit, body?: string }): Response {
  const method = url.includes(':setIamPolicy') ? 'setIamPolicy' : 'getIamPolicy'
  const policy = init.body === undefined ? undefined : JSON.parse(init.body).policy
  iamRequests.push({ url, method: init.method ?? 'GET', headers: new Headers(init.headers), policy })
  if (iam.failure?.method === method) return iam.failure.response()
  return Response.json(method === 'getIamPolicy' ? iam.policy : policy)
}

async function consumeUploadBody (body: AsyncIterable<unknown>): Promise<void> {
  for await (const _chunk of body) continue
}

const roots: string[] = []
const uploads: Array<{ url: string, method: string, headers: Headers }> = []
beforeEach(() => {
  calls.length = 0
  vi.spyOn(console, 'info').mockImplementation(() => {})
  uploads.length = 0
  iamRequests.length = 0
  authOptions.length = 0
  iam.policy = { etag: 'ACAB' }
  iam.failure = undefined
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: { method: string, body: any, headers?: HeadersInit }) => {
    if (url.startsWith(CLOUD_RUN)) return answerIam(url, init)
    await consumeUploadBody(init.body)
    calls.push(`${init.method} ${url}`)
    uploads.push({ url, method: init.method, headers: new Headers(init.headers) })
    return new Response(null)
  }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  while (roots.length > 0) rmSync(roots.pop() as string, { recursive: true, force: true })
})

function context () {
  const root = mkdtempSync(join(tmpdir(), 'genoa-gcp-deploy-'))
  roots.push(root)
  const buildDir = join(root, '.genoacms', 'build')
  const workDir = join(root, '.genoacms', 'deploy', 'gcp')
  mkdirSync(buildDir, { recursive: true })
  mkdirSync(workDir, { recursive: true })
  writeFileSync(join(buildDir, 'index.js'), '\n')
  writeFileSync(join(buildDir, 'package.json'), '{"name":"genoacms-runtime"}')
  return { projectRoot: root, buildDir, workDir, target: 'gcp' }
}

describe('the GCP deploy procedure', () => {
  it('GCP.DEPLOYMENT-5, GCP.DEPLOYMENT-8, GCP.DEPLOYMENT-9: uploads the archive, then creates a function that does not exist yet, named genoacms by default', async () => {
    functionExists.value = false
    const cwd = vi.spyOn(process, 'cwd')
    await procedure({ projectId: 'p', region: 'europe-west3' }, context())
    expect(calls).toEqual(['generateUploadUrl', 'PUT https://upload.example', 'getFunction', 'createFunction'])
    expect(client.createFunction).toHaveBeenLastCalledWith(expect.objectContaining({ functionId: 'genoacms', parent: 'projects/p/locations/europe-west3' }))
    expect(cwd).not.toHaveBeenCalled()
  })

  it('GCP.DEPLOYMENT-9: updates a function that exists', async () => {
    functionExists.value = true
    await procedure({ projectId: 'p', region: 'r', functionName: 'cms' }, context())
    expect(calls.at(-1)).toBe('updateFunction')
    expect(client.updateFunction).toHaveBeenLastCalledWith(expect.objectContaining({ functionId: 'cms' }))
  })

  it('GCP.DEPLOYMENT-8: stops when the upload is refused, before touching the function', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: { body: AsyncIterable<unknown> }) => {
      await consumeUploadBody(init.body)
      return new Response(null, { status: 403, statusText: 'Forbidden' })
    }))
    await expect(procedure({ projectId: 'p', region: 'r' }, context())).rejects.toThrow(/^deploy\/upload-failed: 403 Forbidden/)
    expect(client.createFunction).not.toHaveBeenCalled()
  })

  it('GCP.DEPLOYMENT-9: propagates a lookup error other than NOT_FOUND instead of creating', async () => {
    const denied = Object.assign(new Error('permission denied'), { code: 7 })
    client.getFunction.mockRejectedValueOnce(denied)
    await expect(procedure({ projectId: 'p', region: 'r' }, context())).rejects.toBe(denied)
    expect(client.createFunction).not.toHaveBeenCalled()
    expect(client.updateFunction).not.toHaveBeenCalled()
  })

  it('GCP.DEPLOYMENT-11: fails when the platform fails to build the function', async () => {
    functionExists.value = false
    client.createFunction.mockResolvedValueOnce([operation(async () => { throw new Error('Build failed: npm ERR! 404') })])
    await expect(procedure({ projectId: 'p', region: 'r' }, context())).rejects.toThrow(/^deploy\/function-failed: Build failed: npm ERR! 404/)
  })

  it('GCP.DEPLOYMENT-12: prints the function URL once the platform is done', async () => {
    functionExists.value = false
    await procedure({ projectId: 'p', region: 'r' }, context())
    expect(console.info).toHaveBeenCalledWith('Function URL: https://fn.example')
  })

  it('GCP.DEPLOYMENT-10: builds on nodejs24 and runs as the configured service account', async () => {
    functionExists.value = false
    await procedure({ projectId: 'p', region: 'r', serviceAccount: 'cms@p.iam.gserviceaccount.com' }, context())
    expect(client.createFunction).toHaveBeenLastCalledWith(expect.objectContaining({
      function: expect.objectContaining({
        buildConfig: expect.objectContaining({ runtime: 'nodejs24' }),
        serviceConfig: expect.objectContaining({ serviceAccountEmail: 'cms@p.iam.gserviceaccount.com' })
      })
    }))
  })

  it("GCP.DEPLOYMENT-13: uses the target's credentials for the Functions client, and ADC without them", async () => {
    functionExists.value = true
    clientOptions.length = 0
    await procedure({ projectId: 'p', region: 'r', credentials: { client_email: 'op' } as any }, context())
    await procedure({ projectId: 'p', region: 'r' }, context())
    expect(clientOptions).toEqual([{ credentials: { client_email: 'op' } }, {}])
  })

  it('GCP.DEPLOYMENT-8: uploads to the location with the zip content type, and requires a storage source', async () => {
    functionExists.value = false
    await procedure({ projectId: 'p', region: 'europe-west3' }, context())
    expect(client.generateUploadUrl).toHaveBeenLastCalledWith(expect.objectContaining({ parent: 'projects/p/locations/europe-west3' }))
    expect(uploads).toHaveLength(1)
    expect(uploads[0].url).toBe('https://upload.example')
    expect(uploads[0].method).toBe('PUT')
    expect(uploads[0].headers.get('content-type')).toBe('application/zip')
    for (const answer of [{ uploadUrl: 'https://upload.example' }, { storageSource: { bucket: 'b', object: 'o' } }]) {
      calls.length = 0
      client.generateUploadUrl.mockResolvedValueOnce([answer] as any)
      await expect(procedure({ projectId: 'p', region: 'r' }, context())).rejects.toThrow('Upload URL not found')
      expect(calls.filter(call => call !== 'generateUploadUrl')).toEqual([])
    }
  })

  it('GCP.DEPLOYMENT-10: sends no update mask and no unset setting', async () => {
    const unsetKeys = ['availableMemory', 'timeoutSeconds', 'serviceAccountEmail']
    const request = (mock: typeof client.createFunction) => (mock.mock.calls.at(-1) as unknown as [Record<string, any>])[0]
    functionExists.value = true
    await procedure({ projectId: 'p', region: 'r' }, context())
    const update = request(client.updateFunction)
    expect(update).not.toHaveProperty('updateMask')
    expect(Object.keys(update).sort()).toEqual(['function', 'functionId', 'parent'])
    for (const key of unsetKeys) expect(update.function.serviceConfig).not.toHaveProperty(key)
    functionExists.value = false
    await procedure({ projectId: 'p', region: 'r' }, context())
    const create = request(client.createFunction)
    expect(create).not.toHaveProperty('updateMask')
    for (const key of unsetKeys) expect(create.function.serviceConfig).not.toHaveProperty(key)
    expect(create).toEqual({
      functionId: 'genoacms',
      parent: 'projects/p/locations/r',
      function: {
        name: 'projects/p/locations/r/functions/genoacms',
        buildConfig: { entryPoint: 'genoacms', runtime: 'nodejs24', source: { storageSource: { bucket: 'b', object: 'o' } } },
        serviceConfig: { minInstanceCount: 0, maxInstanceCount: 1, ingressSettings: 1, environmentVariables: expect.objectContaining({ NODE_ENV: 'production' }) }
      }
    })
  })

  it('GCP.DEPLOYMENT-10: the request carries exactly the environment of GCP.DEPLOYMENT-10 and GCP.DEPLOYMENT-14', async () => {
    const environment = async (settings: Record<string, unknown>): Promise<unknown> => {
      await procedure({ projectId: 'p', region: 'r', ...settings }, context())
      return (client.createFunction.mock.calls.at(-1) as unknown as [Record<string, any>])[0].function.serviceConfig.environmentVariables
    }
    functionExists.value = false
    expect(await environment({})).toEqual({ NODE_ENV: 'production', IGNORED_ROUTES: '' })
    expect(await environment({ origin: 'https://cms.example.com', xffDepth: 2 }))
      .toEqual({ NODE_ENV: 'production', IGNORED_ROUTES: '', XFF_DEPTH: '2' })
  })

  it('GCP.DEPLOYMENT-11: keeps the operation\'s error as cause', async () => {
    functionExists.value = false
    const failure = new Error('Build failed: npm ERR! 404')
    client.createFunction.mockResolvedValueOnce([operation(async () => { throw failure })])
    const error = await procedure({ projectId: 'p', region: 'r' }, context()).then(() => undefined, (rejection: unknown) => rejection)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe('deploy/function-failed: Build failed: npm ERR! 404')
    expect((error as Error).cause).toBe(failure)
  })

  it('GCP.DEPLOYMENT-12: prefers url over serviceConfig.uri, falls back to it, and prints nothing without either', async () => {
    functionExists.value = false
    const printed = (): string[] => vi.mocked(console.info).mock.calls.map(call => String(call[0])).filter(line => line.startsWith('Function URL'))
    const deployReturning = async (fn: Record<string, unknown>): Promise<string[]> => {
      vi.mocked(console.info).mockClear()
      client.createFunction.mockResolvedValueOnce([operation(async () => [fn])])
      await procedure({ projectId: 'p', region: 'r' }, context())
      return printed()
    }
    expect(await deployReturning({ url: 'https://url.example', serviceConfig: { uri: 'https://uri.example' } })).toEqual(['Function URL: https://url.example'])
    expect(await deployReturning({ serviceConfig: { uri: 'https://uri.example' } })).toEqual(['Function URL: https://uri.example'])
    expect(await deployReturning({ serviceConfig: {} })).toEqual([])
    expect(await deployReturning({})).toEqual([])
  })
})

describe('public access to the deployed function', () => {
  const BASE = { projectId: 'p', region: 'r' }
  const PUBLIC_BINDING = { role: 'roles/run.invoker', members: ['allUsers'] }
  const GET_URL = `https://run.googleapis.com/v2/${SERVICE}:getIamPolicy?options.requestedPolicyVersion=3`
  const SET_URL = `https://run.googleapis.com/v2/${SERVICE}:setIamPolicy`
  const methods = (): string[] => iamRequests.map(request => new URL(request.url).pathname.split(':')[1])
  const sentPolicy = (): unknown => iamRequests.find(request => request.method === 'POST')?.policy

  beforeEach(() => { functionExists.value = false })

  it('GCP.DEPLOYMENT-15: reads the policy of the backing service and grants allUsers the invoker role', async () => {
    await procedure(BASE, context())
    expect(iamRequests.map(({ method, url }) => [method, url])).toEqual([['GET', GET_URL], ['POST', SET_URL]])
    for (const request of iamRequests) expect(request.headers.get('authorization')).toBe('Bearer operator-token')
    expect(iamRequests[1].headers.get('content-type')).toBe('application/json')
    expect(sentPolicy()).toEqual({ etag: 'ACAB', bindings: [PUBLIC_BINDING] })
  })

  it('GCP.DEPLOYMENT-15: grants access after an update too, and when allowUnauthenticated is true', async () => {
    functionExists.value = true
    await procedure({ ...BASE, allowUnauthenticated: true }, context())
    expect(client.updateFunction).toHaveBeenCalled()
    expect(methods()).toEqual(['getIamPolicy', 'setIamPolicy'])
  })

  it('GCP.DEPLOYMENT-15: preserves every other binding, conditional ones included, the etag and the version', async () => {
    const other = { role: 'roles/run.admin', members: ['user:op@example.com'] }
    const conditional = { role: 'roles/run.invoker', members: ['user:temp@example.com'], condition: { title: 't', expression: 'true' } }
    const invoker = { role: 'roles/run.invoker', members: ['serviceAccount:ci@p.iam.gserviceaccount.com'] }
    iam.policy = { version: 3, etag: 'BwX', bindings: [other, conditional, invoker] }
    await procedure(BASE, context())
    expect(sentPolicy()).toEqual({
      version: 3,
      etag: 'BwX',
      bindings: [other, conditional, { role: 'roles/run.invoker', members: ['serviceAccount:ci@p.iam.gserviceaccount.com', 'allUsers'] }]
    })
  })

  it('GCP.DEPLOYMENT-15: appends its own binding rather than joining a conditional one or another role', async () => {
    const conditional = { role: 'roles/run.invoker', members: ['allUsers'], condition: { title: 't', expression: 'false' } }
    const other = { role: 'roles/run.viewer', members: ['allUsers'] }
    iam.policy = { etag: 'BwX', bindings: [conditional, other] }
    await procedure(BASE, context())
    expect(sentPolicy()).toEqual({ etag: 'BwX', bindings: [conditional, other, PUBLIC_BINDING] })
  })

  it('GCP.DEPLOYMENT-15: sends no policy when allUsers already holds the unconditional invoker role', async () => {
    iam.policy = {
      etag: 'BwX',
      bindings: [
        { role: 'roles/run.admin', members: ['user:op@example.com'] },
        { role: 'roles/run.invoker', members: ['user:a@example.com', 'allUsers'] }
      ]
    }
    await procedure(BASE, context())
    expect(methods()).toEqual(['getIamPolicy'])
  })

  it('GCP.DEPLOYMENT-15: makes no IAM call when allowUnauthenticated is false', async () => {
    await procedure({ ...BASE, allowUnauthenticated: false }, context())
    expect(iamRequests).toEqual([])
    expect(authOptions).toEqual([])
    expect(console.info).toHaveBeenCalledWith('Function URL: https://fn.example')
  })

  it('GCP.DEPLOYMENT-15: falls back to the service named after the function', async () => {
    for (const serviceConfig of [undefined, {}, { service: '' }]) {
      iamRequests.length = 0
      client.createFunction.mockResolvedValueOnce([operation(async () => [{ serviceConfig }])])
      await procedure({ ...BASE, functionName: 'cms' }, context())
      expect(iamRequests[0].url).toBe('https://run.googleapis.com/v2/projects/p/locations/r/services/cms:getIamPolicy?options.requestedPolicyVersion=3')
    }
  })

  it('GCP.DEPLOYMENT-11, GCP.DEPLOYMENT-15: touches no policy until the operation has succeeded', async () => {
    let requestsBeforeCompletion: number | undefined
    client.createFunction.mockResolvedValueOnce([operation(async () => {
      await new Promise(resolve => setImmediate(resolve))
      requestsBeforeCompletion = iamRequests.length
      return [deployedFunction]
    })])
    await procedure(BASE, context())
    expect(requestsBeforeCompletion).toBe(0)
    expect(iamRequests).toHaveLength(2)

    iamRequests.length = 0
    client.createFunction.mockResolvedValueOnce([operation(async () => { throw new Error('Build failed') })])
    await expect(procedure(BASE, context())).rejects.toThrow(/^deploy\/function-failed: /)
    expect(iamRequests).toEqual([])
  })

  it('GCP.DEPLOYMENT-13, GCP.DEPLOYMENT-15: authenticates the IAM calls with the credentials of the target, else ADC', async () => {
    const scopes = ['https://www.googleapis.com/auth/cloud-platform']
    await procedure({ ...BASE, credentials: { client_email: 'op' } as any }, context())
    await procedure(BASE, context())
    expect(authOptions).toStrictEqual([{ scopes, credentials: { client_email: 'op' } }, { scopes }])
  })

  it('GCP.DEPLOYMENT-15: fails with deploy/iam-failed when the policy cannot be read, and writes none', async () => {
    iam.failure = { method: 'getIamPolicy', response: () => new Response('{"error":"denied"}', { status: 403, statusText: 'Forbidden' }) }
    await expect(procedure(BASE, context())).rejects.toThrow(new Error('deploy/iam-failed: getIamPolicy failed (403 Forbidden): {"error":"denied"}'))
    expect(methods()).toEqual(['getIamPolicy'])
  })

  it('GCP.DEPLOYMENT-15, GCP.DEPLOYMENT-12: fails with deploy/iam-failed when the policy cannot be written and prints no Function URL', async () => {
    iam.failure = { method: 'setIamPolicy', response: () => new Response('FAILED_PRECONDITION', { status: 400, statusText: 'Bad Request' }) }
    await expect(procedure(BASE, context())).rejects.toThrow(new Error('deploy/iam-failed: setIamPolicy failed (400 Bad Request): FAILED_PRECONDITION'))
    expect(vi.mocked(console.info).mock.calls.map(call => String(call[0]))).not.toContainEqual(expect.stringMatching(/^Function URL:/))
  })

  it('GCP.DEPLOYMENT-15: names only the status when a refused IAM call has no body', async () => {
    iam.failure = { method: 'setIamPolicy', response: () => new Response(null, { status: 409, statusText: 'Conflict' }) }
    await expect(procedure(BASE, context())).rejects.toThrow(new Error('deploy/iam-failed: setIamPolicy failed (409 Conflict)'))
  })
})
