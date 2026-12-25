import { isLabel } from '@genoacms/config'

// PASSKEYS.KEY-1

interface Passkey { id: string, publicKey: string, name: string, addedAt: number }
interface Person { email?: string, passkeys: Passkey[], link?: { tokenHash: string, expiresAt: number }, endedAt?: number }
interface PasskeyDocument { sequence: number, endedAt: number, people: Record<string, Person> }

type ParsedDocument = { ok: true, document: PasskeyDocument } | { ok: false, reason: string }

type ProblemFinder = (value: unknown) => string | undefined

interface Shape {
  required: Record<string, ProblemFinder>
  optional?: Record<string, ProblemFinder>
}

const BASE64URL = /^[A-Za-z0-9_-]+$/
const TOKEN_HASH = /^[0-9a-f]{64}$/
const FORBIDDEN_SUBJECTS: ReadonlySet<string> = new Set(['', '__proto__', 'constructor', 'prototype'])

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const problemUnless = (holds: (value: unknown) => boolean, reason: string): ProblemFinder =>
  value => holds(value) ? undefined : reason

const text = problemUnless(value => typeof value === 'string', 'must be a string')
const time = problemUnless(value => Number.isSafeInteger(value) && (value as number) >= 0, 'must be a time: an integer from 0')
const sequence = problemUnless(value => Number.isSafeInteger(value) && (value as number) >= 1, 'must be a safe integer from 1')
const bytes = problemUnless(value => typeof value === 'string' && BASE64URL.test(value), 'must be non-empty base64url')
const tokenHash = problemUnless(value => typeof value === 'string' && TOKEN_HASH.test(value), 'must be 64 lowercase hexadecimal digits')
const passkeyName = problemUnless(isLabel, 'must be a name on one line, of 1 to 64 characters, without surrounding whitespace')

const firstOf = (problems: Array<string | undefined>): string | undefined =>
  problems.find(problem => problem !== undefined)

const at = (place: string, problem: string | undefined): string | undefined =>
  problem === undefined ? undefined : `${place}: ${problem}`

function memberProblem (value: Record<string, unknown>, member: string, { required, optional = {} }: Shape): string | undefined {
  if (Object.hasOwn(required, member)) return required[member](value[member])
  if (Object.hasOwn(optional, member)) return optional[member](value[member])
  return 'is not a known member'
}

const object = (shape: Shape): ProblemFinder => value => {
  if (!isObject(value)) return 'must be an object'
  const members = new Set([...Object.keys(shape.required), ...Object.keys(value)])
  return firstOf([...members].map(member => at(member, memberProblem(value, member, shape))))
}

const list = (each: ProblemFinder): ProblemFinder => value => {
  if (!Array.isArray(value)) return 'must be a list'
  return firstOf(value.map((item, index) => at(String(index), each(item))))
}

const passkey = object({ required: { id: bytes, publicKey: bytes, name: passkeyName, addedAt: time } })

const link = object({ required: { tokenHash, expiresAt: time } })

const person = object({ required: { passkeys: list(passkey) }, optional: { email: text, link, endedAt: time } })

function subjectProblem ([subject, value]: [string, unknown]): string | undefined {
  if (FORBIDDEN_SUBJECTS.has(subject)) return `'${subject}' cannot be a subject`
  return at(subject, person(value))
}

const people: ProblemFinder = value => isObject(value)
  ? firstOf(Object.entries(value).map(subjectProblem))
  : 'must be an object'

const shape = object({ required: { sequence, endedAt: time, people } })

function repeatedIdProblem ({ people }: PasskeyDocument): string | undefined {
  const ids = Object.values(people).flatMap(({ passkeys }) => passkeys.map(({ id }) => id))
  return new Set(ids).size === ids.length ? undefined : 'a passkey id is there twice'
}

/** PASSKEYS.KEY-1. Refuses unknown members, never drops them. */
function parsePasskeyDocument (payload: unknown): ParsedDocument {
  const reason = shape(payload) ?? repeatedIdProblem(payload as PasskeyDocument)
  return reason === undefined ? { ok: true, document: payload as PasskeyDocument } : { ok: false, reason }
}

/** `sequence` 0, nobody. What an instance without a stored document reads (PASSKEYS.KEY-2). */
const emptyDocument = (): PasskeyDocument => ({ sequence: 0, endedAt: 0, people: {} })

/** Only a member of the document's own, never an inherited one. */
function personOf (document: PasskeyDocument, subject: string): Person | undefined {
  return Object.hasOwn(document.people, subject) ? document.people[subject] : undefined
}

export { parsePasskeyDocument, emptyDocument, personOf }
export type { Passkey, PasskeyDocument }
