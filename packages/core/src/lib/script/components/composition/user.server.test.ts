import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Grant } from '#lib/script/authorization/grants.js'
import type { Permission } from '#lib/script/authorization/permissions.js'
import type { AuthContext } from '#lib/script/authorization/context.js'
import { memory } from '#lib/script/testing/memoryStorage.js'
import { storeComposition, storedComposition, entryPath, pointerPath } from '#lib/script/testing/componentStorage.js'
import { SLOT, OTHER_SLOT, web, wasm, frame, split, tree, entryOf, contentsOf, doesNotFit, type Tree } from '#lib/script/testing/fitComponents.js'
import { storeFitComponents } from '#lib/script/testing/fitStorage.js'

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

const realService = async () => {
  vi.doUnmock('./composition.server')
  vi.doMock('#lib/script/storage/providers.server.js', async () => (await import('#lib/script/testing/memoryStorage.js')).memoryProviders)
  vi.doMock('#lib/script/signing/keyResolution.server.js', async () => (await import('#lib/script/testing/signingKeys.js')).testKeyResolution)
  vi.resetModules()
  return await importModule('#lib/script/components/composition/user.server.js')
}

describe('adding and moving where a component does not fit', () => {
  const ADDED = 'aaaaaaaa-0000-4000-8000-000000000001'
  const everything = contextWith(['compositions:read', 'compositions:structure_edit', 'compositions:content_edit'])
  const version = (): string => memory.versionOf(entryPath('fitted')) as string
  const slotOf = (node: string, slot = SLOT): string[] => storedComposition('fitted').contents.nodes[node].data[slot].value

  beforeEach(() => {
    memory.clear()
    storeFitComponents()
  })

  const store = (root: Tree): void => { storeComposition(entryOf('fitted', root)) }

  const add = async (service: Awaited<ReturnType<typeof realService>>): Promise<unknown> =>
    await service.addUserChildNode(everything, 'fitted', version(), { parent: 'w', slot: SLOT, componentUID: web.uid })

  const move = async (service: Awaited<ReturnType<typeof realService>>, slot: string): Promise<unknown> =>
    await service.moveUserNode(everything, 'fitted', version(), { node: 'x', parent: 'w', slot })

  const WEB_UNDER_SPLIT = { code: 'compositions/does-not-fit', message: doesNotFit('web', 'split') }

  it.fails.each([
    { name: 'web added under wasm', root: tree('root', frame, [tree('w', split)]), act: add },
    {
      name: 'web moved under it',
      root: tree('root', frame, [tree('w', split), tree('x', web)]),
      act: async (service: Awaited<ReturnType<typeof realService>>) => await move(service, SLOT)
    }
  ])('AGENT.TOOL-10, AGENT.TOOL-12, COMPONENTS.COMPOSITION-25: adding and moving a node refuse what does not fit: $name', async ({ root, act }) => {
    const service = await realService()
    store(root)
    const before = memory.text(entryPath('fitted'))

    await expect(act(service)).rejects.toMatchObject(WEB_UNDER_SPLIT)

    expect(memory.text(entryPath('fitted'))).toBe(before)
  })

  it.each([
    { name: 'moved to another slot of the same node', root: tree('root', frame, [tree('w', split, [tree('x', web)])]) }
  ])('AGENT.TOOL-10, AGENT.TOOL-12, COMPONENTS.COMPOSITION-25: adding and moving a node refuse what does not fit: $name', async ({ root }) => {
    const service = await realService()
    store(root)

    await move(service, OTHER_SLOT)

    expect([slotOf('w'), slotOf('w', OTHER_SLOT)]).toEqual([[], ['x']])
  })

  it('COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-10: the permission is checked before the fit', async () => {
    const service = await realService()
    store(tree('root', frame, [tree('w', wasm)]))
    const contentEditor = contextWith(['compositions:read', 'compositions:content_edit'])
    const before = memory.reads(pointerPath(wasm.uid))

    await expect(service.saveUserCompositionContents(contentEditor, 'fitted', version(), contentsOf(tree('root', frame, [tree('w', wasm, [tree(ADDED, web)])]))))
      .rejects.toMatchObject({ permission: 'compositions:structure_edit' })

    expect(memory.reads(pointerPath(wasm.uid))).toBe(before)
  })
})
