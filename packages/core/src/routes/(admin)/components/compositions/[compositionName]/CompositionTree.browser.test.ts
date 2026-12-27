import { describe, it, expect, vi, afterEach } from 'vitest'
import { flushSync, mount, unmount, type Component } from 'svelte'
import { page } from 'vitest/browser'
import { attribute, header, node } from '#lib/script/testing/components.js'
import type { Parsed } from '#lib/script/testing/requests.js'
import { web, wasm, both, frame, FIT_COMPONENTS, fitPublications, composableOf, contentsOf, tree as branch } from '#lib/script/testing/fitComponents.js'
import '../../../../../app.css'
import { EDITOR_STATE } from './editorContext.js'

const goto = vi.hoisted(() => vi.fn())
const onselect = vi.hoisted(() => vi.fn())
const moveNode = vi.fn()

vi.mock('$app/navigation', () => ({ goto }))
const mockedPage = vi.hoisted(() => ({
  params: { compositionName: 'home' },
  data: { compositions: ['home'], grants: [{ permission: 'compositions:structure_edit', resource: '*' }] } as Record<string, unknown>
}))
vi.mock('$app/state', () => ({ page: mockedPage }))

const MAIN = 'main-uid'
const ASIDE = 'aside-uid'
const section = header('3e9c8d5b-4f60-4182-8d2e-3f4a5b6c7d8e', 'Section', [
  attribute.components(MAIN, 'Main'),
  attribute.components(ASIDE, 'Aside')
])
const work = header('0b6f5a2e-1c3d-4e5f-8a9b-0c1d2e3f4a5b', 'Work', [attribute.documentReference('project-uid', 'Project')])

const contents = (): Parsed => ({
  rootNodeUid: 'root',
  nodes: {
    root: node('root', section, { [MAIN]: ['w1', 'w2'], [ASIDE]: [] }),
    w1: node('w1', work, { 'project-uid': [{ collection: 'projects', id: 'acme-redesign' }] }),
    w2: node('w2', work, { 'project-uid': [{ collection: 'projects', id: 'northwind' }] })
  }
})

interface TreeProps {
  contents: Parsed
  componentSchemas: Record<string, unknown>
  activeNodeUid: string
  onselect?: () => void
}

let mounted: ReturnType<typeof mount> | undefined

const component = async (name: string): Promise<Component<TreeProps>> => {
  const path = `./${name}.svelte`
  return (await import(/* @vite-ignore */ path)).default
}

afterEach(() => {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
  goto.mockReset()
  onselect.mockReset()
  moveNode.mockReset()
})

const props = (activeNodeUid = 'root'): TreeProps => ({
  contents: contents(),
  componentSchemas: { [section.uid]: section, [work.uid]: work },
  activeNodeUid,
  onselect
})

async function render (name: string, active = 'root'): Promise<void> {
  mounted = mount(await component(name), {
    target: document.body, props: props(active), context: new Map([[EDITOR_STATE, { moveNode }]])
  })
  flushSync()
}

describe('the composition tree outline', () => {
  it('COMPONENTS.COMPOSITION-23: tree outline renders summaries, filters by search, shows multi-slot submenus, and navigates via breadcrumbs', async () => {
    await render('CompositionTree')
    await expect.element(page.getByRole('tree', { name: 'Composition structure' })).toBeVisible()

    await expect.element(page.getByText('projects/acme-redesign')).toBeVisible()
    await expect.element(page.getByText('projects/northwind')).toBeVisible()
    expect(page.getByText('Work').elements()).toHaveLength(2)

    await page.getByRole('searchbox', { name: 'Search components' }).fill('northwind')
    await expect.element(page.getByText('projects/northwind')).toBeVisible()
    expect(page.getByText('projects/acme-redesign').elements()).toHaveLength(0)
    await expect.element(page.getByText('Section')).toBeVisible()
    await page.getByRole('searchbox').fill('')

    await page.getByRole('button', { name: 'Node actions Section' }).click()
    await page.getByRole('menuitem', { name: 'Add child' }).click()
    await expect.element(page.getByRole('menuitem', { name: 'Main' })).toBeVisible()
    await expect.element(page.getByRole('menuitem', { name: 'Aside' })).toBeVisible()

    await page.getByText('projects/northwind').click()
    expect(goto).toHaveBeenCalledWith('/components/compositions/home/w2', expect.objectContaining({ shallow: true }))
    expect(onselect).toHaveBeenCalledOnce()
  })

  it('COMPONENTS.COMPOSITION-23: dragging a component onto the top of a sibling moves it before that sibling', async () => {
    await render('CompositionTree')
    const row = (text: string): HTMLElement => page.getByText(text).element().closest('[draggable="true"]') as HTMLElement
    const dataTransfer = new DataTransfer()
    const drag = (element: HTMLElement, type: string, clientY = 0): boolean =>
      element.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer, clientY }))

    drag(row('projects/northwind'), 'dragstart')
    await new Promise(resolve => setTimeout(resolve))
    flushSync()
    const sibling = row('projects/acme-redesign')
    const isRefused = drag(sibling, 'dragover', sibling.getBoundingClientRect().top + 1)
    flushSync()
    expect(isRefused).toBe(false)
    expect(sibling.classList.contains('border-t-primary-500')).toBe(true)
    drag(sibling, 'drop')

    expect(moveNode).toHaveBeenCalledWith('w2', 'root', MAIN, 0)
  })

  it('COMPONENTS.COMPOSITION-23: touch-dragging a component grip handle onto a sibling moves it before that sibling', async () => {
    await render('CompositionTree')
    const row = (text: string): HTMLElement => page.getByText(text).element().closest('[data-tree-row]') as HTMLElement
    const handle = row('projects/northwind').querySelector('.touch-none') as HTMLElement
    handle.setPointerCapture = vi.fn()
    const sibling = row('projects/acme-redesign')
    const box = sibling.getBoundingClientRect()

    handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch' }))
    flushSync()
    handle.dispatchEvent(new PointerEvent('pointermove', {
      bubbles: true, pointerId: 1, pointerType: 'touch', clientX: box.left + 8, clientY: box.top + 1
    }))
    flushSync()
    expect(sibling.classList.contains('border-t-primary-500')).toBe(true)
    handle.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, pointerType: 'touch' }))

    expect(moveNode).toHaveBeenCalledWith('w2', 'root', MAIN, 0)
  })

  it('COMPONENTS.COMPOSITION-23: breadcrumbs show the path from the root to the active node and navigate by shallow routing', async () => {
    await render('Breadcrumbs', 'w2')

    await expect.element(page.getByRole('link', { name: /Section/ })).toBeVisible()
    await expect.element(page.getByText('projects/northwind')).toBeVisible()
    expect(page.getByText('projects/acme-redesign').elements()).toHaveLength(0)

    await page.getByRole('link', { name: /Section/ }).click()

    expect(goto).toHaveBeenCalledWith('/components/compositions/home/root', expect.objectContaining({ shallow: true }))
  })
})

describe('the composition tree outline and what fits', () => {
  it('COMPONENTS.PUBLICATION-7, COMPONENTS.COMPOSITION-25: adding a child from the outline offers what fits under that node', async () => {
    mockedPage.data.composableComponents = Promise.resolve([web, wasm, both].map(component => composableOf(component)))
    const contents = contentsOf(branch('root', frame, [branch('w', wasm)]))
    const componentSchemas = Object.fromEntries(FIT_COMPONENTS.map(schema => [schema.uid, schema]))
    const editor = { workingContents: contents, headers: new Map(Object.entries(componentSchemas)), publications: fitPublications() }
    mounted = mount(await component('CompositionTree'), {
      target: document.body, props: { contents, componentSchemas, activeNodeUid: 'root' }, context: new Map([[EDITOR_STATE, editor]])
    })
    flushSync()

    await page.getByRole('button', { name: 'Node actions wasm' }).click()
    await page.getByRole('menuitem', { name: 'Add child' }).click()

    await expect.element(page.getByRole('button', { name: 'both', exact: true })).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'web', exact: true })).not.toBeInTheDocument()
  })

  it('COMPONENTS.COMPOSITION-21, COMPONENTS.COMPOSITION-25: the outline drags by the builds of the list', async () => {
    const fitted = branch('root', frame, [branch('w', wasm), branch('x', web)])
    mounted = mount(await component('CompositionTree'), {
      target: document.body,
      props: {
        contents: contentsOf(fitted),
        componentSchemas: { [frame.uid]: frame, [wasm.uid]: wasm, [web.uid]: web },
        activeNodeUid: 'root'
      },
      context: new Map([[EDITOR_STATE, { moveNode, publications: fitPublications() }]])
    })
    flushSync()
    const row = (uid: string): HTMLElement => document.querySelector(`[data-tree-row="${uid}"]`) as HTMLElement
    const dataTransfer = new DataTransfer()
    const drag = (element: HTMLElement, type: string, clientY = 0): boolean =>
      element.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer, clientY }))

    drag(row('x'), 'dragstart')
    await new Promise(resolve => setTimeout(resolve))
    flushSync()
    const box = row('w').getBoundingClientRect()
    const isRefused = drag(row('w'), 'dragover', box.top + box.height / 2)
    flushSync()

    expect(isRefused).toBe(true)
    expect(row('w').classList.contains('ring-2')).toBe(false)
    expect(document.querySelectorAll('[data-tree-slot-parent="w"]')).toHaveLength(0)
    drag(row('w'), 'drop')
    expect(moveNode).not.toHaveBeenCalled()
  })
})
