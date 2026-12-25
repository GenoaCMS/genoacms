import { logout } from '#lib/script/auth/auth.server.js'
import type { Actor } from '#lib/script/activity/entry.js'
import { clientAddressOf } from '#lib/script/authorization/context.js'
import { formatHumanPrincipal } from '#lib/script/authorization/principals.js'
import { redirect } from '@sveltejs/kit'

// ACTIVITY.RECORD-3, ACTIVITY.RECORD-6
function personOf (user: App.Locals['user'], address: string): Actor | undefined {
  if (!user || typeof user.sub !== 'string' || typeof user.provider !== 'string') return undefined
  const email = typeof user.email === 'string' ? user.email : ''
  return { kind: 'person', subject: formatHumanPrincipal(user.provider, user.sub), email, address }
}

export async function load ({ locals }) {
  if (locals.user) redirect(303, '/dashboard')
}

export const actions = {
  logout: async function (event) {
    const { cookies, locals } = event
    const actor = personOf(locals.user, clientAddressOf(event))
    // Awaited before redirecting: the family must be gone from storage, not merely from the browser.
    await logout(cookies, actor)
    redirect(303, '/')
  }
}
