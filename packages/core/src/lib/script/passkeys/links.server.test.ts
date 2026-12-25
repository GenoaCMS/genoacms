import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createHash } from 'node:crypto'
import { memory, type refuseStorage as RefuseStorage } from '#lib/script/testing/memoryStorage.js'
import { memorySecrets } from '#lib/script/testing/memorySecrets.js'
import { captureConsole } from '#lib/script/testing/host.js'
import { ROOT_SEED_SECRET, testRootSeed, passkeySigned } from '#lib/script/testing/keyManifests.js'
import { toBase64 } from '#lib/script/signing/envelope.js'
import type { JsonValue } from '#lib/script/signing/canonical.js'

vi.setConfig({ testTimeout: 60_000 })

const ORIGIN = 'https://cms.example.com:8443'
const DAY_MS = 86_400_000

const configured = vi.hoisted(() => ({ passkeys: undefined as undefined | { origin: string } }))
const mockedStorage = vi.hoisted(() => ({ refuse: undefined as unknown as typeof RefuseStorage }))

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  const replaced: Record<PropertyKey, () => unknown> = {
    passkeys: () => configured.passkeys,
    authorization: () => ({
      roles: { Administrator: [{ permission: '*', resource: '*' }] },
      assignments: { 'passkey:filip': ['Administrator'] }
    })
  }
  return {
    host: new Proxy(host, {
      get: (target, key) => Object.hasOwn(replaced, key) ? replaced[key]() : Reflect.get(target, key)
    })
  }
})
vi.mock('#lib/script/storage/providers.server.js', async () => {
  const { spyableProviders, refuseStorage } = await import('#lib/script/testing/memoryStorage.js')
  mockedStorage.refuse = refuseStorage
  return spyableProviders
})
vi.mock('#lib/script/secrets/providers.server.js', async () => (await import('#lib/script/testing/memorySecrets.js')).memorySecretsProviders)
vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)

const modulePath = './links.server'
const linksModule = async () => await import(/* @vite-ignore */ modulePath)

const PATH = '.genoacms/security/passkeys.json'
const ROLES_PATH = '.genoacms/security/roles.json'
const MARK = 'GENOACMS_PASSKEYS_SEQUENCE'

const passkey = (id: string) => ({ id, publicKey: 'cHVibGljLWtleQ', name: 'Laptop', addedAt: 1_000 })

function storePasskeys (people: Record<string, unknown>): void {
  memory.set(PATH, JSON.stringify(passkeySigned({ sequence: 1, endedAt: 0, people } as unknown as JsonValue)))
  memorySecrets.set(MARK, '1')
}

async function storeAccounts (): Promise<void> {
  const { writeUsersManifest } = await import('#lib/script/authorization/manifests.server.js')
  await writeUsersManifest([{ subject: 'passkey:ada', email: 'ada@example.com', roles: [] }])
}

const storedPerson = (subject: string) => memory.json(PATH).payload.people[subject]

const tokenOf = (link: string): string => link.slice(link.indexOf('#') + 1)

const hashOf = (token: string): string => createHash('sha256').update(token, 'utf8').digest('hex')

let written: string[]

beforeEach(async () => {
  vi.resetModules()
  memory.clear()
  memorySecrets.clear()
  memorySecrets.set(ROOT_SEED_SECRET, toBase64(testRootSeed))
  configured.passkeys = { origin: ORIGIN }
  written = captureConsole()
  await storeAccounts()
})

afterEach(() => { vi.restoreAllMocks() })

describe('a setup link', () => {
  it('PASSKEYS.KEY-7: a setup link holds a token of 32 bytes, and only its hash is stored', async () => {
    const { createSetupLink } = await linksModule()
    const before = Date.now()

    const link = await createSetupLink('ada')

    const after = Date.now()
    expect(link).toMatch(/^https:\/\/cms\.example\.com:8443\/passkey#[A-Za-z0-9_-]{43}$/)
    const token = tokenOf(link)
    expect(Buffer.from(token, 'base64url')).toHaveLength(32)
    const stored = storedPerson('ada')
    expect(stored).toEqual({ passkeys: [], link: { tokenHash: hashOf(token), expiresAt: expect.any(Number) } })
    expect(stored.link.expiresAt).toBeGreaterThanOrEqual(before + DAY_MS)
    expect(stored.link.expiresAt).toBeLessThanOrEqual(after + DAY_MS)
    expect(memory.allText()).not.toContain(token)
    expect(written.join('\n')).not.toContain(token)
  })

  it('PASSKEYS.KEY-7: a new link replaces the open one and leaves the passkeys', async () => {
    storePasskeys({ ada: { passkeys: [passkey('YWRhLWtleQ')], link: { tokenHash: hashOf('old'), expiresAt: Date.now() + DAY_MS } } })
    const { createSetupLink } = await linksModule()

    const first = await createSetupLink('ada')
    const second = await createSetupLink('ada')

    expect(tokenOf(second)).not.toBe(tokenOf(first))
    expect(storedPerson('ada').passkeys).toEqual([passkey('YWRhLWtleQ')])
    expect(storedPerson('ada').link.tokenHash).toBe(hashOf(tokenOf(second)))
  })

  it('PASSKEYS.KEY-7: only a known person gets a link', async () => {
    const { createSetupLink, describePerson } = await linksModule()

    await expect(createSetupLink('nobody')).rejects.toThrow('passkeys/unknown-person: nobody')
    await expect(describePerson('nobody')).rejects.toThrow('passkeys/unknown-person: nobody')

    expect(memory.has(PATH)).toBe(false)
    expect(memorySecrets.get(MARK)).toBeUndefined()
  })

  it('PASSKEYS.KEY-7, PASSKEYS.KEY-4: while the accounts cannot be read, only a declared person gets a link', async () => {
    mockedStorage.refuse('getObject', ROLES_PATH, 'storage unreachable')
    const { createSetupLink } = await linksModule()

    await expect(createSetupLink('filip')).resolves.toContain(`${ORIGIN}/passkey#`)
    await expect(createSetupLink('ada')).rejects.toThrow('passkeys/unavailable: ')

    expect(storedPerson('ada')).toBeUndefined()
  })

  it('PASSKEYS.KEY-7, CLI.COMMAND-23: the email is stored for a declared person, and only for one', async () => {
    const { createSetupLink } = await linksModule()

    await createSetupLink('filip', 'filip@example.com')
    await createSetupLink('ada', 'other@example.com')

    expect(storedPerson('filip').email).toBe('filip@example.com')
    expect(storedPerson('ada')).not.toHaveProperty('email')

    await createSetupLink('filip')

    expect(storedPerson('filip').email).toBe('filip@example.com')
  })

  it('PASSKEYS.KEY-7, PASSKEYS.KEY-3: a damaged document is told at once', async () => {
    memory.set(PATH, 'not json {')
    const { createSetupLink, describePerson } = await linksModule()

    await expect(describePerson('ada')).rejects.toThrow('passkeys/damaged: ')
    await expect(createSetupLink('ada')).rejects.toThrow('passkeys/damaged: ')

    expect(memory.text(PATH)).toBe('not json {')
    expect(memorySecrets.get(MARK)).toBeUndefined()
  })

  it('PASSKEYS.KEY-7: without the stanza there are no links', async () => {
    configured.passkeys = undefined
    const { createSetupLink, describePerson } = await linksModule()

    await expect(createSetupLink('ada')).rejects.toThrow('passkeys/not-configured')
    await expect(describePerson('ada')).rejects.toThrow('passkeys/not-configured')

    expect(memory.has(PATH)).toBe(false)
  })
})
