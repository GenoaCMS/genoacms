import { defineAuthenticationAdapter } from '@genoacms/contracts'

/**
 * @param {unknown} options
 * @returns {string[]}
 */
function validate (options) {
  const o = /** @type {Record<string, unknown>} */ (options ?? {})
  const reasons = Object.keys(o).filter(key => key !== 'users').map(key => `unknown option '${key}'`)
  if (o.users === undefined) reasons.push('users is required')
  return reasons
}

/** Users who sign in in two steps: a JSON array of { subject, email, password, code, backup }. */
export default defineAuthenticationAdapter({
  runtime: '@genoacms/e2e-authentication/runtime',
  secretOptions: { users: 'json' },
  validate
})
