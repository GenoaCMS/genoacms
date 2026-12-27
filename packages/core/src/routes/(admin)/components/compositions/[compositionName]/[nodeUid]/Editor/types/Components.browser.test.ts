import { describe, it, expect, vi, afterEach } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { page } from 'vitest/browser'
import type { ComponentHeader, ComponentsAttributeType } from '#lib/script/components/componentHeader/component/types.js'
import type { AttributeData } from '#lib/script/components/composition/entry/types.js'
import { SLOT, web, wasm, both, old, frame, FIT_COMPONENTS, composableOf, tree, contentsOf, publishAgain, type Tree } from '#lib/script/testing/fitComponents.js'

const mockedPage = vi.hoisted(() => ({
  data: {
    composition: { contents: { nodes: {} as Record<string, unknown>, rootNodeUid: 'root' } },
    version: 'v1',
    composableComponents: Promise.resolve([] as Array<ComponentHeader>)
  }
}))

const toastError = vi.hoisted(() => vi.fn())

vi.mock('#lib/script/alert.svelte.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('#lib/script/alert.svelte.js')>(),
  toastError
}))
vi.mock('$app/state', () => ({ page: mockedPage }))
vi.mock('$app/forms', () => ({ enhance: () => ({ destroy: () => {} }) }))
vi.mock('$app/navigation', () => ({ goto: vi.fn(), invalidate: vi.fn() }))

const { default: Components } = await import('./Components.svelte')
const { CompositionEditorState } = await import('../../../editorState.svelte.js')
const { EDITOR_STATE } = await import('../../../editorContext.js')

let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
})

const header = (uid: string, name: string): ComponentHeader => ({
  uid,
  type: 'prebuilt',
  name,
  attributes: {},
  attributeOrder: []
})

const slotData = (allowed?: string[]): AttributeData<ComponentsAttributeType> => ({
  uid: 'slot-1',
  name: 'Children',
  type: 'components',
  schema: {
    type: 'array',
    title: 'Children',
    description: '',
    required: false,
    items: allowed === undefined ? { type: 'string' } : { type: 'string', enum: allowed }
  },
  value: []
})

function openSlot (
  composableComponents: Promise<Array<ComponentHeader>>,
  allowed?: string[],
  children: string[] = []
): void {
  mockedPage.data = {
    composition: { contents: { nodes: {}, rootNodeUid: 'root' } },
    version: 'v1',
    composableComponents
  }
  const slot = { ...slotData(allowed), value: children }
  const nodes = Object.fromEntries(children.map(uid => [uid, { uid, entryReference: 'c1', name: uid, data: {} }]))
  const editor = new CompositionEditorState({
    version: 'v1',
    composition: {
      name: 'home',
      previewURL: '',
      contents: { rootNodeUid: 'root', nodes: { root: { uid: 'root', entryReference: 'c0', name: 'Root', data: { [slot.uid]: slot } }, ...nodes } },
      history: [],
      future: [],
      lastModified: new Date(0).toISOString()
    },
    componentSchemas: [],
    canUndo: false,
    canRedo: false,
    built: false
  } as never)
  mounted = mount(Components, {
    target: document.body,
    context: new Map([[EDITOR_STATE, editor]]),
    props: {
      data: slot,
      onvalue: () => {}
    }
  })
  flushSync()
}

describe('the slot component picker', () => {
  it('COMPONENTS.PUBLICATION-7, COMPONENTS.F-29: Components slot picker shows Loading components... while pending and the error alert on failure', async () => {
    let finish!: (value: Array<ComponentHeader>) => void
    const pending = new Promise<Array<ComponentHeader>>(resolve => { finish = resolve })

    openSlot(pending)
    await page.getByRole('button', { name: 'Add component' }).click()
    await expect.element(page.getByText('Loading components...')).toBeVisible()

    finish([header('c1', 'Hero')])
    await expect.element(page.getByRole('button', { name: 'Hero' })).toBeVisible()

    unmount(mounted!)
    mounted = undefined
    document.body.innerHTML = ''

    const failed = Promise.reject(new Error('storage offline'))
    failed.catch(() => {})

    openSlot(failed)
    await page.getByRole('button', { name: 'Add component' }).click()
    await expect.element(page.getByRole('alert')).toHaveTextContent('Could not load components: storage offline')
    await expect.element(page.getByText('Nothing to compose')).not.toBeInTheDocument()
  })

  it('COMPONENTS.PUBLICATION-7, COMPONENTS.CATALOG-3, COMPONENTS.F-30, COMPONENTS.F-33: Components slot picker filters offered components by items.enum', async () => {
    const catalog = [
      header('c1', 'Hero'),
      header('c4', 'HeroBanner'),
      header('c2', 'Card'),
      header('c3', 'Footer')
    ]

    openSlot(Promise.resolve(catalog), ['Hero', 'Card'])
    await page.getByRole('button', { name: 'Add component' }).click()
    await expect.element(page.getByRole('button', { name: 'Hero', exact: true })).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'Card', exact: true })).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'HeroBanner', exact: true })).not.toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: 'Footer', exact: true })).not.toBeInTheDocument()

    unmount(mounted!)
    mounted = undefined
    document.body.innerHTML = ''

    openSlot(Promise.resolve(catalog), ['Unknown'])
    await page.getByRole('button', { name: 'Add component' }).click()
    await expect.element(page.getByText('None of the published components is accepted by this slot.')).toBeVisible()

    unmount(mounted!)
    mounted = undefined
    document.body.innerHTML = ''

    openSlot(Promise.resolve(catalog), [])
    await page.getByRole('button', { name: 'Add component' }).click()
    await expect.element(page.getByRole('button', { name: 'Hero', exact: true })).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'HeroBanner', exact: true })).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'Card', exact: true })).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'Footer', exact: true })).toBeVisible()

    unmount(mounted!)
    mounted = undefined
    document.body.innerHTML = ''

    openSlot(Promise.resolve(catalog))
    await page.getByRole('button', { name: 'Add component' }).click()
    await expect.element(page.getByRole('button', { name: 'Hero', exact: true })).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'HeroBanner', exact: true })).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'Card', exact: true })).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'Footer', exact: true })).toBeVisible()
  })
})

describe('the slot component rows', () => {
  it('COMPONENTS.COMPOSITION-22, COMPONENTS.COMPOSITION-23: slot rows lead with a drag handle and offer no arrow or positioned-add buttons', async () => {
    openSlot(Promise.resolve([]), undefined, ['Hero', 'Card'])

    for (const name of ['Drag Hero', 'Drag Card']) {
      const handle = page.getByRole('button', { name }).element()
      expect(handle.parentElement?.firstElementChild).toBe(handle)
    }
    expect(page.getByRole('button', { name: /Move (Up|Down)|Add (above|below)/ }).elements()).toHaveLength(0)
    expect(page.getByRole('button', { name: 'Duplicate' }).elements()).toHaveLength(2)
  })
})

function openFitSlot (root: Tree, active: string, offered: typeof FIT_COMPONENTS, accepted?: string[]) {
  const contents = contentsOf(root)
  mockedPage.data = {
    composition: { contents, version: 'v1' } as never,
    version: 'v1',
    composableComponents: Promise.resolve(offered.map(composableOf))
  }
  const slot = contents.nodes[active].data[SLOT] as AttributeData<ComponentsAttributeType>
  slot.schema = slotData(accepted).schema
  const editor = new CompositionEditorState({
    version: 'v1',
    composition: { name: 'home', previewURL: '', contents, history: [], future: [], lastModified: new Date(0).toISOString() },
    componentSchemas: FIT_COMPONENTS,
    canUndo: false,
    canRedo: false,
    built: false
  } as never)
  editor.nodeUidSource = () => active
  mounted = mount(Components, {
    target: document.body,
    context: new Map([[EDITOR_STATE, editor]]),
    props: { data: slot, onvalue: () => {} }
  })
  flushSync()
  return editor
}

const offeredButton = (name: string) => page.getByRole('button', { name, exact: true })

describe('the slot component picker and what fits', () => {
  it.fails('COMPONENTS.PUBLICATION-7, COMPONENTS.COMPOSITION-25: the picker leaves out what does not fit', async () => {
    const editor = openFitSlot(tree('root', wasm), 'root', [web, wasm, both, old, frame])
    const before = editor.workingContents

    await page.getByRole('button', { name: 'Add component' }).click()

    for (const name of ['wasm', 'both', 'old', 'frame']) await expect.element(offeredButton(name)).toBeVisible()
    await expect.element(offeredButton('web')).not.toBeInTheDocument()

    await offeredButton('old').click()

    await expect.poll(() => toastError.mock.calls).toEqual([[publishAgain('old')]])
    expect(editor.workingContents).toBe(before)
  })

  it.fails('COMPONENTS.PUBLICATION-7: the picker says when nothing can run there', async () => {
    openFitSlot(tree('root', wasm, [tree('f', frame)]), 'f', [web, wasm, frame], ['web'])

    await page.getByRole('button', { name: 'Add component' }).click()

    await expect.element(page.getByText('None of the components this slot accepts can run under wasm.')).toBeVisible()
  })
})
