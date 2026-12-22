import { describe, it, expect, vi, afterEach } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { page, userEvent } from 'vitest/browser'

const goto = vi.hoisted(() => vi.fn())
const state = vi.hoisted(() => ({ page: { url: new URL('http://localhost/collections/articles') } }))

vi.mock('$app/navigation', () => ({ goto }))
vi.mock('$app/state', () => state)

const PATH = '/collections/articles'

let mounted: ReturnType<typeof mount> | undefined

function close (): void {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
}

afterEach(() => {
  close()
  goto.mockReset()
})

const text = (name: string) => ({ name, kind: 'text', options: [], textSearch: { match: 'prefix', ignoresCase: false } })
const choice = (name: string, ...options: unknown[]) => ({ name, kind: 'choice', options })
const numeric = (name: string) => ({ name, kind: 'number', options: [] })
const equalValue = (name: string) => ({ name, kind: 'value', options: [] })
const typed = (field: string, value: string) => ({ field, value })

async function open (searchable: object[], search: Array<{ field: string, value: string }> = []): Promise<void> {
  const url = new URL(`http://localhost${PATH}?selectionId=s`)
  for (const { field, value } of search) url.searchParams.set(`search.${field}`, value)
  state.page.url = url
  const path = './SearchForm.svelte'
  const { default: SearchForm } = await import(/* @vite-ignore */ path)
  mounted = mount(SearchForm, { target: document.body, props: { searchable, search, idField: 'id' } })
  flushSync()
}

const textbox = (name: string) => page.getByRole('textbox', { name, exact: true })
const select = (name: string) => page.getByRole('combobox', { name, exact: true })
const numberBox = (name: string) => page.getByRole('spinbutton', { name, exact: true })
const button = (name: string) => page.getByRole('button', { name, exact: true })

const optionsOf = (element: Element): string[] => [...(element as HTMLSelectElement).options].map(option => option.textContent?.trim() ?? '')
const chosenOf = (element: Element): string => (element as HTMLSelectElement).selectedOptions[0].textContent?.trim() ?? ''
const valueOf = (element: Element): string => (element as HTMLInputElement).value

function movedTo (call: number): [string, string[][]] {
  const address = new URL(goto.mock.calls[call][0], state.page.url)
  return [address.pathname, [...address.searchParams].sort()]
}

async function pressEnterIn (element: Element): Promise<void> {
  (element as HTMLElement).focus()
  await userEvent.keyboard('{Enter}')
}

describe('the search form', () => {
  it.fails('LST-7: one input per searchable field, then Document id', async () => {
    await open(
      [text('title'), choice('status', 'draft', 'live'), choice('done', true, false), numeric('count'), equalValue('author')],
      [typed('title', 'Hel'), typed('status', 'live'), typed('done', 'false'), typed('count', '1.5'), typed('author', 'a1'), typed('id', 'd1')]
    )
    const controls = [
      textbox('title starts with, case-sensitive'),
      select('status is'),
      select('done is'),
      numberBox('count is'),
      textbox('author is'),
      textbox('Document id')
    ]
    for (const control of controls) await expect.element(control).toBeVisible()
    const [title, status, done, count, author, documentId] = controls.map(control => control.element())

    const inOrder = [...document.querySelectorAll('input:not([type="hidden"]), select')]
    const expected: Element[] = [title, status, done, count, author, documentId]
    expect(inOrder.map(element => expected.indexOf(element))).toEqual([0, 1, 2, 3, 4, 5])
    await expect.element(button('Search')).toBeVisible()
    expect(documentId.compareDocumentPosition(button('Search').element()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    expect([title, count, author, documentId].map(valueOf)).toEqual(['Hel', '1.5', 'a1', 'd1'])
    expect(optionsOf(status)).toEqual(['Any', 'draft', 'live'])
    expect(chosenOf(status)).toBe('live')
    expect(optionsOf(done)).toEqual(['Any', 'true', 'false'])
    expect(chosenOf(done)).toBe('false')

    close()
    await open([text('title'), choice('status', 'draft')])
    await expect.element(textbox('title starts with, case-sensitive')).toHaveValue('')
    await expect.element(textbox('Document id')).toHaveValue('')
    expect(chosenOf(select('status is').element())).toBe('Any')
  })

  it.fails('LST-7: Search and Enter submit the filled in inputs', async () => {
    await open([text('title'), text('body'), choice('status', 'draft')])
    const title = textbox('title starts with, case-sensitive')
    await title.fill('  Hel ')
    await textbox('body starts with, case-sensitive').fill('   ')

    await pressEnterIn(title.element())

    const expected = [PATH, [['search.title', 'Hel'], ['selectionId', 's']]]
    await expect.poll(() => goto.mock.calls.length).toBe(1)
    expect(movedTo(0)).toEqual(expected)

    await button('Search').click()
    await expect.poll(() => goto.mock.calls.length).toBe(2)
    expect(movedTo(1)).toEqual(expected)
  })

  it.fails('LST-7: the number input takes fractions', async () => {
    await open([numeric('count')])
    const count = numberBox('count is')
    await expect.element(count).toHaveAttribute('step', 'any')
    await count.fill('1.5')

    await pressEnterIn(count.element())

    await expect.poll(() => goto.mock.calls.length).toBe(1)
    expect(movedTo(0)).toEqual([PATH, [['search.count', '1.5'], ['selectionId', 's']]])
  })

  it.fails('LST-7: Clear is shown during a search only', async () => {
    await open([text('title')], [typed('title', 'Hel')])

    await button('Clear').click()

    await expect.poll(() => goto.mock.calls.length).toBe(1)
    expect(movedTo(0)).toEqual([PATH, [['selectionId', 's']]])

    close()
    await open([text('title')])
    await expect.element(button('Search')).toBeVisible()
    expect(button('Clear').elements()).toHaveLength(0)
  })
})
