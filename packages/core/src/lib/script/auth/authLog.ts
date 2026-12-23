import type { RejectionReason } from '@genoacms/contracts/authentication'

// AUTHN-5

const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error)

function logProviderFailure (provider: string, error: unknown): void {
  console.error(`[genoacms:auth] provider ${provider} failed: ${messageOf(error)}`)
}

function logRejection (provider: string, reason: RejectionReason): void {
  console.warn(`[genoacms:auth] provider ${provider} rejected the sign-in: ${reason}`)
}

function logNotOffered (provider: string, error: unknown): void {
  console.error(`[genoacms:auth] provider ${provider} is not offered: ${messageOf(error)}`)
}

export { messageOf, logProviderFailure, logRejection, logNotOffered }
