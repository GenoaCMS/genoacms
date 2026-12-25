import { error, fail, redirect, type RequestEvent } from '@sveltejs/kit'
import { clientAddressOf } from '#lib/script/authorization/context.js'
import { host } from '#lib/script/host.server.js'
import { credentialOf } from '#lib/script/passkeys/credentialOf.js'

// PASSKEYS.KEY-8, PASSKEYS.KEY-9, CONTRACT.SIGNIN-12

function refuseUnconfigured (): void {
  if (host.passkeys === undefined) error(404)
}

async function setupService () {
  refuseUnconfigured()
  return await import('#lib/script/passkeys/setup.server.js')
}

export const load = () => { refuseUnconfigured() }

async function open ({ request }: RequestEvent) {
  const { openSetup } = await setupService()
  const data = await request.formData()
  return await openSetup(data.get('token'))
}

async function add (event: RequestEvent) {
  const { addPasskey } = await setupService()
  const data = await event.request.formData()
  const submitted = { token: data.get('token'), name: data.get('name'), credential: credentialOf(data.get('credential')) }
  const refusal = await addPasskey(submitted, clientAddressOf(event))
  if (refusal !== undefined) return fail(400, { reason: refusal })
  redirect(303, '/login?provider=passkey')
}

export const actions = { open, add }
