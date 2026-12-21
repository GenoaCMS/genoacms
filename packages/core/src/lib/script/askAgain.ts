import type { RemoteQuery } from '$app/server'

// LST-9, BRW-15
async function askAgain<T> (request: RemoteQuery<T>): Promise<T> {
  await request.refresh()
  return await request
}

export { askAgain }
