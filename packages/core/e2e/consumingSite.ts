import { createServer, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { build, type Plugin, type Rollup } from 'vite'
import runtime from '@genoacms/adapter-gcp/storage/runtime'
import { isNotFound } from '@genoacms/contracts/storage'
import { CORE } from './build'

export interface ConsumingSite {
  url: (composition: string) => string
  close: () => Promise<void>
}

export interface SiteFailure { component?: string, reason: string }

const HOST = '127.0.0.1'
const ENTRY = 'virtual:consuming-site'
const RESOLVED_ENTRY = `\0${ENTRY}`
const BUCKET_PATH = '/bucket/'

const projectId = process.env.GENOACMS_TEST_GCP_PROJECT ?? 'genoacms'
const bucket = process.env.GENOACMS_TEST_GCP_BUCKET ?? 'genoacms-tests'

// SDK.RENDER-2
const siteSource = (rootPublicKey: Uint8Array): string => `
import { hoistGenoa, httpSource } from '@genoacms/sdk'

window.failures = []

const show = async () => {
  const genoa = await hoistGenoa({
    storage: httpSource(location.origin + '/bucket'),
    rootPublicKey: new Uint8Array(${JSON.stringify([...rootPublicKey])})
  })
  const composition = await genoa.composition(new URLSearchParams(location.search).get('composition'))
  const rendered = await genoa.render(composition, { onfailure: failure => { window.failures.push(failure) } })
  if (rendered.ok) document.querySelector('#page').append(rendered.value)
  else window.failures.push({ reason: rendered.reason })
}

show()
  .catch(error => { window.failures.push({ reason: String(error) }) })
  .finally(() => { document.documentElement.dataset.rendered = 'true' })
`

const virtualEntry = (source: string): Plugin => ({
  name: 'genoacms-consuming-site',
  resolveId: id => id === ENTRY ? RESOLVED_ENTRY : undefined,
  load: id => id === RESOLVED_ENTRY ? source : undefined
})

async function bundledFiles (source: string): Promise<Map<string, string>> {
  const bundled = await build({
    configFile: false,
    root: CORE,
    logLevel: 'error',
    plugins: [virtualEntry(source)],
    build: { write: false, minify: false, modulePreload: false, rollupOptions: { input: ENTRY } }
  }) as Rollup.RollupOutput | Rollup.RollupOutput[]
  const chunks = [bundled].flat().flatMap(result => result.output).filter(output => output.type === 'chunk')
  return new Map(chunks.map(chunk => [`/${chunk.fileName}`, chunk.code]))
}

const entryPathOf = (files: Map<string, string>): string => {
  const path = [...files.keys()].find(name => name.includes('consuming-site'))
  if (path === undefined) throw new Error(`e2e/consuming-site: no entry among ${[...files.keys()].join(', ')}`)
  return path
}

const documentFor = (script: string): string => `<!doctype html>
<meta charset="utf-8">
<title>Consuming site</title>
<main id="page"></main>
<script type="module" src="${script}"></script>
`

async function storedObject (name: string): Promise<Buffer | undefined> {
  const storage = await runtime.create({ projectId }, { name: 'e2e', resources: [bucket] })
  try {
    const object = await storage.getObject({ bucket, name })
    const chunks: Buffer[] = []
    for await (const chunk of object.data as AsyncIterable<Buffer>) chunks.push(Buffer.from(chunk))
    return Buffer.concat(chunks)
  } catch (error) {
    if (isNotFound(error)) return undefined
    throw error
  }
}

const answer = (response: ServerResponse, status: number, type: string, body: string | Buffer): void => {
  response.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' })
  response.end(body)
}

async function answerObject (response: ServerResponse, name: string): Promise<void> {
  const object = await storedObject(name)
  if (object === undefined) answer(response, 404, 'text/plain', 'absent')
  else answer(response, 200, 'application/json', object)
}

async function respond (files: Map<string, string>, path: string, response: ServerResponse): Promise<void> {
  if (path.startsWith(BUCKET_PATH)) return await answerObject(response, decodeURIComponent(path.slice(BUCKET_PATH.length)))
  const script = files.get(path)
  if (script !== undefined) return answer(response, 200, 'text/javascript', script)
  answer(response, 200, 'text/html; charset=utf-8', documentFor(entryPathOf(files)))
}

const serve = (files: Map<string, string>): Server => createServer((request, response) => {
  const { pathname } = new URL(request.url ?? '/', `http://${HOST}`)
  respond(files, pathname, response).catch(error => { answer(response, 500, 'text/plain', String(error)) })
})

const listening = async (server: Server): Promise<string> =>
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, HOST, () => { resolve(`http://${HOST}:${(server.address() as AddressInfo).port}`) })
  })

const closed = async (server: Server): Promise<void> => {
  server.closeAllConnections()
  await new Promise<void>(resolve => { server.close(() => { resolve() }) })
}

/** A site that renders published compositions of the test bucket with the SDK, trusting `rootPublicKey`. */
export async function startConsumingSite (rootPublicKey: Uint8Array): Promise<ConsumingSite> {
  const server = serve(await bundledFiles(siteSource(rootPublicKey)))
  const origin = await listening(server)
  return {
    url: composition => `${origin}/?${new URLSearchParams({ composition }).toString()}`,
    close: async () => { await closed(server) }
  }
}
