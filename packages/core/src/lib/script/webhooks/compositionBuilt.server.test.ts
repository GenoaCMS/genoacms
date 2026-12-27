import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { memory, refuseStorage } from '#lib/script/testing/memoryStorage.js'
import { memorySecrets } from '#lib/script/testing/memorySecrets.js'
import { POLICY_PATH } from '#lib/script/testing/securityPolicies.js'
import { clearDeclarations, declareWebhooks } from '#lib/script/testing/host.js'
import { startReceiver, closeReceivers } from '#lib/script/testing/receiver.js'
import { recordNames, storeWebhookPolicy } from '#lib/script/testing/webhooks.js'
import { importModule, type Parsed } from '#lib/script/testing/requests.js'

vi.setConfig({ testTimeout: 60_000 })

const signing = vi.hoisted(() => ({ keyFails: false, keyAsked: 0 }))

vi.mock('#lib/script/host.server.js', async (importOriginal) => {
  const { withDeclarations } = await import('#lib/script/testing/host.js')
  const { host } = await importOriginal<typeof import('#lib/script/host.server.js')>()
  return { host: withDeclarations(host) }
})
vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).spyableProviders)
vi.mock('#lib/script/secrets/providers.server.js', async () => (await import('#lib/script/testing/memorySecrets.js')).memorySecretsProviders)
vi.mock('#lib/script/signing/keyResolution.server.js', async () => {
  const { testKeyResolution } = await import('#lib/script/testing/signingKeys.js')
  return {
    ...testKeyResolution,
    getCurrentSigningKey: async () => {
      signing.keyAsked++
      if (signing.keyFails) throw new Error('key/unavailable')
      return await testKeyResolution.getCurrentSigningKey()
    }
  }
})

const TREE = { component: 'Hero', type: 'prebuilt', data: { heading: 'built' } }

const tell = async (urls: string[]): Promise<Parsed> => {
  const { tellCompositionBuilt } = await importModule('#lib/script/webhooks/compositionBuilt.server.js')
  return await tellCompositionBuilt('home', urls, TREE)
}

const soleRecord = (): Parsed => {
  const names = recordNames()
  expect(names).toHaveLength(1)
  return memory.json(names[0] as string)
}

const outstandingOf = (record: Parsed): Array<{ url: string, reason: string }> =>
  record.outstanding.map(({ url, reason }: { url: string, reason: string }) => ({ url, reason }))

const reset = (): void => {
  vi.restoreAllMocks()
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  memory.clear()
  memorySecrets.clear()
  clearDeclarations()
  declareWebhooks({ attempts: 1 })
  signing.keyFails = false
  signing.keyAsked = 0
}

beforeEach(reset)

afterEach(async () => {
  vi.restoreAllMocks()
  await closeReceivers()
})

describe('telling a composition\'s webhooks', () => {
  it('WEBHOOKS.DELIVERY-1, WEBHOOKS.DELIVERY-2: an unreadable or damaged policy, or an unavailable key, sends nothing, and the record keeps the reason', async () => {
    const receiver = await startReceiver({ status: 204 })
    const cases = [
      {
        arrange: () => {
          storeWebhookPolicy([receiver.origin])
          refuseStorage('getObject', POLICY_PATH, 'storage/unavailable')
        },
        reason: expect.stringMatching(/^security-policy\/unreachable: storage\/unavailable/)
      },
      {
        arrange: () => {
          storeWebhookPolicy([receiver.origin])
          memory.set(POLICY_PATH, '{}')
        },
        reason: 'security-policy/damaged'
      },
      {
        arrange: () => {
          storeWebhookPolicy([receiver.origin])
          signing.keyFails = true
        },
        reason: expect.stringMatching(/^unsigned: key\/unavailable/)
      }
    ]

    for (const { arrange, reason } of cases) {
      reset()
      arrange()
      const urls = [receiver.url, `${receiver.url}/2`]

      const outcome = await tell(urls)

      expect(outcome).toEqual({ delivered: [], failed: urls.map(url => ({ url, reason })) })
      expect(outstandingOf(soleRecord())).toEqual(outcome.failed)
    }
    expect(receiver.requests).toEqual([])
  })

  it('WEBHOOKS.DELIVERY-1: the policy is read before anything is signed', async () => {
    const receiver = await startReceiver({ status: 204 })
    storeWebhookPolicy([receiver.origin])
    memory.set(POLICY_PATH, '{}')
    signing.keyFails = true
    const urls = [receiver.url, `${receiver.url}/2`]

    const outcome = await tell(urls)

    expect(outcome).toEqual({ delivered: [], failed: urls.map(url => ({ url, reason: 'security-policy/damaged' })) })
    expect(signing.keyAsked).toBe(0)
    expect(receiver.requests).toEqual([])
  })
})
