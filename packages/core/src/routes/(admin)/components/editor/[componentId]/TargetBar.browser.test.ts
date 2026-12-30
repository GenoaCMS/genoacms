import { describe, it, expect, vi, afterEach } from 'vitest'
import { flushSync, mount, unmount, type Component } from 'svelte'
import { page, userEvent } from 'vitest/browser'

const commands = vi.hoisted(() => ({
  addComponentTarget: vi.fn(async (_change: unknown) => ({ status: 'success', text: 'Target added', version: '2' })),
  removeComponentTarget: vi.fn(async (_change: unknown) => ({ status: 'success', text: 'Target removed', version: '2' }))
}))
const goto = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => {}))
const confirmation = vi.hoisted(() => vi.fn(async (_question: string) => ({ isConfirmed: false })))

vi.mock('$app/forms', () => ({ applyAction: vi.fn(), enhance: () => ({ destroy: () => {} }) }))
vi.mock('$app/navigation', () => ({ afterNavigate: vi.fn(), beforeNavigate: vi.fn(), goto, invalidate: vi.fn(), invalidateAll: vi.fn() }))
vi.mock('$app/state', () => ({ page: { data: { grants: [{ permission: '*', resource: '*' }] }, url: new URL('http://localhost/components/editor/hero') } }))
vi.mock('./save.remote.js', () => ({ saveComponentRemote: { enhance: () => ({}), fields: { uid: { as: () => ({}) }, body: { as: () => ({}) }, target: { as: () => ({}) }, version: { as: () => ({}) } } } }))
vi.mock('./targets.remote.js', () => commands)
vi.mock('#lib/script/alert.svelte.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('#lib/script/alert.svelte.js')>(),
  confirmationModal: confirmation
}))
vi.mock('./delete.remote.js', () => ({ deleteComponentRemote: { enhance: () => ({}), fields: { uid: { as: () => ({}) }, name: { as: () => ({}) } } } }))

const { default: EditorPage } = await import('./+page.svelte')

let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  goto.mockClear()
  confirmation.mockReset()
  commands.addComponentTarget.mockClear()
  commands.removeComponentTarget.mockClear()
})

interface Shown { held: string[], addable: string[], target?: string }

function show ({ held, addable, target = held[0] }: Shown): void {
  const targets = Object.fromEntries(held.map(platform => [platform, { body: `body of ${platform}`, publishedBody: '', publishedSignature: '' }]))
  mounted = mount(EditorPage as unknown as Component<Record<string, unknown>>, {
    target: document.body,
    props: {
      data: {
        component: { uid: 'hero', name: 'Hero' },
        componentDefinition: { uid: 'hero', language: 'test', targets },
        signature: { text: 'export default function component ()', diagnostics: [] },
        version: '1',
        historyLength: 0,
        futureLength: 0,
        target,
        targets: held,
        addable
      }
    }
  })
  flushSync()
}

const link = (platform: string) => page.getByRole('link', { name: new RegExp(`\\b${platform}\\b`) })
const addButton = (platform: string) => page.getByRole('button', { name: new RegExp(`\\b${platform}\\b`) })
const removeButton = () => page.getByRole('button', { name: 'Remove target' })
const address = (): string => String(goto.mock.calls.at(-1)?.[0])

async function editBody (): Promise<void> {
  const content = document.querySelector('.cm-content') as HTMLElement
  await userEvent.click(content)
  await userEvent.keyboard('edited')
  flushSync()
}

describe('the target bar', () => {
  it('COMPONENTS.CODE-7: with one platform there is nothing to choose', async () => {
    show({ held: ['first'], addable: [] })

    await expect.element(page.getByRole('heading', { name: /Component: Hero/ })).toBeVisible()
    await expect.element(link('first')).not.toBeInTheDocument()
    await expect.element(removeButton()).not.toBeInTheDocument()
  })

  it('COMPONENTS.CODE-7, COMPONENTS.CODE-4: a component left with a dropped target can be mended', async () => {
    show({ held: ['gone'], addable: ['first'] })

    await expect.element(addButton('first')).toBeEnabled()
  })

  it('COMPONENTS.CODE-4: targets cannot be changed while the body is unsaved', async () => {
    show({ held: ['first', 'second'], addable: ['third'] })
    await expect.element(addButton('third')).toBeEnabled()
    await expect.element(removeButton()).toBeEnabled()

    await editBody()

    await expect.element(addButton('third')).toBeDisabled()
    await expect.element(removeButton()).toBeDisabled()
  })

  it('COMPONENTS.CODE-7: undo and redo keep the target shown', async () => {
    show({ held: ['first', 'second'], addable: [], target: 'second' })

    await expect.element(link('second')).toBeVisible()
    const actions = [...document.querySelectorAll('form')].map(form => form.getAttribute('action'))
    expect(actions).toEqual(expect.arrayContaining(['?/undo&target=second', '?/redo&target=second']))
  })

  it('COMPONENTS.CODE-4: the only target left cannot be removed', async () => {
    show({ held: ['first'], addable: ['second'] })

    await expect.element(addButton('second')).toBeVisible()
    await expect.element(removeButton()).not.toBeInTheDocument()
  })

  it('COMPONENTS.CODE-7, COMPONENTS.CODE-4: a target is added, then shown', async () => {
    show({ held: ['first'], addable: ['second'] })

    await addButton('second').click()

    await expect.poll(() => commands.addComponentTarget.mock.calls).toEqual([[{ uid: 'hero', target: 'second', version: '1' }]])
    await expect.poll(address).toContain('target=second')
  })

  it('COMPONENTS.CODE-7, COMPONENTS.CODE-4: removing asks first', async () => {
    confirmation.mockResolvedValue({ isConfirmed: false })
    show({ held: ['first', 'second'], addable: [], target: 'first' })

    await removeButton().click()

    await expect.poll(() => confirmation.mock.calls).toEqual([['Remove the target first and its code?']])
    expect(commands.removeComponentTarget).not.toHaveBeenCalled()

    confirmation.mockResolvedValue({ isConfirmed: true })
    await removeButton().click()

    await expect.poll(() => commands.removeComponentTarget.mock.calls).toEqual([[{ uid: 'hero', target: 'first', version: '1' }]])
    await expect.poll(address).toContain('target=second')
  })
})
