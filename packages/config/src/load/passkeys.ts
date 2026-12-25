import { isIP } from 'node:net'
import type { ConfigIssue } from '../errors.js'
import { isPlainObject } from '../references.js'
import { isLabel, LABEL_RULE } from '../label.js'

interface PasskeyRuleContext {
  readonly config: Record<string, unknown>
}

const INVALID = 'config/invalid-passkeys'
const STANZA = 'authentication.passkeys'
const ORIGIN_RULE = 'must be the origin people open the CMS at, such as https://cms.example.com'

const issue = (path: string, message: string): ConfigIssue => ({ code: INVALID, path, message })

const isHostName = (hostname: string): boolean => !hostname.startsWith('[') && isIP(hostname) === 0

const isSecure = ({ protocol, hostname }: URL): boolean =>
  protocol === 'https:' || (protocol === 'http:' && hostname === 'localhost')

function parsedUrl (value: string): URL | undefined {
  try {
    return new URL(value)
  } catch {
    return undefined
  }
}

function isPasskeyOrigin (value: unknown): boolean {
  if (typeof value !== 'string') return false
  const url = parsedUrl(value)
  return url !== undefined && url.origin === value && isHostName(url.hostname) && isSecure(url)
}

const MEMBER_RULES: Record<string, (value: unknown) => string | undefined> = {
  origin: value => isPasskeyOrigin(value) ? undefined : ORIGIN_RULE,
  label: value => isLabel(value) ? undefined : LABEL_RULE
}

function memberIssue (stanza: Record<string, unknown>, member: string): ConfigIssue[] {
  const reason = Object.hasOwn(MEMBER_RULES, member) ? MEMBER_RULES[member](stanza[member]) : 'is not a passkey setting'
  return reason === undefined ? [] : [issue(`${STANZA}.${member}`, reason)]
}

const membersOf = (stanza: Record<string, unknown>): string[] => [...new Set(['origin', ...Object.keys(stanza)])]

/** The rules of `configuration.md` CONFIG.LOADER-25. */
function passkeyIssues (ctx: PasskeyRuleContext): ConfigIssue[] {
  const authentication = ctx.config.authentication
  if (!isPlainObject(authentication) || !Object.hasOwn(authentication, 'passkeys')) return []
  const stanza = authentication.passkeys
  if (!isPlainObject(stanza)) return [issue(STANZA, 'must be an object')]
  return membersOf(stanza).flatMap(member => memberIssue(stanza, member))
}

export { passkeyIssues }
