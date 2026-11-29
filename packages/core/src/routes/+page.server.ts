import { logout } from '#lib/script/auth/auth.server.js'
import { buildActor } from '#lib/script/activity/entry.js'
import { clientAddressOf, withRequestIdentity } from '#lib/script/authorization/context.js'
import { redirect } from '@sveltejs/kit'

export async function load ({ locals }) {
  if (locals.user) redirect(303, '/dashboard')
}

export const actions = {
  logout: async function (event) {
    const { cookies, locals } = event
    const actor = locals.auth === undefined ? undefined : buildActor(withRequestIdentity(locals.auth, { address: clientAddressOf(event) }))
    // Awaited before redirecting: the family must be gone from storage, not merely from the browser.
    await logout(cookies, actor)
    redirect(303, '/')
  }
}
