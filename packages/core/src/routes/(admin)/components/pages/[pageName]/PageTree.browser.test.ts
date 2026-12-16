import { describe, it, expect, vi, afterEach } from 'vitest'
import { flushSync, mount, unmount, type Component } from 'svelte'
import { page } from 'vitest/browser'
import { attribute, header, node } from '#lib/script/testing/components.js'
import type { Parsed } from '#lib/script/testing/requests.js'
import '../../../../../app.css'

const goto = vi.hoisted(() => vi.fn())

vi.mock('$app/navigation', () => ({ goto }))
vi.mock('$app/state', () => ({ page: { params: { pageName: 'home' }, data: { pages: ['home'] } } }))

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
})

const props = (activeNodeUid = 'root'): TreeProps => ({
  contents: contents(),
  componentSchemas: { [section.uid]: section, [work.uid]: work },
  activeNodeUid
})

async function render (name: string, active = 'root'): Promise<void> {
  mounted = mount(await component(name), { target: document.body, props: props(active) })
  flushSync()
}

describe('the page tree outline', () => {
  it('PGE-23: tree outline renders summaries, filters by search, shows multi-slot submenus, and navigates via breadcrumbs', async () => {
    await render('PageTree')

    await expect.element(page.getByText('projects/acme-redesign')).toBeVisible()
    await expect.element(page.getByText('projects/northwind')).toBeVisible()
    expect(page.getByText('Work').elements()).toHaveLength(2)

    await page.getByRole('searchbox').fill('northwind')
    await expect.element(page.getByText('projects/northwind')).toBeVisible()
    expect(page.getByText('projects/acme-redesign').elements()).toHaveLength(0)
    await expect.element(page.getByText('Section')).toBeVisible()
    await page.getByRole('searchbox').fill('')

    await page.getByRole('button', { name: 'Node actions Section' }).click()
    await page.getByRole('menuitem', { name: 'Add child' }).click()
    await expect.element(page.getByRole('menuitem', { name: 'Main' })).toBeVisible()
    await expect.element(page.getByRole('menuitem', { name: 'Aside' })).toBeVisible()

    await page.getByText('projects/northwind').click()
    expect(goto).toHaveBeenCalledWith('/components/pages/home/w2', expect.objectContaining({ shallow: true }))
  })

  it('PGE-23: breadcrumbs show the path from the root to the active node and navigate by shallow routing', async () => {
    await render('Breadcrumbs', 'w2')

    await expect.element(page.getByRole('link', { name: /Section/ })).toBeVisible()
    await expect.element(page.getByText('projects/northwind')).toBeVisible()
    expect(page.getByText('projects/acme-redesign').elements()).toHaveLength(0)

    await page.getByRole('link', { name: /Section/ }).click()

    expect(goto).toHaveBeenCalledWith('/components/pages/home/root', expect.objectContaining({ shallow: true }))
  })
})
