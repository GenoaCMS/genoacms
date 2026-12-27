import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Grant } from '#lib/script/authorization/grants.js'
import type { Permission } from '#lib/script/authorization/permissions.js'
import type { AuthContext } from '#lib/script/authorization/context.js'

/**
 * Enforcement in the user-facing composition layer.
 *
 * The property worth pinning is that **content editing and structure editing stay separate**. The
 * storage primitive underneath every one of these is the same upsert, so nothing about the data
 * distinguishes them — only the wrapper the call site chose. If the wrappers demanded the same
 * permission, or if one accepted the other's, the pair would collapse and a copywriter would be a
 * layout editor.
 *
 * The primary service is stubbed and records what reached it, so "denied" means the write never
 * happened rather than that an error surfaced somewhere.
 */

const calls: string[] = []

vi.mock('./composition.server', () => ({
  listCompositionEntries: async () => { calls.push('list'); return ['home'] },
  getCompositionEntry: async (name: string) => { calls.push(`get:${name}`); return { name } },
  saveCompositionEntry: async (composition: { name: string }) => { calls.push(`upload:${composition.name}`) },
  generateReadableCompositionTree: async (composition: { name: string }) => { calls.push(`generate:${composition.name}`) },
  setWebhookURLs: async (name: string) => { calls.push(`webhooks:${name}`) }
}))
vi.mock('#lib/script/securityPolicy/policy.server.js', () => ({
  governingPolicy: async () => {
    calls.push('policy')
    return { ok: true, policy: { webhookOrigins: ['https://hooks.test'] } }
  }
}))

vi.mock('./references.server', () => ({ requireReadableNewReferences: async () => {} }))

const { createAuthContext } = await import('#lib/script/authorization/context.js')
const { PermissionDeniedError } = await import('#lib/script/authorization/enforce.js')
const compositions = await import('./user.server')
const { importModule } = await import('#lib/script/testing/requests.js')

const grant = (permission: Permission): Grant =>
  ({ permission, resource: '*' } as Grant)

const contextWith = (permissions: Permission[]): AuthContext =>
  createAuthContext('subject-1', permissions.map(grant))

const composition = { name: 'home' } as never

beforeEach(() => {
  calls.length = 0
})

const expectDenied = async (operation: () => unknown): Promise<void> => {
  await expect(Promise.resolve().then(operation)).rejects.toBeInstanceOf(PermissionDeniedError)
  expect(calls).toEqual([])
}

describe('reading', () => {
  it('COMPONENTS.COMPOSITION-10: is denied without compositions:read', async () => {
    await expectDenied(() => compositions.listUserCompositions(contextWith([])))
    await expectDenied(() => compositions.getUserCompositionEntry(contextWith([]), 'home'))
  })

  it('COMPONENTS.COMPOSITION-10: is not implied by being able to edit', async () => {
    // Reading became a permission precisely so a role could exist that cannot open a draft.
    await expectDenied(() => compositions.getUserCompositionEntry(contextWith(['compositions:content_edit']), 'home'))
  })

  it('COMPONENTS.COMPOSITION-10: is allowed with it', async () => {
    await compositions.listUserCompositions(contextWith(['compositions:read']))
    await compositions.getUserCompositionEntry(contextWith(['compositions:read']), 'home')
    expect(calls).toEqual(['list', 'get:home'])
  })
})

describe('content and structure are separate capabilities', () => {
  it('COMPONENTS.COMPOSITION-10: lets a content editor save content', async () => {
    await compositions.saveUserCompositionContent(contextWith(['compositions:content_edit']), composition, 'v1')
    expect(calls).toEqual(['upload:home'])
  })

  it('COMPONENTS.COMPOSITION-10: does not let a content editor change the structure', async () => {
    await expectDenied(() => compositions.saveUserCompositionStructure(contextWith(['compositions:content_edit']), composition, 'v1'))
  })

  it('COMPONENTS.COMPOSITION-10: does not let a structure editor change content', async () => {
    // The upsert underneath is identical, so only the check keeps these apart.
    await expectDenied(() => compositions.saveUserCompositionContent(contextWith(['compositions:structure_edit']), composition, 'v1'))
  })

  it('COMPONENTS.COMPOSITION-10: lets a structure editor change the structure', async () => {
    await compositions.saveUserCompositionStructure(contextWith(['compositions:structure_edit']), composition, 'v1')
    expect(calls).toEqual(['upload:home'])
  })
})

describe('undo and redo', () => {
  it('COMPONENTS.COMPOSITION-10: need both editing permissions', async () => {
    // History holds changes of either kind and does not record which, so holding one is not enough:
    // a structure editor must not revert a content change they could not have made.
    await expectDenied(() => compositions.revertUserCompositionEntry(contextWith(['compositions:content_edit']), composition, 'v1'))
    await expectDenied(() => compositions.revertUserCompositionEntry(contextWith(['compositions:structure_edit']), composition, 'v1'))
  })

  it('COMPONENTS.COMPOSITION-10: are allowed to a principal holding both', async () => {
    await compositions.revertUserCompositionEntry(contextWith(['compositions:content_edit', 'compositions:structure_edit']), composition, 'v1')
    expect(calls).toEqual(['upload:home'])
  })
})

describe('generating the readable tree', () => {
  it('COMPONENTS.COMPOSITION-10: needs publish as well as the edit that produced it', async () => {
    // Publishing someone else's saved draft is still publishing.
    await expectDenied(() => compositions.generateUserReadableCompositionTree(contextWith(['compositions:content_edit']), composition))
    await expectDenied(() => compositions.generateUserReadableCompositionTree(contextWith(['compositions:publish']), composition))
  })

  it('is allowed to a principal holding both', async () => {
    await compositions.generateUserReadableCompositionTree(contextWith(['compositions:content_edit', 'compositions:publish']), composition)
    expect(calls).toEqual(['generate:home'])
  })
})

describe('setting the webhook URLs', () => {
  it('COMPONENTS.COMPOSITION-10, COMPONENTS.COMPOSITION-18: setting webhook URLs needs compositions:read and compositions:publish', async () => {
    const { setUserWebhookURLs } = await importModule('#lib/script/components/composition/user.server.js')
    const set = async (permissions: Permission[]): Promise<unknown> =>
      await setUserWebhookURLs(contextWith(permissions), 'home', 'v1', ['https://hooks.test/h'])

    await expectDenied(() => set(['compositions:publish', 'compositions:content_edit', 'compositions:structure_edit']))
    await expectDenied(() => set(['compositions:read', 'compositions:content_edit', 'compositions:structure_edit']))

    await set(['compositions:read', 'compositions:publish'])
    expect(calls).toContain('webhooks:home')
  })
})
