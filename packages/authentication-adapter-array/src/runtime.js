import { defineRuntime } from '@genoacms/contracts'
import { passwordSignIn } from '@genoacms/contracts/authentication'

// CONTRACT.SIGNIN-3, CONTRACT.SIGNIN-13
/**
 * @param {import('./config').credentialsArray} credentialsArray
 * @param {string} code
 * @param {(credentials: import('./config').Credentials) => boolean} isValid
 */
function assertEveryEntry (credentialsArray, code, isValid) {
    const invalid = credentialsArray.flatMap((credentials, index) => isValid(credentials) ? [] : [index])
    if (invalid.length === 0) return
    throw new Error(`authentication/${code}: at index ${invalid.join(', ')}`)
}

/**
 * Refuses every entry whose value an earlier entry already has, by index.
 *
 * @param {import('./config').credentialsArray} credentialsArray
 * @param {string} code
 * @param {(credentials: import('./config').Credentials) => string} valueOf
 */
function assertUnique (credentialsArray, code, valueOf) {
    const seen = new Set()
    assertEveryEntry(credentialsArray, code, credentials => {
        const value = valueOf(credentials)
        if (seen.has(value)) return false
        seen.add(value)
        return true
    })
}

/** @param {unknown} value */
const isNonEmptyString = value => typeof value === 'string' && value.length > 0

/**
 * This adapter has no provider-issued identifier to derive a subject from, so each entry
 * must declare one. Deriving it from the email would reintroduce the mutable-key problem
 * that `Identity.subject` exists to avoid, so an entry without a subject is a
 * configuration error rather than something to paper over at login time. CONTRACT.SIGNIN-4
 *
 * @param {unknown} credentialsArray
 * @returns {asserts credentialsArray is import('./config').credentialsArray}
 */
function assertValidCredentials (credentialsArray) {
    if (!Array.isArray(credentialsArray)) throw new Error('authentication/missing-credentials')
    const entries = Array.from(credentialsArray)
    assertEveryEntry(entries, 'missing-subject', credentials => isNonEmptyString(credentials?.subject))
    assertEveryEntry(entries, 'missing-email', credentials => isNonEmptyString(credentials.email))
    assertEveryEntry(entries, 'missing-password', credentials => typeof credentials.password === 'string')
    assertUnique(entries, 'duplicate-email', credentials => credentials.email)
    assertUnique(entries, 'duplicate-subject', credentials => credentials.subject)
}

/** @type {import('@genoacms/contracts/authentication').Rejection} */
const CREDENTIALS_REJECTED = Object.freeze({ rejected: 'credentials' })

/**
 * @param {import('./config').Credentials} credentials
 * @returns {import('@genoacms/contracts/authentication').Identity}
 */
function identityOf (credentials) {
    return { subject: credentials.subject, email: credentials.email }
}

/**
 * @param {import('./config').credentialsArray} credentialsArray
 */
function passwordCheckOf (credentialsArray) {
    return async (/** @type {string} */ email, /** @type {string} */ password) => {
        const credentials = credentialsArray.find(c => c.email === email)
        if (!credentials || credentials.password !== password) return CREDENTIALS_REJECTED
        return identityOf(credentials)
    }
}

/**
 * Authenticates against a fixed list of credentials, resolved from the provider's `credentials`
 * option: a JSON secret, an environment variable holding JSON, or an inline array.
 *
 * The entries are checked here rather than in the descriptor's `validate`, because only here are the
 * credentials resolved.
 */
export default defineRuntime({
    create ({ credentials: credentialsArray }) {
        assertValidCredentials(credentialsArray)

        return {
            ...passwordSignIn(passwordCheckOf(credentialsArray)), // CONTRACT.SIGNIN-13, CONTRACT.SIGNIN-14
            /**
             * @type {import('@genoacms/contracts/authentication').Adapter['getIdentity']}
             */
            async getIdentity (subject) {
                const credentials = credentialsArray.find(c => c.subject === subject)
                return credentials ? identityOf(credentials) : null
            }
        }
    }
})
