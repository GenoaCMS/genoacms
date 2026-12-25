import type { RemoteQuery } from '$app/server'

// COLLECTIONS.LIST-9, STORAGE.BROWSER-15
async function askAgain<T> (request: RemoteQuery<T>): Promise<T> {
  await request.refresh()
  return await request
}

export { askAgain }
