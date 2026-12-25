import { describe, it, expect, vi, afterEach } from 'vitest'
import { flushSync, mount, unmount, type Component } from 'svelte'
import { page } from 'vitest/browser'
import { toaster } from '#lib/script/alert.svelte.js'
import { DocumentSelection } from '#lib/script/database/SelectionRune.svelte.js'
import SelectActionRune from '#lib/script/database/SelectActionRune.svelte.js'
import { reactive } from '#lib/script/testing/reactive.svelte.js'
import '../../../../app.css'

const nextPage = vi.hoisted(() => vi.fn())
const state = vi.hoisted(() => ({
  page: { url: new URL('http://localhost/collections/articles'), params: { collectionName: 'articles' }, data: {} }
}))

vi.mock('./listing.remote', () => ({ nextPage }))
vi.mock('./create.remote', () => ({ createDoc: vi.fn() }))
vi.mock('$app/navigation', () => Object.fromEntries([
  'goto', 'invalidate', 'invalidateAll', 'refreshAll', 'afterNavigate', 'beforeNavigate', 'onNavigate',
  'disableScrollHandling', 'preloadCode', 'preloadData', 'pushState', 'replaceState', 'snapshot'
].map(name => [name, vi.fn(async () => {})])))
vi.mock('$app/state', () => state)
vi.mock('#lib/script/database/SelectionRune.svelte.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('#lib/script/database/SelectionRune.svelte.js')>()
  const selection = new original.DocumentSelection()
  return { ...original, documentSelectionOfCollection: () => selection }
})

const collectionReference = {
  name: 'articles',
  primaryKey: { key: 'id', schema: { type: 'string' } },
  schema: {
    type: 'object',
    properties: { id: { type: 'string' }, title: { type: 'string' }, body: { type: 'string' }, status: { type: 'string', enum: ['draft'] } }
  },
  uiSchema: { title: { searchable: true }, body: { searchable: true }, status: { searchable: true } }
}

const searchable = [
  { name: 'title', kind: 'text', options: [], textSearch: { match: 'prefix', ignoresCase: false } },
  { name: 'body', kind: 'text', options: [], textSearch: { match: 'contains', ignoresCase: true } },
  { name: 'status', kind: 'choice', options: ['draft'] }
]

const documentOf = (id: string) => ({ reference: { collection: collectionReference, id }, data: { title: `Title ${id}` } })
const documentsOf = (prefix: string, count: number) => Array.from({ length: count }, (_, index) => documentOf(`${prefix}-${index}`))

interface PageData {
  collectionReference: object
  selectionId: null
  searchable: object[]
  search: Array<{ field: string, value: string }>
  documents: unknown[]
  next?: string
  missingIndex?: { errorId: string }
}

const listed = (over: Partial<PageData> = {}): PageData =>
  ({ collectionReference, selectionId: null, searchable, search: [], documents: [], ...over })

const titled = (value: string) => [{ field: 'title', value }]

interface Answer { documents: unknown[], next?: string }

const queryOf = (answer: Promise<Answer>): Promise<Answer> =>
  Object.assign(answer, { run: async () => await answer, refresh: async () => { await answer } })

function awaited (): (answer: Answer) => void {
  let answer!: (value: Answer) => void
  nextPage.mockReturnValue(queryOf(new Promise<Answer>(resolve => { answer = resolve })))
  return answer
}

let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
  nextPage.mockReset()
  vi.restoreAllMocks()
})

async function open (data: PageData, target: HTMLElement = document.body): Promise<{ data: PageData }> {
  const path = './+page.svelte'
  const { default: Listing } = await import(/* @vite-ignore */ path) as { default: Component<{ data: PageData }> }
  const props = reactive<{ data: PageData }>({ data })
  state.page.url = addressOf(data)
  const context = new Map([['select', new SelectActionRune(null, new DocumentSelection())]])
  mounted = mount(Listing, { target, props, context })
  flushSync()
  return props
}

function addressOf ({ search }: PageData): URL {
  const url = new URL('http://localhost/collections/articles')
  for (const { field, value } of search) url.searchParams.set(`search.${field}`, value)
  return url
}

function arriveAt (props: { data: PageData }, data: PageData): void {
  state.page.url = addressOf(data)
  props.data = data
  flushSync()
}

function fixedHeight (height: number): HTMLElement {
  const target = document.createElement('div')
  target.style.cssText = `display: flex; flex-direction: column; height: ${height}px; overflow: hidden`
  document.body.append(target)
  return target
}

const button = (name: string) => page.getByRole('button', { name, exact: true })
const shownIds = (): string[] => page.getByRole('button', { name: /^Select / }).elements()
  .map(box => box.getAttribute('aria-label') ?? '')
  .filter(label => label !== 'Select all')
  .map(label => label.replace('Select ', ''))
const listing = (): HTMLElement => page.getByTestId('listing').element() as HTMLElement
const counts = () => page.getByText(/\d+ documents?/)

const settle = async (): Promise<void> => { await new Promise(resolve => setTimeout(resolve, 100)) }

const MESSAGE = 'This search needs a database index'
const ASK = /Ask a developer to create it, and give them this reference:/
const ERROR_ID = '3f2a6c1e-9b1d-4c2e-8f7a-0a1b2c3d4e5f'

const missing = () => listed({ search: titled('Hel'), missingIndex: { errorId: ERROR_ID } })

describe('the listing during a search', () => {
  it('COLLECTIONS.J-1f, COLLECTIONS.LIST-7: a missing index shows no count and no rows', async () => {
    const copied: string[] = []
    vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(async text => { copied.push(text) })

    await open(missing())

    await expect.element(page.getByText(MESSAGE)).toBeVisible()
    await expect.element(page.getByText(ASK)).toBeVisible()
    await expect.element(page.getByText(ERROR_ID)).toBeVisible()
    expect(counts().elements()).toHaveLength(0)
    expect(shownIds()).toEqual([])
    expect(page.getByText('No documents match this search').elements()).toHaveLength(0)

    await button('Copy reference').click()

    await expect.element(button('Copied')).toBeVisible()
    expect(copied).toEqual([ERROR_ID])
  })

  it('COLLECTIONS.LIST-7: a refused copy is reported', async () => {
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new DOMException('refused', 'NotAllowedError'))
    const reported = vi.spyOn(toaster, 'error')
    await open(missing())

    await button('Copy reference').click()

    await expect.poll(() => reported.mock.calls.map(([toast]) => toast.title)).toEqual(['Failed to copy the reference'])
    expect(button('Copied').elements()).toHaveLength(0)
  })

  it('COLLECTIONS.LIST-7: a search without a match says what a text has to be', async () => {
    await open(listed({ search: [{ field: 'title', value: 'Hel' }, { field: 'body', value: 'lo' }, { field: 'status', value: 'draft' }] }))

    await expect.element(page.getByText('No documents match this search')).toBeVisible()
    await expect.element(page.getByText('title has to start with “Hel”, with the same capital letters.', { exact: true })).toBeVisible()
    await expect.element(page.getByText('body has to contain “lo”.', { exact: true })).toBeVisible()
    expect(page.getByText(/ has to /).elements()).toHaveLength(2)
    expect(shownIds()).toEqual([])
  })

  it('COLLECTIONS.LIST-7: another search is shown from its top', async () => {
    const answer = awaited()
    const props = await open(listed({ search: titled('Title'), documents: documentsOf('first', 40), next: 't2' }), fixedHeight(400))
    await expect.poll(() => shownIds().length).toBe(40)
    expect(listing().scrollHeight).toBeGreaterThan(listing().clientHeight)
    listing().scrollTop = listing().scrollHeight

    await button('Show more').click()
    await expect.poll(() => nextPage.mock.calls.length).toBe(1)
    const reached = listing().scrollTop
    expect(reached).toBeGreaterThan(0)
    answer({ documents: documentsOf('second', 10) })
    await expect.poll(() => shownIds().length).toBe(50)
    await settle()

    expect(listing().scrollTop).toBe(reached)

    arriveAt(props, listed({ search: titled('Other'), documents: documentsOf('other', 40) }))

    await expect.poll(() => shownIds()[0]).toBe('other-0')
    await expect.poll(() => listing().scrollTop).toBe(0)
    expect(listing().scrollHeight).toBeGreaterThan(listing().clientHeight)
  })

  it('COLLECTIONS.LIST-9: Show more continues the same search', async () => {
    nextPage.mockReturnValue(queryOf(Promise.resolve({ documents: [documentOf('second')] })))
    await open(listed({ search: titled('Title'), documents: [documentOf('first')], next: 't2' }))

    await button('Show more').click()

    await expect.poll(shownIds).toEqual(['first', 'second'])
    expect(nextPage.mock.calls).toEqual([[{ collectionName: 'articles', pageToken: 't2', search: titled('Title') }]])
  })

  it('COLLECTIONS.LIST-9: an answer that arrives after another search is dropped', async () => {
    const answer = awaited()
    const props = await open(listed({ search: titled('Title'), documents: [documentOf('first')], next: 't2' }))
    await button('Show more').click()
    await expect.poll(() => nextPage.mock.calls.length).toBe(1)

    arriveAt(props, listed({ search: titled('Other'), documents: [documentOf('other')] }))
    answer({ documents: [documentOf('late')], next: 't3' })
    await settle()

    expect(shownIds()).toEqual(['other'])
    expect(button('Show more').elements()).toHaveLength(0)
    await expect.element(page.getByText('1 document', { exact: true })).toBeVisible()
  })
})
