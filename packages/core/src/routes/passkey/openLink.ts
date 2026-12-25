import { deserialize } from '$app/forms'
import type { SetupPage } from '#lib/script/passkeys/setup.server.js'

// PASSKEYS.KEY-8

const UNAVAILABLE: SetupPage = { kind: 'unavailable' }

async function posted (token: string): Promise<SetupPage> {
  const response = await fetch('?/open', {
    method: 'POST',
    headers: { accept: 'application/json', 'x-sveltekit-action': 'true' },
    body: new URLSearchParams({ token })
  })
  const result = deserialize(await response.text())
  return result.type === 'success' ? result.data as unknown as SetupPage : UNAVAILABLE
}

/** Asks the server what the link of `token` opens. Never rejects. */
async function openLink (token: string): Promise<SetupPage> {
  try {
    return await posted(token)
  } catch {
    return UNAVAILABLE
  }
}

export { openLink }
