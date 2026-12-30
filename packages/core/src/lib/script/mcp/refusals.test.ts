import { describe, it, expect, vi } from 'vitest'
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
import { importModule } from '#lib/script/testing/requests.js'

vi.mock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).memoryProviders)

interface Refusals {
  ToolRefusal: new (code: string, message: string) => Error
  refusalText: (error: unknown) => string | undefined
}

const REFUSAL_CODES = [
  'documents/unreadable-field', 'database/invalid-query', 'database/key-immutable',
  'database/unsupported-value'
]

const refusals = async (): Promise<Refusals> => await importModule<Refusals>('#lib/script/mcp/refusals.js')

const instanceOfEachClass = (ToolRefusal: Refusals['ToolRefusal']): Error[] => [
  new ToolRefusal('components/unknown-attribute', 'components/unknown-attribute: a1'),
  new PermissionDeniedError('agent:editor', 'compositions:read'),
  new ConflictError('composition home', '12'),
  new UnversionedError('composition home'),
  new NoSuchComponentError('c1', 'components/no-such-component: c1 does not exist.'),
  new ComponentDiffError('no-change', 'Nothing has changed since the last publication.'),
  new ComponentCodeError('diagnostics', 'line 1, column 2: unexpected token'),
  new ComponentInUseError([{ name: 'home', nodes: 1 }]),
  new DuplicateAttributeNameError(['title']),
  new ReservedAttributeNameError(['children']),
  new PropNameError('invalid', 'components/invalid-prop-name: "1a" is not a valid prop name.'),
  new PublicationPayloadError('publisherId', 'A component publication needs a publisherId'),
  new CompositionEditError('compositions/no-such-composition', 'compositions/no-such-composition: home'),
  new DocumentValidationError([{ instancePath: '/isA', keyword: 'type' }]),
  new DocumentNotFoundError('test', 'd'),
  new InternalReadOnlyError({ bucket: 'b', name: '.genoacms/x' })
]

describe('refusals', () => {
  it('AGENT.ENDPOINT-4: each declared class keeps its message', async () => {
    const { ToolRefusal, refusalText } = await refusals()

    for (const error of instanceOfEachClass(ToolRefusal)) {
      expect(refusalText(error), error.constructor.name).toBe(error.message)
    }
  })

  it('AGENT.ENDPOINT-4: each declared code keeps its message', async () => {
    const { refusalText } = await refusals()

    for (const code of REFUSAL_CODES) {
      expect(refusalText(new Error(`${code}: x`)), code).toBe(`${code}: x`)
    }
  })

  it('AGENT.ENDPOINT-4: an error caused by a refusal is no refusal', async () => {
    const { refusalText } = await refusals()

    expect(refusalText(new Error('outer', { cause: new ConflictError('composition home', '12') }))).toBeUndefined()
  })

  it('AGENT.ENDPOINT-4: a longer code or a missing separator is no refusal', async () => {
    const { refusalText } = await refusals()

    for (const message of ['database/invalid-query-x: y', 'database/invalid-query']) {
      expect(refusalText(new Error(message)), message).toBeUndefined()
    }
  })
})
