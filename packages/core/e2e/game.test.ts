import { describe, it, expect, beforeAll, afterAll, inject } from 'vitest'
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { Storage } from '@google-cloud/storage'
import { directoryOf, pacman, pictureOf, removeDirectories, type Picture } from '../../demo-c/e2e/program'
import { startServer, type RunningServer } from './server'
import { enabled, removeInstance } from './bucket'
import { CORE, withoutVitest } from './build'
import { readRootVerificationKey } from './signing'

type Parsed = ReturnType<typeof JSON.parse>

const SETUP_TIMEOUT_MS = 300_000
const TEST_TIMEOUT_MS = 600_000

const projectId = process.env.GENOACMS_TEST_GCP_PROJECT ?? 'genoacms'
const bucket = process.env.GENOACMS_TEST_GCP_BUCKET ?? 'genoacms-tests'
const agentToken = randomBytes(32).toString('base64url')

const NEW_COLOR = '#6bbf2a'
const TREE_PATH = '.genoacms/compositions/readables/pacman'
const DOCUMENT_PREFIXES = ['.genoacms/keys/public', '.genoacms/compositions/readables/', '.genoacms/components/public/']

// DEMOS.CONTENT-3
const COMPONENTS = [
  { name: 'pacmanGame', type: 'prebuilt', attributes: { player: 'components', ghosts: 'components' } },
  { name: 'pacmanPlayer', type: 'dynamic', attributes: { color: 'string', mouth: 'number' } },
  { name: 'pacmanGhost', type: 'dynamic', attributes: { color: 'string', wears: 'components' } },
  { name: 'pacmanHat', type: 'dynamic', attributes: { color: 'string' } },
  { name: 'pacmanCrown', type: 'prebuilt', attributes: { color: 'string' } }
]

let server: RunningServer
let tokenFile: string | undefined
let nextId = 1

async function useTool (name: string, args: unknown = {}): Promise<Parsed> {
  const response = await fetch(`${server.origin}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${agentToken}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method: 'tools/call', params: { name, arguments: args } })
  })
  expect(response.status).toBe(200)
  const answer = await response.json() as Parsed
  if (answer.error !== undefined) throw new Error(`${name}: ${answer.error.message}`)
  if (answer.result.isError === true) throw new Error(`${name} failed: ${answer.result.content[0]?.text}`)
  return answer.result.structuredContent
}

async function script (name: 'demo:game' | 'demo:game:clean'): Promise<void> {
  const env = { ...withoutVitest(process.env), GENOACMS_DEMO_ORIGIN: inject('origin'), GENOACMS_AGENT_TOKEN_FILE: tokenFile }
  await promisify(execFile)('pnpm', ['run', '--silent', name], { cwd: CORE, env })
}

async function publishedDocuments (): Promise<Record<string, Buffer>> {
  const testBucket = new Storage({ projectId }).bucket(bucket)
  const documents: Record<string, Buffer> = {}
  for (const prefix of DOCUMENT_PREFIXES) {
    const [files] = await testBucket.getFiles({ prefix })
    for (const file of files) documents[file.name] = (await file.download())[0]
  }
  return documents
}

async function game (documents: Record<string, Buffer>): Promise<Picture> {
  const rootKey = Buffer.from((await readRootVerificationKey()).publicKey).toString('base64')
  const outcome = await pacman(['--from', await directoryOf(documents), '--root-key', rootKey, '--frame', '0'])
  expect(outcome.stderr).toBe('')
  expect(outcome.status).toBe(0)
  return pictureOf(outcome.stdout)
}

const treeOf = (documents: Record<string, Buffer>): Parsed => JSON.parse(documents[TREE_PATH].toString('utf8')).payload

const colorsIn = (node: Parsed): string[] => [
  ...(typeof node.data.color === 'string' ? [node.data.color] : []),
  ...Object.values<Parsed>(node.data).filter(Array.isArray).flatMap((children: Parsed[]) => children.flatMap(colorsIn))
]

const componentsNamed = async (): Promise<Map<string, string>> =>
  new Map((await useTool('list_components') as Array<{ uid: string, name: string }>).map(each => [each.name, each.uid]))

const pacmanCompositions = async (): Promise<number> =>
  (await useTool('list_compositions') as Array<{ name: string }>).filter(each => each.name === 'pacman').length

async function expectComponent (uid: string, { type, attributes }: typeof COMPONENTS[number]): Promise<void> {
  const component = await useTool('get_component', { uid })
  expect(component.type).toBe(type)
  expect(Object.fromEntries(component.attributes.map((each: Parsed) => [each.schema.title, each.type]))).toEqual(attributes)
  if (type !== 'dynamic') return
  const source = await useTool('get_component_source', { uid })
  expect(source.targets.map((each: { platform: string }) => each.platform)).toEqual(['wasm'])
}

async function changeThirdGhost (color: string): Promise<void> {
  const composition = await useTool('get_composition', { name: 'pacman' })
  const nodeOf = (uid: string): Parsed => composition.nodes.find((node: Parsed) => node.uid === uid)
  const ghost = nodeOf(nodeOf(composition.root).values.find((value: Parsed) => value.name === 'ghosts').value[2])
  const attribute = ghost.values.find((value: Parsed) => value.name === 'color').uid
  await useTool('set_values', { composition: 'pacman', version: composition.version, node: ghost.uid, values: { [attribute]: color } })
  await useTool('build_composition', { composition: 'pacman' })
}

describe.skipIf(!enabled).sequential('the game in C, from a running CMS', { timeout: TEST_TIMEOUT_MS }, () => {
  beforeAll(async () => {
    await removeInstance()
    process.env.GENOACMS_E2E_AGENT_TOKEN = agentToken
    server = await startServer({ primary: [], secondary: [] })
    tokenFile = join(await mkdtemp(join(tmpdir(), 'genoacms-e2e-agent-')), 'token')
    await writeFile(tokenFile, agentToken, { mode: 0o600 })
  }, SETUP_TIMEOUT_MS)

  afterAll(async () => {
    await server?.stop()
    await removeDirectories()
    if (tokenFile !== undefined) await rm(dirname(tokenFile), { recursive: true, force: true })
    await removeInstance()
  }, SETUP_TIMEOUT_MS)

  it.fails('DEMOS.J-3a, DEMOS.CONTENT-3, WASM.J-1a, WASM.SOURCE-1: the script publishes the game, and the game shows it', async () => {
    await script('demo:game')

    const uids = await componentsNamed()
    for (const component of COMPONENTS) await expectComponent(uids.get(component.name) ?? '', component)

    const documents = await publishedDocuments()
    const tree = treeOf(documents)
    const ghosts = tree.data.ghosts as Parsed[]
    expect(tree.component).toBe('pacmanGame')
    expect(tree.data.player.map((node: Parsed) => node.component)).toEqual(['pacmanPlayer'])
    expect(ghosts.map(node => node.component)).toEqual(['pacmanGhost', 'pacmanGhost', 'pacmanGhost'])
    expect(new Set(ghosts.map(node => node.data.color)).size).toBe(3)
    expect(ghosts.map(node => (node.data.wears as Parsed[]).map(worn => worn.component))).toEqual([['pacmanHat'], ['pacmanCrown'], []])

    const picture = await game(documents)
    for (const color of colorsIn(tree)) {
      expect(color).toMatch(/^#[0-9a-f]{6}$/i)
      expect(picture.pixels).toContain(color.toLowerCase())
    }
  })

  it.fails('WASM.J-2a, WASM.CONSUMER-2: a colour changed in the CMS changes the game', async () => {
    const before = await game(await publishedDocuments())
    expect(before.pixels).not.toContain(NEW_COLOR)

    await changeThirdGhost(NEW_COLOR)

    expect((await game(await publishedDocuments())).pixels).toContain(NEW_COLOR)
  })

  it.fails('DEMOS.CONTENT-3: running it again, and cleaning up', async () => {
    await script('demo:game')
    expect(await pacmanCompositions()).toBe(1)

    await script('demo:game:clean')

    expect(await pacmanCompositions()).toBe(0)
    const left = await componentsNamed()
    expect(COMPONENTS.filter(component => left.has(component.name))).toEqual([])
  })
})
