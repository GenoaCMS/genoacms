import { error, fail, redirect, type Cookies, type RequestEvent } from '@sveltejs/kit'
import { buildActor } from '#lib/script/activity/entry.js'
import { logout, ownSession, type OwnSession } from '#lib/script/auth/auth.server.js'
import { PASSKEY_PROVIDER } from '#lib/script/auth/configuredProviders.server.js'
import type { AuthContext } from '#lib/script/authorization/context.js'
import { requireAuthContext } from '#lib/script/authorization/request.server.js'
import { host } from '#lib/script/host.server.js'
import { credentialOf } from '#lib/script/passkeys/credentialOf.js'
import { isString } from '#lib/script/utils.js'
import { answer } from '../answer.server'

// PKY-12, PKY-13

function ownContext (locals: App.Locals): AuthContext {
  const inPasskeySession = locals.user !== undefined && locals.user !== false && locals.user.provider === PASSKEY_PROVIDER
  if (host.passkeys === undefined || !inPasskeySession) error(404)
  return requireAuthContext(locals)
}

const ownService = async () => await import('#lib/script/passkeys/own.server.js')

const sessionOf = async (cookies: Cookies, locals: App.Locals): Promise<OwnSession | undefined> =>
  await ownSession(cookies, locals.user as { sub: string, provider: string })

function logFailure (cause: unknown): void {
  const message = cause instanceof Error ? cause.message : String(cause)
  console.error(`[genoacms:passkeys] the passkeys cannot be shown: ${message}`)
}

// PKY-3
export const load = async ({ locals, cookies }) => {
  const ctx = ownContext(locals)
  try {
    const { readOwnPasskeys } = await ownService()
    return await readOwnPasskeys(ctx, await sessionOf(cookies, locals))
  } catch (cause) {
    logFailure(cause)
    return { unavailable: true as const }
  }
}

async function signOut (cookies: Cookies, ctx: AuthContext): Promise<never> {
  await logout(cookies, buildActor(ctx))
  redirect(303, '/login?provider=passkey')
}

async function add ({ locals, cookies, request }: RequestEvent) {
  const ctx = ownContext(locals)
  const data = await request.formData()
  const submitted = { name: data.get('name'), credential: credentialOf(data.get('credential')) }
  const { addOwnPasskey } = await ownService()
  const refusal = await addOwnPasskey(ctx, await sessionOf(cookies, locals), submitted)
  if (refusal !== undefined) return fail(400, { reason: refusal })
}

async function remove ({ locals, cookies, request }: RequestEvent) {
  const ctx = ownContext(locals)
  const id = (await request.formData()).get('id')
  if (!isString(id)) return fail(400, { reason: 'passkeys/not-found' })
  const { removeOwnPasskey } = await ownService()
  const refused = await answer(async () => await removeOwnPasskey(ctx, await sessionOf(cookies, locals), id), () => undefined)
  return refused ?? await signOut(cookies, ctx)
}

async function signInAgain ({ locals, cookies }: RequestEvent) {
  return await signOut(cookies, ownContext(locals))
}

export const actions = { add, remove, signInAgain }
