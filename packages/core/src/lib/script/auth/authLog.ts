import type { RejectionReason } from '@genoacms/contracts/authentication'
import { messageOf } from '#lib/script/utils.js'

// CONTRACT.SIGNIN-5

function logProviderFailure (provider: string, error: unknown): void {
  console.error(`[genoacms:auth] provider ${provider} failed: ${messageOf(error)}`)
}

function logRejection (provider: string, reason: RejectionReason): void {
  console.warn(`[genoacms:auth] provider ${provider} rejected the sign-in: ${reason}`)
}

function logNotOffered (provider: string, error: unknown): void {
  console.error(`[genoacms:auth] provider ${provider} is not offered: ${messageOf(error)}`)
}

export { logProviderFailure, logRejection, logNotOffered }
