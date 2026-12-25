import { sha256 } from '@noble/hashes/sha2.js'

// SIGNING.ENVELOPE-2, SDK.D-22

type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue }

class CanonicalizationError extends Error {
  constructor (message: string) {
    super(message)
    this.name = 'CanonicalizationError'
  }
}

// SIGNING.ENVELOPE-2
const canonicalNumber = (value: number): string => {
  if (!Number.isFinite(value)) {
    throw new CanonicalizationError(`${String(value)} has no JSON representation`)
  }
  return JSON.stringify(value === 0 ? 0 : value)
}

// SIGNING.ENVELOPE-2
const canonicalString = (value: string): string => JSON.stringify(value)

// SIGNING.ENVELOPE-2
const sortedKeys = (value: Record<string, JsonValue>): string[] =>
  Object.keys(value).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))

const canonicalize = (value: JsonValue): string => {
  if (value === null) return 'null'
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value === 'number') return canonicalNumber(value)
  if (typeof value === 'string') return canonicalString(value)

  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`

  if (typeof value !== 'object') {
    throw new CanonicalizationError(`${typeof value} has no JSON representation`)
  }

  const object = value as Record<string, JsonValue>
  const members = sortedKeys(object).map((key) => {
    const member = object[key]
    // SIGNING.ENVELOPE-2
    if (member === undefined) {
      throw new CanonicalizationError(`member '${key}' is undefined, which JSON cannot represent`)
    }
    return `${canonicalString(key)}:${canonicalize(member)}`
  })
  return `{${members.join(',')}}`
}

/** The 32 bytes a signature is taken over. Not the canonical bytes themselves — their SHA-256. */
const digest = (value: JsonValue): Uint8Array =>
  sha256(new TextEncoder().encode(canonicalize(value)))

export { canonicalize, digest, CanonicalizationError }
export type { JsonValue }
