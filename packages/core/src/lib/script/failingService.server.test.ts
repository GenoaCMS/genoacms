import { describe, it, expect } from 'vitest'
import { importModule } from '#lib/script/testing/requests.js'

type Service = 'storage service' | 'database' | 'secret store' | 'configuration'

interface FailingService {
  callingService: <T>(service: Service, call: () => Promise<T>) => Promise<T>
  failingServiceOf: (error: unknown) => Service | undefined
}

const failingService = async (): Promise<FailingService> => await importModule<FailingService>('#lib/script/failingService.server.js')

const rejecting = (failure: unknown) => async (): Promise<never> => { throw failure }

describe('the failing service', () => {
  it('AGENT.ENDPOINT-4: a failed call is noted for its service and thrown unchanged', async () => {
    const { callingService, failingServiceOf } = await failingService()
    const failure = new Error('write refused')

    await expect(callingService('database', rejecting(failure))).rejects.toBe(failure)

    expect(failingServiceOf(failure)).toBe('database')
    expect(failingServiceOf(new Error('outer', { cause: failure }))).toBe('database')
    expect(failure.message).toBe('write refused')
  })

  it('AGENT.ENDPOINT-4: an error keeps the first service it was noted for', async () => {
    const { callingService, failingServiceOf } = await failingService()
    const failure = new Error('no such secret')

    await expect(callingService('database', async () => await callingService('configuration', rejecting(failure)))).rejects.toBe(failure)

    expect(failingServiceOf(failure)).toBe('configuration')
  })

  it('AGENT.ENDPOINT-4: a cyclic cause ends the search', async () => {
    const { failingServiceOf } = await failingService()
    const first = new Error('first')
    const second = new Error('second', { cause: first })
    first.cause = second

    expect(failingServiceOf(first)).toBeUndefined()
  })

  it('AGENT.ENDPOINT-4: a result and an error not noted name no service', async () => {
    const { callingService, failingServiceOf } = await failingService()
    const result = { found: true }

    expect(await callingService('database', async () => result)).toBe(result)
    await expect(callingService('database', rejecting('boom'))).rejects.toBe('boom')

    for (const asked of [result, new Error('never noted'), 'boom', undefined]) {
      expect(failingServiceOf(asked), String(asked)).toBeUndefined()
    }
  })
})
