import { describe, it, expect, afterAll } from 'vitest'
import { randomBytes } from 'node:crypto'
import { GoogleAuth } from 'google-auth-library'
import { runAuthenticationConformance } from '@genoacms/conformance'
import type { Adapter, Challenge } from '@genoacms/contracts/authentication'
import runtime from '../../src/authentication/identity-platform/runtime.js'
import { enabled, projectId, runId } from './gcp.js'
import { unusedCodesOf } from './totp.js'

// GCP.U-10, GCP.U-11
const identityEnabled = enabled && process.env.GENOACMS_TEST_GCP_IDENTITY === '1'

const TOOLKIT = 'https://identitytoolkit.googleapis.com'
const ADMIN = `${TOOLKIT}/v1/projects/${projectId}/accounts`
// GCP.SIGNIN-11: Google accepts each code once, so a test may wait for the next ones
const CODE_TIMEOUT = 120_000
const ctx = { name: 'contract', resources: [] }

interface Throwaway { email: string, password: string, subject: string }
interface AppUser extends Throwaway { nextCode: () => Promise<string>, option: string }

const admin = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'], projectId })
const created: string[] = []

const signIn = async (provider: Adapter, email: string, password: string): Promise<unknown> =>
  await provider.respond({ option: 'password', values: { email, password } })

const signingIn = ({ subject, email, password }: Throwaway) =>
  ({ subject, email, steps: [{ option: 'password', values: { email, password } }] as [{ option: string, values: Record<string, string> }] })

const adminHeaders = async (): Promise<Record<string, string>> =>
  ({ 'content-type': 'application/json', authorization: `Bearer ${await admin.getAccessToken()}` })

async function answerOf (name: string, response: Response): Promise<Record<string, unknown>> {
  const answer = await response.json() as Record<string, unknown>
  if (!response.ok) throw new Error(`${name} ${response.status} ${JSON.stringify(answer)}`)
  return answer
}

async function call (method: string, body: object): Promise<Record<string, unknown>> {
  return await answerOf(method, await fetch(`${ADMIN}${method}`, { method: 'POST', headers: await adminHeaders(), body: JSON.stringify(body) }))
}

async function webApiKey (): Promise<string> {
  const response = await fetch(`${TOOLKIT}/admin/v2/projects/${projectId}/config`, { headers: await adminHeaders() })
  const { client } = await answerOf('config', response) as { client: { apiKey: string } }
  return client.apiKey
}

async function callAsUser (path: string, apiKey: string, body: object): Promise<Record<string, unknown>> {
  const headers = { 'content-type': 'application/json', 'x-goog-api-key': apiKey }
  return await answerOf(path, await fetch(`${TOOLKIT}/${path}`, { method: 'POST', headers, body: JSON.stringify(body) }))
}

const disable = async (localId: string): Promise<unknown> => await call(':update', { localId, disableUser: true })

async function throwaway (name: string, account: object = {}): Promise<Throwaway> {
  const email = `${name}-${runId}@genoacms-contract.example.com`
  const password = randomBytes(18).toString('base64url')
  const { localId } = await call('', { email, password, ...account }) as { localId: string }
  created.push(localId)
  return { email, password, subject: localId }
}

async function disabledThrowaway (name: string): Promise<Throwaway> {
  const user = await throwaway(name)
  await disable(user.subject)
  return user
}

async function enrolApp ({ email, password }: Throwaway, apiKey: string): Promise<() => Promise<string>> {
  const { idToken } = await callAsUser('v1/accounts:signInWithPassword', apiKey, { email, password, returnSecureToken: true })
  const { totpSessionInfo } = await callAsUser('v2/accounts/mfaEnrollment:start', apiKey, { idToken, totpEnrollmentInfo: {} }) as
    { totpSessionInfo: { sharedSecretKey: string, sessionInfo: string } }
  const nextCode = unusedCodesOf(totpSessionInfo.sharedSecretKey)
  await callAsUser('v2/accounts/mfaEnrollment:finalize', apiKey, {
    idToken, displayName: 'Contract app', totpVerificationInfo: { sessionInfo: totpSessionInfo.sessionInfo, verificationCode: await nextCode() }
  })
  return nextCode
}

async function enrolmentOf (localId: string): Promise<string> {
  const { users } = await call(':lookup', { localId: [localId] }) as { users: Array<{ mfaInfo: Array<{ mfaEnrollmentId: string }> }> }
  return users[0].mfaInfo[0].mfaEnrollmentId
}

async function appUser (name: string, apiKey: string): Promise<AppUser> {
  const user = await throwaway(name, { emailVerified: true })
  const nextCode = await enrolApp(user, apiKey)
  return { ...user, nextCode, option: `totp:${await enrolmentOf(user.subject)}` }
}

/** Waits for every promise, so that nothing is still running when one of them failed. */
async function allOf<const T extends readonly unknown[]> (promises: { [K in keyof T]: Promise<T[K]> }): Promise<T> {
  await Promise.allSettled(promises)
  return await Promise.all(promises) as unknown as T
}

const deleteCreated = async (): Promise<void> => {
  await allOf(created.splice(0).map(async localId => await call(':delete', { localId })))
}

async function createFixture () {
  const apiKey = await webApiKey()
  const [identity, disabled, withApp, disabledLater] = await allOf([
    throwaway('ada'), disabledThrowaway('bob'), appUser('eve', apiKey), appUser('dan', apiKey)
  ])
  return { apiKey, identity, disabled, withApp, disabledLater }
}

const fixture = identityEnabled
  ? await createFixture().catch(async (error: unknown) => { await deleteCreated(); throw error })
  : undefined

describe.skipIf(fixture === undefined)('Identity Platform, against the real service', () => {
  const unused: Throwaway = { email: '', password: '', subject: '' }
  const unusedApp: AppUser = { ...unused, nextCode: async () => '', option: '' }
  const { apiKey, identity, disabled, withApp, disabledLater } = fixture ?? { apiKey: '', identity: unused, disabled: unused, withApp: unusedApp, disabledLater: unusedApp }
  const provider = runtime.create({ projectId }, ctx) as Adapter
  const providerWithKey = runtime.create({ projectId, apiKey }, ctx) as Adapter

  const enterCode = async ({ option }: AppUser, state: string, code: string): Promise<unknown> =>
    await providerWithKey.respond({ option, values: { code }, state })
  const wrongCodeFrom = (code: string): string => `${code.slice(0, -1)}${(Number(code.at(-1)) + 5) % 10}`

  afterAll(deleteCreated, 60_000)

  it('GCP.SIGNIN-2, GCP.SIGNIN-3: signs a user in with the runtime identity', async () => {
    expect(await signIn(provider, identity.email, identity.password)).toEqual({ subject: identity.subject, email: identity.email })
  })

  it('GCP.SIGNIN-5: a wrong password, an unknown email and a disabled user are rejected for credentials', async () => {
    expect(await signIn(provider, identity.email, `${identity.password}-wrong`)).toEqual({ rejected: 'credentials' })
    expect(await signIn(provider, `nobody-${runId}@genoacms-contract.example.com`, identity.password)).toEqual({ rejected: 'credentials' })
    expect(await signIn(provider, disabled.email, disabled.password)).toEqual({ rejected: 'credentials' })
  })

  it('GCP.SIGNIN-7: an invalid API key is a provider failure, not a rejection', async () => {
    const keyed = runtime.create({ projectId, apiKey: 'genoacms-contract-invalid-key' }, ctx) as Adapter
    await expect(signIn(keyed, identity.email, identity.password)).rejects.toThrow(/^authentication\/provider-failed: 400 /)
  })

  it('GCP.SIGNIN-10: looks a user up, and finds neither an unknown nor a disabled one', async () => {
    expect(await provider.getIdentity(identity.subject)).toEqual({ subject: identity.subject, email: identity.email })
    expect(await provider.getIdentity(`nobody${runId}`)).toBeNull()
    expect(await provider.getIdentity(disabled.subject)).toBeNull()
  })

  it('GCP.SIGNIN-4, GCP.SIGNIN-11: a code from an app completes the sign-in', async () => {
    const challenge = await signIn(providerWithKey, withApp.email, withApp.password) as Challenge
    expect(challenge).toEqual({
      options: [{ id: withApp.option, label: 'Contract app', step: { kind: 'form', fields: [{ name: 'code', label: 'Code from the app', type: 'code' }] } }],
      state: expect.any(String)
    })
    const code = await withApp.nextCode()
    expect(await enterCode(withApp, challenge.state, wrongCodeFrom(code))).toEqual({ rejected: 'credentials', retry: true })
    expect(await enterCode(withApp, challenge.state, '')).toEqual({ rejected: 'credentials', retry: true })
    expect(await enterCode(withApp, challenge.state, code)).toEqual({ subject: withApp.subject, email: withApp.email })
  }, CODE_TIMEOUT)

  it('GCP.SIGNIN-4: without an API key the user\'s sign-in names the missing option', async () => {
    await expect(signIn(provider, withApp.email, withApp.password)).rejects.toThrow(/^authentication\/missing-api-key: a second factor needs the option apiKey$/)
  })

  it('GCP.SIGNIN-11: an account disabled after the password is refused', async () => {
    const { state } = await signIn(providerWithKey, disabledLater.email, disabledLater.password) as Challenge
    await disable(disabledLater.subject)
    expect(await enterCode(disabledLater, state, await disabledLater.nextCode())).toEqual({ rejected: 'disabled' })
  }, CODE_TIMEOUT)

  it('GCP.SIGNIN-11: a pending credential Google does not know is expired', async () => {
    expect(await enterCode(withApp, 'nonsense', '123456')).toEqual({ rejected: 'expired' })
  })

  describe('CONTRACT.CONFORMANCE-4: Identity Platform conformance', () => {
    if (fixture === undefined) return
    const { steps, ...known } = signingIn(withApp)
    const codeStep = { option: withApp.option, values: async () => ({ code: await withApp.nextCode() }) }
    runAuthenticationConformance(providerWithKey, {
      identity: signingIn(identity),
      disabled: signingIn(disabled),
      severalSteps: { ...known, steps: [...steps, codeStep] }
    }, { runs: 5 })
  })
})
