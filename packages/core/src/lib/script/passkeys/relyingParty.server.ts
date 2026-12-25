import { createHash } from 'node:crypto'
import { host } from '#lib/script/host.server.js'

// PASSKEYS.KEY-5

/** The origin of the config, and its domain: what a passkey belongs to (CONFIG.LOADER-25). */
function relyingParty (): { origin: string, domain: string } {
  const { origin } = host.passkeys!
  return { origin, domain: new URL(origin).hostname }
}

/** PASSKEYS.KEY-5, 2: the SHA-256 of the UTF-8 bytes of the subject, base64url. */
function userHandleOf (subject: string): string {
  return createHash('sha256').update(subject, 'utf8').digest('base64url')
}

/** PASSKEYS.KEY-5, PASSKEYS.KEY-9: whether the browser answered inside a frame of another origin. Throws on client data that is not JSON. */
function isFromForeignFrame ({ response }: { response: { clientDataJSON: string } }): boolean {
  const clientData = JSON.parse(Buffer.from(response.clientDataJSON, 'base64url').toString('utf8'))
  return Boolean(clientData.crossOrigin)
}

export { relyingParty, userHandleOf, isFromForeignFrame }
