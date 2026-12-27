import type { JsonValue } from './canonical.js'
import { readNode, type ReadableCompositionNode, type Read } from './compositionTree.js'

const COMPOSITION_DRAFT_DOCUMENT = 'genoacms.compositionDraft.v1'

/** A saved, unpublished composition, as the CMS signs it for a preview. */
interface CompositionDraft {
  draft: true
  name: string
  /** When it was signed, in milliseconds since the Unix epoch. */
  signedAt: number
  root: ReadableCompositionNode
}

// SDK.PREVIEW-1
const MEMBERS: ReadonlyArray<keyof CompositionDraft> = ['draft', 'name', 'signedAt', 'root']

// SDK.PREVIEW-1
const SCALARS: ReadonlyArray<[keyof CompositionDraft, (value: JsonValue) => boolean]> = [
  ['draft', value => value === true],
  ['name', value => typeof value === 'string' && value !== ''],
  ['signedAt', value => Number.isSafeInteger(value) && (value as number) >= 0]
]

const malformed = (what: string): Read<CompositionDraft> => ({ ok: false, reason: `composition-draft-malformed: ${what}` })

const hasExactMembers = (payload: JsonValue): payload is Record<string, JsonValue> =>
  typeof payload === 'object' && payload !== null && !Array.isArray(payload) &&
  Object.keys(payload).length === MEMBERS.length && MEMBERS.every(name => Object.hasOwn(payload, name))

/** Reads a verified payload as a composition draft, or says which member breaks its shape. */
const readCompositionDraft = (payload: JsonValue): Read<CompositionDraft> => {
  if (!hasExactMembers(payload)) return malformed('payload')
  const broken = SCALARS.find(([name, holds]) => !holds(payload[name]))
  if (broken !== undefined) return malformed(broken[0])
  const root = readNode(payload.root, { allowNodeUid: true })
  if (!root.ok) return malformed(`root: ${root.reason}`)
  return {
    ok: true,
    value: { draft: true, name: payload.name as string, signedAt: payload.signedAt as number, root: root.value }
  }
}

export { COMPOSITION_DRAFT_DOCUMENT, readCompositionDraft }
export type { CompositionDraft }
