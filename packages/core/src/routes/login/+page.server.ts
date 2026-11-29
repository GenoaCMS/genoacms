import { isString } from '#lib/script/utils.js'
import { fail, redirect } from '@sveltejs/kit'
import { login, SignInError } from '#lib/script/auth/auth.server.js'
import { clientAddressOf } from '#lib/script/authorization/context.js'

export const load = async ({ locals }) => {
  if (locals.user) redirect(303, '/dashboard')
}

export const actions = {
  default: async (event) => {
    const { request, cookies } = event
    const data = await request.formData()
    const username = data.get('username')
    const password = data.get('password')
    if (!isString(username) || !isString(password)) return fail(403, { reason: 'missing-credentials' })
    try {
      await login(username, password, cookies, clientAddressOf(event))
    } catch (error) {
      if (error instanceof SignInError) return fail(400, { reason: error.code })
      throw error
    }
    redirect(303, '/dashboard')
  }
}
