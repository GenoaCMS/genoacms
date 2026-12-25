import { defineRuntime } from '@genoacms/contracts'
import { passwordSignIn } from '@genoacms/contracts/authentication'
import type { Adapter, Challenge, Identity, Option, Rejection, Submission } from '@genoacms/contracts/authentication'
import { GoogleAuth } from 'google-auth-library'
import type { GcpIdentityPlatformOptions } from './descriptor.js'

/**
 * The GenoaCMS `authentication` service backed by Identity Platform, or plain Firebase
 * Authentication: one service behind one API (GCP.U-10). Users are managed there, not in the CMS.
 */

const ENDPOINT = 'https://identitytoolkit.googleapis.com/v1/accounts'
// GCP.SIGNIN-11
const FINALIZE = 'https://identitytoolkit.googleapis.com/v2/accounts/mfaSignIn:finalize'
const APP_OPTION = 'totp:'
const SCOPE = 'https://www.googleapis.com/auth/identitytoolkit'
// GCP.SIGNIN-2
const TIMEOUT_MS = 10_000
// GCP.SIGNIN-5
const CREDENTIAL_CODES = new Set(['INVALID_LOGIN_CREDENTIALS', 'EMAIL_NOT_FOUND', 'INVALID_PASSWORD', 'INVALID_EMAIL', 'MISSING_PASSWORD', 'USER_DISABLED'])
// GCP.SIGNIN-6
const THROTTLED_CODE = 'TOO_MANY_ATTEMPTS_TRY_LATER'
// GCP.SIGNIN-6, GCP.SIGNIN-11
const THROTTLED_CODES = new Set([THROTTLED_CODE, 'QUOTA_EXCEEDED'])
// GCP.SIGNIN-11
const WRONG_CODE_CODE = 'INVALID_CODE'
// GCP.SIGNIN-11, GCP.S-1g
const EXPIRED_CODES = new Set(['TOTP_CHALLENGE_TIMEOUT', 'INVALID_PENDING_TOKEN', 'INVALID_MFA_ENROLLMENT_ID'])
const CREDENTIALS_REJECTED: Rejection = Object.freeze({ rejected: 'credentials' })
const UNSUPPORTED_STEP: Rejection = Object.freeze({ rejected: 'unsupported-step' })
const WRONG_CODE: Rejection = Object.freeze({ rejected: 'credentials', retry: true })
const EXPIRED: Rejection = Object.freeze({ rejected: 'expired' })
const DISABLED: Rejection = Object.freeze({ rejected: 'disabled' })
// GCP.SIGNIN-3, GCP.SIGNIN-10, GCP.F-32
const MALFORMED = 'malformed response'

type JsonObject = Record<string, unknown>
interface Answer { status: number, body: unknown }
interface EnrolledApp { mfaEnrollmentId: string, displayName: unknown }

const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error)
const isObject = (value: unknown): value is JsonObject => typeof value === 'object' && value !== null && !Array.isArray(value)
const isNonEmptyString = (value: unknown): value is string => typeof value === 'string' && value !== ''

// GCP.SIGNIN-7
function providerFailed (status: number | 'network', message: string): Error {
  return new Error(`authentication/provider-failed: ${status} ${message}`)
}

function errorMessage (body: unknown): string {
  return isObject(body) && isObject(body.error) && typeof body.error.message === 'string' ? body.error.message : ''
}

// GCP.SIGNIN-5
function errorCode (body: unknown): string {
  return errorMessage(body).split(' : ')[0]
}

function parsed (text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

// GCP.SIGNIN-2
async function untilAborted<T> (work: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted()
  return await new Promise<T>((resolve, reject) => {
    const abort = (): void => { reject(signal.reason) }
    signal.addEventListener('abort', abort, { once: true })
    work.then(resolve, reject).finally(() => { signal.removeEventListener('abort', abort) })
  })
}

// GCP.SIGNIN-2, GCP.SIGNIN-7
async function send (url: URL, headers: Record<string, string>, body: object, signal: AbortSignal): Promise<Answer> {
  try {
    const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal })
    return { status: response.status, body: parsed(await response.text()) }
  } catch (error) {
    throw providerFailed('network', messageOf(error))
  }
}

// GCP.SIGNIN-4, GCP.SIGNIN-11
function missingApiKey (): Error {
  return new Error('authentication/missing-api-key: a second factor needs the option apiKey')
}

// GCP.SIGNIN-4
const isApp = (entry: unknown): entry is JsonObject & EnrolledApp =>
  isObject(entry) && isObject(entry.totpInfo) && isNonEmptyString(entry.mfaEnrollmentId)

// GCP.SIGNIN-4
function appsIn ({ mfaInfo }: JsonObject): EnrolledApp[] {
  return Array.isArray(mfaInfo) ? mfaInfo.filter(isApp) : []
}

// GCP.SIGNIN-4
function optionOf ({ mfaEnrollmentId, displayName }: EnrolledApp): Option {
  return {
    id: `${APP_OPTION}${mfaEnrollmentId}`,
    label: isNonEmptyString(displayName) ? displayName : 'Authenticator app',
    step: { kind: 'form', fields: [{ name: 'code', label: 'Code from the app', type: 'code' }] }
  }
}

// GCP.SIGNIN-4
function challengeOf ({ mfaPendingCredential }: JsonObject, apps: EnrolledApp[]): Challenge {
  if (!isNonEmptyString(mfaPendingCredential)) throw providerFailed(200, MALFORMED)
  return { options: apps.map(optionOf), state: mfaPendingCredential }
}

// GCP.SIGNIN-4
function nextStep (body: JsonObject, canComplete: boolean): Challenge | Rejection {
  const apps = appsIn(body)
  if (apps.length === 0) return UNSUPPORTED_STEP
  if (!canComplete) throw missingApiKey()
  return challengeOf(body, apps)
}

// GCP.SIGNIN-3, GCP.SIGNIN-4, GCP.SIGNIN-8
function signedIn (body: unknown, canComplete: boolean): Identity | Challenge | Rejection {
  if (!isObject(body)) throw providerFailed(200, MALFORMED)
  if (body.mfaPendingCredential !== undefined) return nextStep(body, canComplete)
  if (!isNonEmptyString(body.localId) || !isNonEmptyString(body.email)) throw providerFailed(200, MALFORMED)
  return { subject: body.localId, email: body.email }
}

// GCP.SIGNIN-5, GCP.SIGNIN-6, GCP.SIGNIN-7
function refused ({ status, body }: Answer): Rejection {
  const code = errorCode(body)
  if (status === 400 && CREDENTIAL_CODES.has(code)) return CREDENTIALS_REJECTED
  if (status === 400 && code === THROTTLED_CODE) throw new Error('authentication/throttled')
  throw providerFailed(status, errorMessage(body))
}

// GCP.SIGNIN-11
function refusedCode ({ status, body }: Answer): Rejection {
  const code = errorCode(body)
  if (status === 400 && code === WRONG_CODE_CODE) return WRONG_CODE
  if (status === 400 && EXPIRED_CODES.has(code)) return EXPIRED
  if (status === 400 && THROTTLED_CODES.has(code)) throw new Error('authentication/throttled')
  throw providerFailed(status, errorMessage(body))
}

// GCP.SIGNIN-11
function subjectOf (idToken: unknown): string | undefined {
  if (typeof idToken !== 'string') return undefined
  const payload = parsed(Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString('utf8'))
  return isObject(payload) && isNonEmptyString(payload.sub) ? payload.sub : undefined
}

// GCP.SIGNIN-11
const isAppOption = (option: string): boolean => option.startsWith(APP_OPTION) && option !== APP_OPTION

// GCP.SIGNIN-10
function foundIn (body: unknown): Identity | null {
  if (!isObject(body)) throw providerFailed(200, MALFORMED)
  if (body.users === undefined) return null
  if (!Array.isArray(body.users)) throw providerFailed(200, MALFORMED)
  const user: unknown = body.users[0]
  if (user === undefined) return null
  if (!isObject(user) || !isNonEmptyString(user.localId)) throw providerFailed(200, MALFORMED)
  if (user.disabled === true || typeof user.email !== 'string') return null
  return { subject: user.localId, email: user.email }
}

export default defineRuntime<GcpIdentityPlatformOptions, Adapter>({
  create ({ projectId, tenantId, apiKey, credentials }): Adapter {
    const auth = new GoogleAuth({ scopes: [SCOPE], projectId, ...(credentials === undefined ? {} : { credentials }) })
    const tenant = tenantId === undefined ? {} : { tenantId }

    // GCP.SIGNIN-7
    async function accessToken (signal: AbortSignal): Promise<string> {
      try {
        const token = await untilAborted(auth.getAccessToken(), signal)
        if (typeof token !== 'string' || token === '') throw new Error('no access token')
        return token
      } catch (error) {
        throw providerFailed('network', messageOf(error))
      }
    }

    async function withToken (signal: AbortSignal): Promise<Record<string, string>> {
      return { 'content-type': 'application/json', authorization: `Bearer ${await accessToken(signal)}` }
    }

    // GCP.SIGNIN-2
    async function signInRequest (signal: AbortSignal): Promise<{ url: URL, headers: Record<string, string> }> {
      const url = new URL(`${ENDPOINT}:signInWithPassword`)
      if (apiKey === undefined) return { url, headers: await withToken(signal) }
      url.searchParams.set('key', apiKey)
      return { url, headers: { 'content-type': 'application/json' } }
    }

    // GCP.SIGNIN-2
    async function authenticate (email: string, password: string): Promise<Identity | Challenge | Rejection> {
      const signal = AbortSignal.timeout(TIMEOUT_MS)
      const { url, headers } = await signInRequest(signal)
      const answer = await send(url, headers, { email, password, returnSecureToken: true, ...tenant }, signal)
      return answer.status === 200 ? signedIn(answer.body, apiKey !== undefined) : refused(answer)
    }

    // GCP.SIGNIN-10
    async function getIdentity (subject: string): Promise<Identity | null> {
      const signal = AbortSignal.timeout(TIMEOUT_MS)
      const answer = await send(new URL(`${ENDPOINT}:lookup`), await withToken(signal), { localId: [subject], targetProjectId: projectId, ...tenant }, signal)
      if (answer.status !== 200) throw providerFailed(answer.status, errorMessage(answer.body))
      return foundIn(answer.body)
    }

    // GCP.SIGNIN-11
    async function sendCode (key: string, { option, values, state }: Submission): Promise<Answer> {
      const url = new URL(FINALIZE)
      url.searchParams.set('key', key)
      return await send(url, { 'content-type': 'application/json' }, {
        mfaPendingCredential: state,
        mfaEnrollmentId: option.slice(APP_OPTION.length),
        totpVerificationInfo: { verificationCode: values.code },
        ...tenant
      }, AbortSignal.timeout(TIMEOUT_MS))
    }

    // GCP.SIGNIN-11
    async function finalizeWithApp (submission: Submission): Promise<Identity | Rejection> {
      if (apiKey === undefined) throw missingApiKey()
      if (submission.values.code === '') return WRONG_CODE
      const answer = await sendCode(apiKey, submission)
      if (answer.status !== 200) return refusedCode(answer)
      const subject = isObject(answer.body) ? subjectOf(answer.body.idToken) : undefined
      if (subject === undefined) throw providerFailed(200, MALFORMED)
      return await getIdentity(subject) ?? DISABLED
    }

    const password = passwordSignIn(authenticate)

    return {
      signIn: password.signIn,
      respond: async submission => isAppOption(submission.option) ? await finalizeWithApp(submission) : await password.respond(submission),
      getIdentity
    }
  }
})
