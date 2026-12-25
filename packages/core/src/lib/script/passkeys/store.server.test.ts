import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { memory } from '#lib/script/testing/memoryStorage.js'
import { memorySecrets } from '#lib/script/testing/memorySecrets.js'
import { captureConsole } from '#lib/script/testing/host.js'
import { ROOT_SEED_SECRET, testRootSeed, rootSigned, passkeySigned, testPasskeyKey } from '#lib/script/testing/keyManifests.js'
import { getAlgorithm, ROOT_ALGORITHM } from '#lib/script/signing/algorithms.js'
import { deriveKeyId } from '#lib/script/signing/keyId.js'
import { sign, toBase64, verify, type DocumentType } from '#lib/script/signing/envelope.js'
import { signingKey } from '#lib/script/testing/signingKeys.js'
import type { JsonValue } from '#lib/script/signing/canonical.js'

vi.setConfig({ testTimeout: 60_000 })

const recorded = vi.hoisted(() => ({
  log: [] as string[],
  failObjectRead: undefined as undefined | Error,
  failSecretRead: undefined as undefined | Error,
  refuseSecretWrite: undefined as undefined | Error,
  holdAfterRead: undefined as undefined | (() => Promise<void>)
}))

async function heldOnce<T> (value: T): Promise<T> {
  const hold = recorded.holdAfterRead
  recorded.holdAfterRead = undefined
  await hold?.()
  return value
}

vi.mock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)
vi.mock('#lib/script/storage/providers.server.js', async () => {
  const { memoryProviders } = await import('#lib/script/testing/memoryStorage.js')
  type Reference = Parameters<typeof memoryProviders.getObject>[0]
  return {
    ...memoryProviders,
    getObject: async (reference: Reference) => {
      if (recorded.failObjectRead !== undefined) throw recorded.failObjectRead
      return await heldOnce(await memoryProviders.getObject(reference))
    },
    uploadObject: async (reference: Reference, data: unknown, options: unknown) => {
      await memoryProviders.uploadObject(reference, data as never, options as never)
      recorded.log.push(`write ${reference.name}`)
    }
  }
})

vi.mock('#lib/script/secrets/providers.server.js', async () => {
  const { memorySecretsProviders } = await import('#lib/script/testing/memorySecrets.js')
  return {
    ...memorySecretsProviders,
    getSecret: async (key: string) => {
      if (recorded.failSecretRead !== undefined) throw recorded.failSecretRead
      return await heldOnce(await memorySecretsProviders.getSecret(key))
    },
    setSecret: async (key: string, value: string) => {
      const refusal = recorded.refuseSecretWrite
      recorded.refuseSecretWrite = undefined
      if (refusal !== undefined) throw refusal
      recorded.log.push(`secret ${key}=${value}`)
      return await memorySecretsProviders.setSecret(key, value)
    }
  }
})

const storeModulePath = './store.server'
const documentModulePath = './document'
const storeModule = async () => await import(/* @vite-ignore */ storeModulePath)
const documentModule = async () => await import(/* @vite-ignore */ documentModulePath)

const PATH = '.genoacms/security/passkeys.json'
const TYPE = 'genoacms.passkeys.v1'
const MARK = 'GENOACMS_PASSKEYS_SEQUENCE'

const passkey = (id: string) => ({ id, publicKey: 'cHVibGljLWtleQ', name: 'Laptop', addedAt: 1_000 })

const person = (id: string) => ({ passkeys: [passkey(id)] })

const ADA = person('YWRhLWtleQ')
const GRACE = person('Z3JhY2Uta2V5')

interface Document { sequence: number, endedAt: number, people: Record<string, unknown> }

const documentAt = (sequence: number, people: Record<string, unknown> = { ada: ADA }): Document =>
  ({ sequence, endedAt: 0, people })

const signedTexts = new Map<string, string>()

function signedText (payload: unknown, type = TYPE): string {
  const key = JSON.stringify([type, payload])
  const text = signedTexts.get(key) ?? JSON.stringify(type === TYPE ? passkeySigned(payload as JsonValue) : rootSigned(type, payload as JsonValue))
  signedTexts.set(key, text)
  return text
}

const rootAlgorithm = getAlgorithm(ROOT_ALGORITHM)
const otherRoot = rootAlgorithm.generateKeypair(new Uint8Array(rootAlgorithm.lengths.seed).fill(9))

const signedByOtherRoot = (): string =>
  JSON.stringify(sign(TYPE as DocumentType, documentAt(1) as unknown as JsonValue, {
    alg: ROOT_ALGORITHM, keyId: deriveKeyId(otherRoot.publicKey), secretKey: otherRoot.secretKey
  }))

function store (document: Document): void {
  memory.set(PATH, signedText(document))
  memorySecrets.set(MARK, String(document.sequence))
}

const storedPayload = (): Document => memory.json(PATH).payload

const writes = (): string[] => recorded.log.filter(event => event.startsWith('write ') || event.startsWith(`secret ${MARK}=`))

const adding = (subject: string, added: unknown) => (document: Document): Document =>
  ({ ...document, people: { ...document.people, [subject]: added } })

const passkeyVerificationOf = (text: string) =>
  verify(JSON.parse(text), TYPE as DocumentType, { alg: testPasskeyKey.alg, publicKey: testPasskeyKey.publicKey })

function passkeyRefusalOf (text: string): string {
  const verified = passkeyVerificationOf(text)
  return verified.valid ? 'the passkey key accepted it' : `signature: ${verified.reason}`
}

const signedByRoot = (): string => JSON.stringify(rootSigned(TYPE, documentAt(1) as unknown as JsonValue))

const signedBySubordinate = (): string =>
  JSON.stringify(sign(TYPE as DocumentType, documentAt(1) as unknown as JsonValue, signingKey))

async function payloadRefusalOf (payload: unknown): Promise<string> {
  const { parsePasskeyDocument } = await documentModule()
  return `payload: ${parsePasskeyDocument(payload).reason as string}`
}

interface Damage {
  name: string
  stored?: () => string
  mark?: string
  reason: () => Promise<string> | string
}

const REPEATED = documentAt(1, { ada: ADA, grace: ADA })

const DAMAGE: Damage[] = [
  { name: 'not JSON', stored: () => 'not json {', reason: () => 'not JSON' },
  {
    name: 'a document of another type',
    stored: () => signedText(documentAt(1), 'genoacms.securityPolicy.v2'),
    reason: () => passkeyRefusalOf(signedText(documentAt(1), 'genoacms.securityPolicy.v2'))
  },
  { name: 'a payload that breaks PASSKEYS.KEY-1', stored: () => signedText(REPEATED), reason: async () => await payloadRefusalOf(REPEATED) },
  {
    name: 'below the mark',
    stored: () => signedText(documentAt(3)),
    mark: '4',
    reason: () => 'passkeys-rollback: sequence 3 is below the highest seen (4)'
  },
  { name: 'absent while the mark is above 0', mark: '2', reason: () => 'passkeys-absent: nothing is stored, but the mark is 2' },
  {
    name: 'a mark of another form',
    stored: () => signedText(documentAt(1)),
    mark: 'x',
    reason: () => `passkeys-sequence/unreadable: ${MARK} is 'x'`
  }
]

const NOT_BY_THE_PASSKEY_KEY: Damage[] = [
  { name: 'signed by another root', stored: signedByOtherRoot, reason: () => passkeyRefusalOf(signedByOtherRoot()) },
  { name: 'signed by the root', stored: signedByRoot, reason: () => passkeyRefusalOf(signedByRoot()) },
  { name: 'signed by the current subordinate key', stored: signedBySubordinate, reason: () => passkeyRefusalOf(signedBySubordinate()) }
]

const failingStorage = (failure: Error): void => { recorded.failObjectRead = failure }
const failingSecrets = (failure: Error): void => { recorded.failSecretRead = failure }

beforeEach(() => {
  vi.resetModules()
  memory.clear()
  memorySecrets.clear()
  memorySecrets.set(ROOT_SEED_SECRET, toBase64(testRootSeed))
  recorded.log.length = 0
  recorded.failObjectRead = undefined
  recorded.failSecretRead = undefined
  recorded.refuseSecretWrite = undefined
  recorded.holdAfterRead = undefined
  captureConsole()
})

afterEach(() => { vi.restoreAllMocks() })

describe('changes of the passkey document', () => {
  it('PASSKEYS.KEY-2: without a document nobody has a passkey, and reading writes nothing', async () => {
    const { readPasskeys } = await storeModule()
    const nobody = { sequence: 0, endedAt: 0, people: {} }

    expect(await readPasskeys()).toEqual(nobody)
    expect(memorySecrets.get(MARK)).toBeUndefined()

    memorySecrets.set(MARK, '0')

    expect(await readPasskeys()).toEqual(nobody)
    expect(memorySecrets.get(MARK)).toBe('0')
    expect(memory.has(PATH)).toBe(false)
    expect(writes()).toEqual([])
  })

  it('PASSKEYS.KEY-2, PASSKEYS.KEY-1: the first change writes sequence 1, signed by the passkey key, and then the mark', async () => {
    const { changePasskeys } = await storeModule()

    await changePasskeys(adding('ada', ADA))

    expect(memory.json(PATH).type).toBe(TYPE)
    expect(memory.json(PATH).alg).toBe('ML-DSA-65')
    expect(passkeyVerificationOf(memory.text(PATH) as string)).toEqual({ valid: true, payload: documentAt(1) })
    expect(writes()).toEqual([`write ${PATH}`, `secret ${MARK}=1`])
  })

  it('PASSKEYS.KEY-2: a change that lost to another is decided again on the newer document', async () => {
    store(documentAt(4, {}))
    const other = signedText(documentAt(5, { grace: GRACE }))
    const seen: Document[] = []
    const { changePasskeys } = await storeModule()

    await changePasskeys((document: Document) => {
      seen.push(structuredClone(document))
      if (seen.length === 1) {
        memory.set(PATH, other)
        memorySecrets.set(MARK, '5')
      }
      return adding('ada', ADA)(document)
    })

    expect(seen).toEqual([documentAt(4, {}), documentAt(5, { grace: GRACE })])
    expect(storedPayload()).toEqual(documentAt(6, { grace: GRACE, ada: ADA }))
    expect(memorySecrets.get(MARK)).toBe('6')
  })

  it('PASSKEYS.KEY-2: two first changes at once are both stored', async () => {
    const other = signedText(documentAt(1, { grace: GRACE }))
    const seen: Document[] = []
    const { changePasskeys } = await storeModule()

    await changePasskeys((document: Document) => {
      seen.push(structuredClone(document))
      if (seen.length === 1) {
        memory.set(PATH, other)
        memorySecrets.set(MARK, '1')
      }
      return adding('ada', ADA)(document)
    })

    expect(seen).toEqual([documentAt(0, {}), documentAt(1, { grace: GRACE })])
    expect(storedPayload()).toEqual(documentAt(2, { grace: GRACE, ada: ADA }))
    expect(memorySecrets.get(MARK)).toBe('2')
  })

  it('PASSKEYS.KEY-2: after three lost attempts the change fails and has changed nothing', async () => {
    store(documentAt(4, { grace: GRACE }))
    const other = memory.text(PATH) as string
    const change = vi.fn((document: Document) => {
      memory.set(PATH, other)
      return adding('ada', ADA)(document)
    })
    const { changePasskeys } = await storeModule()

    await expect(changePasskeys(change)).rejects.toThrow('passkeys/busy')

    expect(change).toHaveBeenCalledTimes(3)
    expect(memory.text(PATH)).toBe(other)
    expect(memorySecrets.get(MARK)).toBe('4')
    expect(writes()).toEqual([])
  })

  it('PASSKEYS.KEY-2: a change stands when its mark cannot be written, and the next reading raises it', async () => {
    const lines = captureConsole()
    recorded.refuseSecretWrite = new Error('secrets unreachable')
    const { changePasskeys, readPasskeys } = await storeModule()

    await expect(changePasskeys(adding('ada', ADA))).resolves.toEqual(documentAt(1))

    expect(lines).toContain('[genoacms:passkeys] the change is stored, but its sequence could not be recorded: secrets unreachable')
    expect(storedPayload()).toEqual(documentAt(1))
    expect(memorySecrets.get(MARK)).toBeUndefined()
    expect(await readPasskeys()).toEqual(documentAt(1))
    expect(memorySecrets.get(MARK)).toBe('1')
  })

  it('PASSKEYS.KEY-2: a change made while the document is read is no damage', async () => {
    store(documentAt(4))
    const newer = documentAt(5, { ada: ADA, grace: GRACE })
    const newerText = signedText(newer)
    let begin!: () => void
    let release!: () => void
    const begun = new Promise<void>(resolve => { begin = resolve })
    const released = new Promise<void>(resolve => { release = resolve })
    recorded.holdAfterRead = async () => { begin(); await released }
    const { readPasskeys } = await storeModule()

    const reading = readPasskeys()
    await begun
    memory.set(PATH, newerText)
    memorySecrets.set(MARK, '5')
    release()

    await expect(reading).resolves.toEqual(newer)
  })

  it('PASSKEYS.KEY-2: a change that breaks the document is refused before it is written', async () => {
    store(documentAt(4))
    const stored = memory.text(PATH)
    const { changePasskeys } = await storeModule()

    await expect(changePasskeys(adding('grace', { passkeys: [...GRACE.passkeys, ...GRACE.passkeys] })))
      .rejects.toThrow(/^passkeys\/invalid-change: ./)

    expect(memory.text(PATH)).toBe(stored)
    expect(memorySecrets.get(MARK)).toBe('4')
    expect(writes()).toEqual([])
  })
})

describe('a damaged passkey document', () => {
  async function expectDamaged ({ stored, mark, reason }: Damage): Promise<void> {
    if (stored !== undefined) memory.set(PATH, stored())
    if (mark !== undefined) memorySecrets.set(MARK, mark)
    const before = memory.text(PATH)
    const change = vi.fn((document: Document) => document)
    const { readPasskeys, changePasskeys, PasskeysDamagedError } = await storeModule()
    const message = `passkeys/damaged: ${await reason()}`

    for (const refuse of [async () => await readPasskeys(), async () => await changePasskeys(change)]) {
      const error = await refuse().then(() => undefined, (thrown: unknown) => thrown)
      expect(error).toBeInstanceOf(PasskeysDamagedError)
      expect(error).toHaveProperty('message', message)
    }

    expect(change).not.toHaveBeenCalled()
    expect(memory.text(PATH)).toBe(before)
    expect(memorySecrets.get(MARK)).toBe(mark)
    expect(writes()).toEqual([])
  }

  it.each(DAMAGE)('PASSKEYS.KEY-3: a damaged document is never read as one without people: $name', expectDamaged)

  it.each(NOT_BY_THE_PASSKEY_KEY)('PASSKEYS.KEY-3: a damaged document is never read as one without people: $name', expectDamaged)

  it.each([
    { name: 'storage fails', fail: failingStorage },
    { name: 'the secrets store fails', fail: failingSecrets }
  ])('PASSKEYS.KEY-3: an outage is no damage: $name', async ({ fail }) => {
    store(documentAt(4))
    const failure = new Error('service unreachable')
    fail(failure)
    const { readPasskeys } = await storeModule()

    await expect(readPasskeys()).rejects.toBe(failure)

    expect(failure.message).toBe('service unreachable')
    expect(writes()).toEqual([])
  })
})
