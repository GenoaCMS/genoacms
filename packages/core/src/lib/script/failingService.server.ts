type Service = 'storage service' | 'database' | 'secret store' | 'configuration'

// AGENT.ENDPOINT-4, AGENT.D-10
const notedServices = new WeakMap<object, Service>()

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null

/** The error and each of its causes, every one once. A value that is no object is no link. */
function * causeChain (error: unknown): Generator<object> {
  const seen = new Set<object>()
  let link = error
  while (isObject(link) && !seen.has(link)) {
    seen.add(link)
    yield link
    link = (link as { cause?: unknown }).cause
  }
}

function noteService (error: unknown, service: Service): void {
  if (isObject(error) && !notedServices.has(error)) notedServices.set(error, service)
}

/** Runs a call of an adapter. An error it throws is noted as that service's and thrown unchanged. */
async function callingService<T> (service: Service, call: () => Promise<T>): Promise<T> {
  try {
    return await call()
  } catch (error) {
    noteService(error, service)
    throw error
  }
}

/** The service the error, or the first of its causes that was noted, was noted for. A cyclic chain ends. */
function failingServiceOf (error: unknown): Service | undefined {
  for (const link of causeChain(error)) {
    const service = notedServices.get(link)
    if (service !== undefined) return service
  }
  return undefined
}

export { callingService, failingServiceOf, causeChain }
export type { Service }
