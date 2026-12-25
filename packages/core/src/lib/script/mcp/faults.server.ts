import { randomUUID } from 'node:crypto'
import { HostError } from '@genoacms/config/host'
import { isStorageAccessDenied } from '@genoacms/contracts/storage'
import { causeChain, failingServiceOf, type Service } from '#lib/script/failingService.server.js'
import { logErrorWithId } from '#lib/script/serverErrors.server.js'
import { startsWithCode } from './refusals'

interface FailureRow {
  fits: (error: unknown) => boolean
  message: string
}

interface Link {
  name?: unknown
  message?: unknown
  code?: unknown
}

const NETWORK_CODES = [
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'EPIPE', 'EHOSTUNREACH', 'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT', 'UND_ERR_SOCKET'
] as const

const SIGNING_CODES = [
  'signing/current-key-unavailable', 'registry/current-missing', 'registry/unusable', 'registry/unusable-after-race',
  'registry/unreadable-after-write', 'root-key/seed-not-base64', 'root-key/seed-wrong-size',
  'subordinate-key/seed-not-base64', 'subordinate-key/seed-wrong-size', 'subordinate-key/seed-mismatch',
  'subordinate-key/id-collision', 'registry/key-file-conflict', 'registry-sequence/unreadable'
] as const

const ADVICE = 'A change may have been made all the same, so read the object again before you repeat it.'

const someCause = (matches: (link: Link) => boolean) => (error: unknown): boolean =>
  [...causeChain(error)].some(matches)

const states = (link: Link, code: string): boolean =>
  typeof link.message === 'string' && startsWithCode(link.message, code)

const isPlainError = (link: Link): boolean => Object.getPrototypeOf(link) === Error.prototype

const isPlainErrorStating = (code: string) => (link: Link): boolean => isPlainError(link) && states(link, code)

const isSigningFailure = (link: Link): boolean =>
  SIGNING_CODES.some(code => link.message === code || states(link, code))

const isHostError = (link: Link): boolean => link instanceof HostError

const isMisconfigured = (error: unknown): boolean =>
  failingServiceOf(error) === 'configuration' || someCause(isHostError)(error)

const isNetworkFailure = (link: Link): boolean =>
  link.name === 'TimeoutError' || NETWORK_CODES.some(code => link.code === code)

const failedIn = (service: Service) => (error: unknown): boolean => failingServiceOf(error) === service

const unreachable = (service: Service): FailureRow => ({
  fits: error => failedIn(service)(error) && someCause(isNetworkFailure)(error),
  message: `tools/failed: The ${service} could not be reached. It may be a short outage. ${ADVICE}`
})

// AGENT.ENDPOINT-4, AGENT.D-10
const FAILURE_ROWS: FailureRow[] = [
  {
    fits: someCause(link => link.name === 'UnsupportedQueryError'),
    message: 'database/unsupported-query: The database needs an index for this query.'
  },
  {
    fits: isStorageAccessDenied,
    message: 'storage/access-denied: The storage service refused access. Ask an administrator to check the storage permissions.'
  },
  {
    fits: someCause(isPlainErrorStating('collection/unverifiable')),
    message: 'collection/unverifiable: The signature of the collection\'s definition could not be verified. An administrator has to sign it again.'
  },
  {
    fits: someCause(isPlainErrorStating('collection/unsearchable-field')),
    message: 'collection/unsearchable-field: The collection\'s definition marks a field that cannot be searched. A developer has to correct it.'
  },
  {
    fits: someCause(link => states(link, 'security-policy/damaged')),
    message: 'security-policy/damaged: The security policy is damaged. An administrator has to rewrite it on /configuration/security.'
  },
  {
    fits: isMisconfigured,
    message: 'tools/failed: A service of the CMS is misconfigured, or a secret it needs cannot be read. An administrator has to check the configuration.'
  },
  {
    fits: someCause(isSigningFailure),
    message: 'tools/failed: The signing keys of the CMS cannot be used. An administrator has to check them.'
  },
  unreachable('storage service'),
  unreachable('database'),
  unreachable('secret store'),
  {
    fits: failedIn('storage service'),
    message: `tools/failed: The storage service did not complete the request. It may be unavailable or overloaded. ${ADVICE}`
  },
  {
    fits: failedIn('database'),
    message: `tools/failed: The database did not complete the request. It may be unavailable, or it may refuse the data or the query. ${ADVICE}`
  },
  {
    fits: failedIn('secret store'),
    message: 'tools/failed: The secret store did not complete the request. It may be unavailable, or it may refuse access. An administrator has to check it.'
  },
  {
    fits: () => true,
    message: 'tools/failed: An unexpected error occurred. The server log holds the cause.'
  }
]

const messageFor = (error: unknown): string => FAILURE_ROWS.find(row => row.fits(error))!.message

function logFailure (toolName: string, error: unknown, errorId: string): void {
  console.error(`[genoacms:mcp] [${errorId}] ${toolName} failed`)
  logErrorWithId(error, errorId)
}

/** Logs the error under a new reference and returns the text the agent gets (AGENT.ENDPOINT-4). */
function reportFault (toolName: string, error: unknown): string {
  const errorId = randomUUID()
  logFailure(toolName, error, errorId)
  return `${messageFor(error)} Reference: ${errorId}`
}

export { reportFault }
