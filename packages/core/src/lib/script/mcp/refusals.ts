import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'
import { ConflictError, UnversionedError } from '#lib/script/components/conflict.js'
import { ComponentCodeError, ComponentDiffError, NoSuchComponentError } from '#lib/script/components/editor/errors.js'
import {
  DuplicateAttributeNameError,
  PropNameError,
  ReservedAttributeNameError
} from '#lib/script/components/componentHeader/component/attributeNames.js'
import { CompositionEditError } from '#lib/script/components/composition/edits.js'
import { ComponentInUseError } from '#lib/script/components/composition/tree/dependents.server.js'
import { PublicationPayloadError } from '#lib/script/components/publication/payload.js'
import { DocumentNotFoundError, DocumentValidationError } from '#lib/script/database/errors.js'
import { InternalReadOnlyError } from '#lib/script/storage/user.server.js'

/** A refusal a tool raises itself (AGENT.ENDPOINT-4). `message` starts with `code`. */
class ToolRefusal extends Error {
  readonly code: string

  constructor (code: string, message: string) {
    super(message)
    this.name = 'ToolRefusal'
    this.code = code
  }
}

// AGENT.ENDPOINT-4, AGENT.D-9
const REFUSAL_CLASSES = [
  ToolRefusal, PermissionDeniedError, ConflictError, UnversionedError,
  NoSuchComponentError, ComponentDiffError, ComponentCodeError, ComponentInUseError,
  DuplicateAttributeNameError, ReservedAttributeNameError, PropNameError, PublicationPayloadError,
  CompositionEditError, DocumentValidationError, DocumentNotFoundError, InternalReadOnlyError
]

// AGENT.ENDPOINT-4, AGENT.D-9
const REFUSAL_CODES = [
  'documents/unreadable-field', 'database/invalid-query', 'database/key-immutable',
  'database/unsupported-value'
] as const

/** Whether the message starts with the code, followed by `: `. */
const startsWithCode = (message: string, code: string): boolean => message.startsWith(`${code}: `)

const isDeclaredRefusal = (error: Error): boolean =>
  REFUSAL_CLASSES.some(refusal => error instanceof refusal) ||
  REFUSAL_CODES.some(code => startsWithCode(error.message, code))

/** The refusal's message, or `undefined` for an unexpected failure. */
function refusalText (error: unknown): string | undefined {
  return error instanceof Error && isDeclaredRefusal(error) ? error.message : undefined
}

export { ToolRefusal, refusalText, startsWithCode }
