import { fail, redirect, type RequestEvent } from '@sveltejs/kit'
import { submitSignIn, startAgain } from '#lib/script/auth/signIn.server.js'
import { loginPage } from '#lib/script/auth/loginPage.server.js'
import { clientAddressOf } from '#lib/script/authorization/context.js'

// CONTRACT.SIGNIN-5
function redirectSignedIn ({ locals }: Pick<RequestEvent, 'locals'>): void {
  if (locals.user) redirect(303, '/dashboard')
}

export const load = async ({ locals, cookies, url }) => {
  redirectSignedIn({ locals })
  return { page: await loginPage(cookies, url) }
}

async function submit (event: RequestEvent) {
  redirectSignedIn(event)
  const { url, request, cookies } = event
  const form = { provider: url.searchParams.get('provider'), option: url.searchParams.get('option'), data: await request.formData() }
  const result = await submitSignIn(form, cookies, clientAddressOf(event))
  if (result.outcome === 'failed') return fail(400, { reason: result.failure, kept: result.kept })
  redirect(303, result.outcome === 'signed-in' ? '/dashboard' : '/login')
}

// CONTRACT.SIGNIN-16
async function restart (event: RequestEvent) {
  redirectSignedIn(event)
  await startAgain(event.cookies)
  redirect(303, '/login')
}

export const actions = { submit, restart }
