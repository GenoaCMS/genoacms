import { describe, it, expect, vi, beforeEach } from 'vitest'
import { importModule } from '#lib/script/testing/requests.js'
import * as providers from './providers.server'

const adapter = vi.hoisted(() => ({
  getSecret: vi.fn(),
  setSecret: vi.fn(),
  deleteSecret: vi.fn(),
  setSecretIfAbsent: vi.fn()
}))

const secrets = vi.hoisted(() => vi.fn())

vi.mock('#lib/script/host.server.js', () => ({ host: { secrets } }))

type Method = keyof typeof adapter

const generate = (): string => 'value'

const claimAnswering = (claimed: boolean) => async (failing: () => void): Promise<unknown> => {
  adapter.getSecret.mockResolvedValueOnce(undefined)
  adapter.setSecretIfAbsent.mockResolvedValueOnce(claimed)
  failing()
  return await providers.getOrClaimSecret('key', generate)
}

const directly = (call: () => Promise<unknown>) => async (failing: () => void): Promise<unknown> => {
  failing()
  return await call()
}

const calls: Array<[string, Method, (failing: () => void) => Promise<unknown>]> = [
  ['getSecret', 'getSecret', directly(async () => await providers.getSecret('key'))],
  ['setSecret', 'setSecret', directly(async () => await providers.setSecret('key', 'value'))],
  ['deleteSecret', 'deleteSecret', directly(async () => await providers.deleteSecret('key'))],
  ['setSecretIfAbsent', 'setSecretIfAbsent', directly(async () => await providers.setSecretIfAbsent('key', 'value'))],
  ['getOrClaimSecret, reading', 'getSecret', directly(async () => await providers.getOrClaimSecret('key', generate))],
  ['getOrClaimSecret, claiming', 'setSecretIfAbsent', directly(async () => await providers.getOrClaimSecret('key', generate))],
  ['getOrClaimSecret, reading back', 'getSecret', claimAnswering(true)],
  ['getOrClaimSecret, waiting for the winner', 'getSecret', claimAnswering(false)]
]

beforeEach(() => {
  vi.resetAllMocks()
  secrets.mockResolvedValue(adapter)
})

describe('the secret store', () => {
  it('AGENT.ENDPOINT-4: a failure of any secret store call is noted for the secret store', async () => {
    const { failingServiceOf } = await importModule('#lib/script/failingService.server.js')

    for (const [name, method, call] of calls) {
      const failure = new Error(`${name} failed`)
      const failing = (): void => { adapter[method].mockRejectedValueOnce(failure) }
      await expect(call(failing), name).rejects.toBe(failure)
      expect(failingServiceOf(failure), name).toBe('secret store')
    }
  })

  it('AGENT.ENDPOINT-4: a secret store that cannot be resolved is noted as configuration', async () => {
    const { failingServiceOf } = await importModule('#lib/script/failingService.server.js')
    const failure = new Error('no credentials')
    secrets.mockRejectedValueOnce(failure)

    await expect(providers.getSecret('key')).rejects.toBe(failure)

    expect(failingServiceOf(failure)).toBe('configuration')
  })
})
