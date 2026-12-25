import { describe, it, expect, beforeAll, afterAll, inject } from 'vitest'
import { randomBytes } from 'node:crypto'
import { isIP } from 'node:net'
import type { Page } from 'playwright'
import { startServer, type RunningServer, type User } from './server'
import { signIn, signOut } from './client'
import { enabled, removeInstance } from './bucket'
import { deleteDocuments } from './database'
import { launchBrowser, closeBrowser, signedInSession, visit, type Session } from './browser'
import { verifiedEntries, settledEntries, type ActivityEntry, type ActivityPayload } from './activityLog'

const SETUP_TIMEOUT_MS = 300_000
const TEST_TIMEOUT_MS = 240_000
const BUCKET = process.env.GENOACMS_TEST_GCP_BUCKET ?? 'genoacms-tests'
const UNRECORDED = '[genoacms:activity] unrecorded:'

const password = (): string => randomBytes(18).toString('base64url')
const run = randomBytes(4).toString('hex')

const AGENT = 'agent:e2e-builder'
const agentToken = randomBytes(32).toString('base64url')
const ada: User = { subject: 'e2e-ada', email: 'ada@e2e.test', password: password() }
const dan: User = { subject: 'e2e-dan', email: 'dan@e2e.test', password: password() }
const users = { primary: [ada, dan], secondary: [] }

let server: RunningServer
const createdAuthors: string[] = []
let nextId = 1

/** ACTIVITY.RECORD-6: a person's subject is the provider-scoped principal key; every user here signs in on the primary provider. */
const principalOf = (user: User): string => `primary:${user.subject}`

const bySubject = (subject: string) => (payload: ActivityPayload): boolean => payload.actor.subject === subject

function expectRecordedFromTheRequest (entry: ActivityEntry): void {
  expect(isIP(entry.actor.address)).not.toBe(0)
  expect(entry.labels).toMatchObject({ genoacms_category: 'activity', genoacms_action: entry.action })
  expect(entry.severity).toBe('NOTICE')
}

async function callTool (name: string, args: unknown): Promise<{ isError: boolean, text: string, output: Record<string, unknown> }> {
  const response = await fetch(`${server.origin}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${agentToken}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method: 'tools/call', params: { name, arguments: args } })
  })
  const answer = await response.json() as { result: { isError?: boolean, content: Array<{ text: string }>, structuredContent: Record<string, unknown> } }
  return { isError: answer.result.isError === true, text: answer.result.content[0]?.text ?? '', output: answer.result.structuredContent }
}

/** COLLECTIONS.J-2a: creates an author through the New document dialog and returns its id. */
async function createAuthorInBrowser (page: Page, name: string): Promise<string> {
  await visit(page, '/collections/authors')
  await page.getByRole('button', { name: 'New document', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'New document' })
  await dialog.getByLabel('name', { exact: true }).fill(name)
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()
  await page.waitForURL(/\/collections\/authors\/[^/]+$/)
  const id = page.url().split('/').pop() ?? ''
  createdAuthors.push(id)
  return id
}

async function refusedStorageDelete (page: Page): Promise<{ type: string, status: number }> {
  await visit(page, `/storage/${BUCKET}/contents`)
  return await page.evaluate(async ({ bucket, name }) => {
    const body = new FormData()
    body.set('contents', JSON.stringify([{ bucket, name }]))
    const response = await fetch(`${location.pathname}?/delete`, { method: 'POST', body, headers: { 'x-sveltekit-action': 'true', accept: 'application/json' } })
    return await response.json() as { type: string, status: number }
  }, { bucket: BUCKET, name: `${run}-absent.txt` })
}

describe.skipIf(!enabled).sequential('activity recorded through Cloud Logging', { timeout: TEST_TIMEOUT_MS }, () => {
  let adaSession: Session
  let danSession: Session

  beforeAll(async () => {
    await removeInstance()
    process.env.GENOACMS_E2E_AGENT_TOKEN = agentToken
    server = await startServer(users)
    await launchBrowser()
    adaSession = await signedInSession(server, ada)
    danSession = await signedInSession(server, dan)
  }, SETUP_TIMEOUT_MS)

  afterAll(async () => {
    await closeBrowser()
    await server?.stop()
    await deleteDocuments('authors', createdAuthors)
    await removeInstance()
  }, SETUP_TIMEOUT_MS)

  it('ACTIVITY.J-2a, ACTIVITY.RECORD-3: signing in records a verified session.sign-in entry', async () => {
    const since = Date.now()

    const answer = await signIn(server, ada.email, ada.password)

    expect(answer.outcome).toBe('signed-in')
    const [entry] = await verifiedEntries('session.sign-in', since, bySubject(principalOf(ada)))
    expect(entry).toMatchObject({
      actor: { kind: 'person', subject: principalOf(ada), email: ada.email },
      action: 'session.sign-in',
      target: { provider: 'primary' },
      outcome: 'succeeded'
    })
    expectRecordedFromTheRequest(entry)
  })

  it('ACTIVITY.J-1a, ACTIVITY.RECORD-1, ACTIVITY.RECORD-2, ACTIVITY.RECORD-6, ACTIVITY.LOG-1, ACTIVITY.LOG-2: changes by a person and by an agent record verified entries', async () => {
    const since = Date.now()

    const document = await createAuthorInBrowser(adaSession.page, `${run} recorded`)
    const component = await callTool('create_component', { name: `Recorded${run}`, type: 'prebuilt' })

    expect(component.isError).toBe(false)
    const [created] = await verifiedEntries('document.create', since, bySubject(principalOf(ada)))
    expect(created).toMatchObject({
      actor: { kind: 'person', subject: principalOf(ada), email: ada.email },
      target: { collection: 'authors', document },
      outcome: 'succeeded'
    })
    expectRecordedFromTheRequest(created)
    const [registered] = await verifiedEntries('component.register', since, bySubject(AGENT))
    expect(registered).toMatchObject({
      actor: { kind: 'agent', subject: AGENT },
      target: { component: component.output.uid, name: `Recorded${run}` },
      outcome: 'succeeded'
    })
  })

  it('ACTIVITY.J-1b, ACTIVITY.RECORD-2, ACTIVITY.LOG-1: a failed change records a verified failed entry', async () => {
    const created = await callTool('create_component', { name: `Stale${run}`, type: 'prebuilt' })
    const uid = created.output.uid as string
    const read = await callTool('get_component', { uid })
    await callTool('update_component', { uid, version: read.output.version, name: `Stale${run}Saved`, attributes: [] })
    const since = Date.now()

    const refused = await callTool('update_component', { uid, version: read.output.version, name: `Stale${run}Refused`, attributes: [] })

    expect(refused).toMatchObject({ isError: true })
    expect(refused.text).toMatch(/^conflict\/modified-since: /)
    const [failed] = await verifiedEntries('component.header.save', since, payload => bySubject(AGENT)(payload) && payload.outcome === 'failed')
    expect(failed).toMatchObject({ target: { component: uid }, outcome: 'failed', error: 'conflict/modified-since' })
  })

  it('ACTIVITY.J-1d, ACTIVITY.RECORD-4: a denied operation records a verified permission.denied entry', async () => {
    const since = Date.now()

    const storageAnswer = await refusedStorageDelete(danSession.page)
    const toolAnswer = await callTool('create_document', { collection: 'test', data: { name: `${run} denied` } })

    expect(storageAnswer).toMatchObject({ type: 'failure', status: 403 })
    expect(toolAnswer.isError).toBe(true)
    const byDan = await settledEntries('permission.denied', since, bySubject(principalOf(dan)))
    const byAgent = await settledEntries('permission.denied', since, bySubject(AGENT), 0)
    expect(byDan).toHaveLength(1)
    expect(byDan[0]).toMatchObject({ actor: { kind: 'person', subject: principalOf(dan) }, outcome: 'denied', target: { permission: 'storage:bucket:delete', resource: BUCKET } })
    expect(byAgent).toHaveLength(1)
    expect(byAgent[0]).toMatchObject({ actor: { kind: 'agent', subject: AGENT }, outcome: 'denied', target: { permission: 'db:collection:read', resource: 'test' } })
  })

  it('ACTIVITY.J-1d, ACTIVITY.RECORD-4: a page whose load is denied records a verified permission.denied entry', async () => {
    const since = Date.now()

    const answer = await danSession.page.goto(`${server.origin}/collections/authors`)

    expect(answer?.ok()).toBe(false)
    const denied = await verifiedEntries('permission.denied', since, payload =>
      bySubject(principalOf(dan))(payload) && payload.target.permission === 'db:collection:read' && payload.target.resource === 'authors')
    expect(denied).toHaveLength(1)
    expect(denied[0]).toMatchObject({ actor: { kind: 'person', subject: principalOf(dan) }, outcome: 'denied' })
  })

  it('ACTIVITY.J-2c, ACTIVITY.RECORD-3: signing out records a verified session.sign-out entry', async () => {
    const signedIn = await signIn(server, ada.email, ada.password)
    if (signedIn.outcome !== 'signed-in') throw new Error('e2e/sign-in failed')
    const since = Date.now()

    const answer = await signOut(server, signedIn.cookie)

    expect(answer.cookie).toBeNull()
    const [entry] = await verifiedEntries('session.sign-out', since, bySubject(principalOf(ada)))
    expect(entry).toMatchObject({ actor: { kind: 'person', subject: principalOf(ada), email: ada.email }, outcome: 'succeeded' })
    expect(entry.target).toEqual({})
    expectRecordedFromTheRequest(entry)
  })

  it('ACTIVITY.J-1c, ACTIVITY.RECORD-5, ACTIVITY.LOG-3: a failing logging provider does not block sign-in or changes', async () => {
    await server.stop()
    const failing = await startServer(users, inject('failingLoggingEntry'))
    try {
      const signedIn = await signIn(failing, ada.email, ada.password)
      const session = await signedInSession(failing, ada)
      const document = await createAuthorInBrowser(session.page, `${run} unrecorded`)
      await session.context.close()

      expect(signedIn.outcome).toBe('signed-in')
      expect(document).not.toBe('')
      const output = failing.output()
      expect(output).toContain(`${UNRECORDED} session.sign-in: `)
      expect(output).toContain(`${UNRECORDED} document.create: `)
      expect(output).not.toContain(ada.email)
      expect(output).not.toContain(ada.password)
      expect(output).not.toContain(agentToken)
    } finally {
      await failing.stop()
    }
  })
})
