import { describe, it, expect, vi, afterEach } from 'vitest'
import { flushSync, mount, unmount, type Component } from 'svelte'
import { page, userEvent } from 'vitest/browser'
import { reactive } from '#lib/script/testing/reactive.svelte.js'
import '../../../../app.css'

const goto = vi.hoisted(() => vi.fn())
const state = vi.hoisted(() => ({ page: { url: new URL('http://localhost/collections/articles') } }))

vi.mock('$app/navigation', () => ({ goto }))
vi.mock('$app/state', () => state)

const PATH = '/collections/articles'
const TITLE = 'title starts with, case-sensitive'

interface Searched { field: string, value: string }
interface FormProps { searchable: object[], search: Searched[], idField: string }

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

const text = (name: string, match = 'prefix', ignoresCase = false) =>
  ({ name, kind: 'text', options: [], textSearch: { match, ignoresCase } })
const choice = (name: string, ...options: unknown[]) => ({ name, kind: 'choice', options })
const numeric = (name: string) => ({ name, kind: 'number', options: [] })
const equalValue = (name: string) => ({ name, kind: 'value', options: [] })
const typed = (field: string, value: string): Searched => ({ field, value })

function addressOf (search: Searched[]): URL {
  const url = new URL(`http://localhost${PATH}?selectionId=s`)
  for (const { field, value } of search) url.searchParams.set(`search.${field}`, value)
  return url
}

async function open (searchable: object[], search: Searched[] = [], idField = 'id'): Promise<FormProps> {
  state.page.url = addressOf(search)
  const path = './SearchForm.svelte'
  const { default: SearchForm } = await import(/* @vite-ignore */ path) as { default: Component<FormProps> }
  const props = reactive<FormProps>({ searchable, search, idField })
  mounted = mount(SearchForm, { target: document.body, props })
  flushSync()
  return props
}

function arriveAt (props: FormProps, search: Searched[]): void {
  state.page.url = addressOf(search)
  props.search = search
  flushSync()
}

const textbox = (name: string) => page.getByRole('textbox', { name, exact: true })
const numberBox = (name: string) => page.getByRole('spinbutton', { name, exact: true })
const button = (name: string) => page.getByRole('button', { name, exact: true })
const panel = () => page.getByRole('dialog')
const searchInPanel = () => panel().getByRole('button', { name: 'Search', exact: true })
const menuItems = () => page.getByRole('menuitemradio')
const menuItem = (name: string) => page.getByRole('menuitemradio', { name, exact: true })

const valueOf = (element: Element): string => (element as HTMLInputElement).value
const inputsOf = (element: Element): Element[] => [...element.querySelectorAll('input:not([type="hidden"])')]
const isBefore = (first: Element, second: Element): boolean =>
  (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
const isShown = (element: Element): boolean => element.checkVisibility({ visibilityProperty: true, opacityProperty: true })
const shownTexts = (content: string | RegExp): number => page.getByText(content).elements().filter(isShown).length

const leaveInput = async (): Promise<void> => {
  (document.activeElement as HTMLElement | null)?.blur()
  await settle()
}

async function openPanel (name = 'More'): Promise<void> {
  await leaveInput()
  await button(name).click()
  await expect.element(panel()).toBeVisible()
}

async function closePanel (): Promise<void> {
  await userEvent.keyboard('{Escape}')
  await expect.poll(() => panel().elements().length).toBe(0)
}

async function closeMenu (): Promise<void> {
  await expect.poll(() => menuItems().elements().length).toBe(0)
}

async function pick (trigger: string, option: string): Promise<void> {
  await leaveInput()
  await button(trigger).click()
  await menuItem(option).click()
  await closeMenu()
}

async function pressEnterIn (element: Element): Promise<void> {
  (element as HTMLElement).focus()
  await userEvent.keyboard('{Enter}')
}

const settle = async (): Promise<void> => { await new Promise(resolve => setTimeout(resolve, 100)) }

function movedTo (call: number): [string, string[][]] {
  const address = new URL(goto.mock.calls[call][0], state.page.url)
  return [address.pathname, [...address.searchParams].sort()]
}

const addressWithSearch = (...parameters: string[][]): [string, string[][]] =>
  [PATH, [...parameters, ['selectionId', 's']].sort()]

async function moves (count: number): Promise<void> {
  await expect.poll(() => goto.mock.calls.length).toBe(count)
}

describe('the search form', () => {
  it('COLLECTIONS.LIST-7: the box, the choices and More hold every input in order', async () => {
    await open(
      [numeric('count'), choice('status', 'draft', 'live'), text('title'), text('body', 'contains', true), choice('done', true, false), equalValue('author')],
      [typed('count', '1.5'), typed('status', 'live'), typed('title', 'Hel'), typed('body', 'lo'), typed('done', 'false'), typed('author', 'a1'), typed('id', 'd1')]
    )
    const places = [textbox(TITLE), button('status: live'), button('done: false'), button('More (4)')]
    for (const place of places) await expect.element(place).toBeVisible()
    await expect.element(textbox(TITLE)).toHaveValue('Hel')
    const inOrder = places.map(place => place.element())
    for (const [index, place] of inOrder.slice(1).entries()) expect(isBefore(inOrder[index], place), `place ${index + 1}`).toBe(true)
    expect(inputsOf(document.body).filter(isShown)).toEqual([inOrder[0]])

    await openPanel('More (4)')

    const inputs = [numberBox('count is'), textbox('body contains'), textbox('author is'), textbox('Document id')]
    for (const input of inputs) await expect.element(input).toBeVisible()
    expect(inputsOf(panel().element())).toEqual(inputs.map(input => input.element()))
    expect(inputs.map(input => valueOf(input.element()))).toEqual(['1.5', 'lo', 'a1', 'd1'])
    await expect.element(searchInPanel()).toBeVisible()
  })

  it('COLLECTIONS.LIST-7: Enter and Search submit every input filled in', async () => {
    await open([text('title'), text('body')])
    await textbox(TITLE).fill('Hel')
    await openPanel()
    await textbox('body starts with, case-sensitive').fill('   ')
    await textbox('Document id').fill('d1')
    await closePanel()
    const expected = addressWithSearch(['search.title', 'Hel'], ['search.id', 'd1'])

    await pressEnterIn(textbox(TITLE).element())

    await moves(1)
    expect(movedTo(0)).toEqual(expected)

    await openPanel()
    await searchInPanel().click()

    await moves(2)
    expect(movedTo(1)).toEqual(expected)
  })

  it('COLLECTIONS.LIST-7: picking an option searches at once, with what is typed', async () => {
    const props = await open([text('title'), choice('color', ' a', 'b')])
    await textbox(TITLE).fill('Hel')

    await pick('color', 'a')

    await moves(1)
    expect(movedTo(0)).toEqual(addressWithSearch(['search.title', 'Hel'], ['search.color', ' a']))

    arriveAt(props, [typed('title', 'Hel'), typed('color', ' a')])
    await pick('color: a', 'Any')

    await moves(2)
    expect(movedTo(1)).toEqual(addressWithSearch(['search.title', 'Hel']))
  })

  it('COLLECTIONS.LIST-7: a choice shows its option, and the menu checks it', async () => {
    await open([choice('color', 'Any', 'b')], [typed('color', 'Any')])
    await expect.element(button('color: Any')).toBeVisible()

    await button('color: Any').click()

    await expect.poll(() => menuItems().elements().length).toBe(3)
    const items = menuItems().elements()
    expect(menuItem('Any').elements()).toEqual(items.slice(0, 2))
    expect(menuItem('b').elements()).toEqual(items.slice(2))
    expect(items.map(item => item.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false'])
  })

  it('COLLECTIONS.LIST-7: the document id stands under the name of the key field', async () => {
    await open([text('title')], [], 'slug')
    await openPanel()
    await textbox('Document id').fill('d1')

    await pressEnterIn(textbox('Document id').element())

    await moves(1)
    expect(movedTo(0)).toEqual(addressWithSearch(['search.slug', 'd1']))

    close()
    await open([choice('status', 'draft')], [], 'slug')
    await textbox('Document id').fill('d2')

    await pressEnterIn(textbox('Document id').element())

    await moves(2)
    expect(movedTo(1)).toEqual(addressWithSearch(['search.slug', 'd2']))
  })

  it('COLLECTIONS.LIST-7: the number input takes fractions', async () => {
    await open([numeric('count')])
    await openPanel()
    await numberBox('count is').fill('1.5')

    await pressEnterIn(numberBox('count is').element())

    await moves(1)
    expect(movedTo(0)).toEqual(addressWithSearch(['search.count', '1.5']))
  })

  it('COLLECTIONS.LIST-7: the same search is read again without a new history entry', async () => {
    await open([text('title')], [typed('title', 'Hel')])

    await pressEnterIn(textbox(TITLE).element())
    await moves(1)
    await textbox(TITLE).fill('Help')
    await pressEnterIn(textbox(TITLE).element())
    await moves(2)

    expect(movedTo(0)).toEqual(addressWithSearch(['search.title', 'Hel']))
    expect(movedTo(1)).toEqual(addressWithSearch(['search.title', 'Help']))
    const [[, again], [, changed]] = goto.mock.calls
    expect(again).toMatchObject({ refreshAll: true, reset: false, replace: true })
    expect(changed).toMatchObject({ refreshAll: true, reset: false })
    expect(changed.replace).toBeFalsy()
  })

  it('COLLECTIONS.LIST-7: Clear empties the box, and searches when its field was searched', async () => {
    const clear = button(`Clear ${TITLE}`)
    await open([text('title'), choice('status', 'draft')])
    expect(clear.elements()).toHaveLength(0)
    await textbox(TITLE).fill('Hel')

    await clear.click()

    await expect.element(textbox(TITLE)).toHaveValue('')
    await expect.poll(() => clear.elements().length).toBe(0)
    await settle()
    expect(goto).not.toHaveBeenCalled()

    close()
    await open([text('title'), choice('status', 'draft')], [typed('title', 'Hel'), typed('status', 'draft')])

    await clear.click()

    await expect.element(textbox(TITLE)).toHaveValue('')
    await moves(1)
    expect(movedTo(0)).toEqual(addressWithSearch(['search.status', 'draft']))
  })

  it('COLLECTIONS.LIST-7: Clear search is shown during a search only', async () => {
    await open([text('title'), choice('status', 'draft')], [typed('status', 'draft'), typed('id', 'd1')])

    await button('Clear search').click()

    await moves(1)
    expect(movedTo(0)).toEqual(addressWithSearch())

    close()
    await open([text('title'), choice('status', 'draft')])
    await expect.element(textbox(TITLE)).toBeVisible()
    expect(button('Clear search').elements()).toHaveLength(0)
  })

  it('COLLECTIONS.LIST-7: the inputs follow the address', async () => {
    const searchable = [text('title'), choice('status', 'draft', 'live'), text('body'), numeric('count'), equalValue('author')]
    const props = await open(searchable, [typed('title', 'Hel'), typed('status', 'draft'), typed('body', 'lo'), typed('id', 'd1')])
    await textbox(TITLE).fill('typed only')
    await openPanel('More (2)')
    await numberBox('count is').fill('7')
    await closePanel()

    arriveAt(props, [typed('title', 'New'), typed('status', 'live'), typed('author', 'a2')])

    await expect.element(textbox(TITLE)).toHaveValue('New')
    await expect.element(button('status: live')).toBeVisible()
    await openPanel('More (1)')
    const panelValues = (): string[] => inputsOf(panel().element()).map(valueOf)
    expect(panelValues()).toEqual(['', '', 'a2', ''])
    await closePanel()

    arriveAt(props, [])

    await expect.element(textbox(TITLE)).toHaveValue('')
    await expect.element(button('status')).toBeVisible()
    await openPanel()
    expect(panelValues()).toEqual(['', '', '', ''])
  })

  it('COLLECTIONS.LIST-7: the empty box shows what it searches', async () => {
    await open([text('title')])
    await expect.element(textbox(TITLE)).toHaveAttribute('placeholder', 'title starts with…')

    close()
    await open([])
    await expect.element(textbox('Document id')).toHaveAttribute('placeholder', 'Document id…')
  })

  it('COLLECTIONS.LIST-7: the hint is shown while the box has the focus', async () => {
    const hint = 'Finds a title that starts with this text. Capital letters matter. Press Enter to search.'
    await open([text('title')])
    const box = (): HTMLElement => textbox(TITLE).element() as HTMLElement
    expect(shownTexts(hint)).toBe(0)

    box().focus()
    await expect.poll(() => shownTexts(hint)).toBe(1)

    box().blur()
    await expect.poll(() => shownTexts(hint)).toBe(0)

    close()
    await open([choice('status', 'draft')])
    ;(textbox('Document id').element() as HTMLElement).focus()
    await settle()
    expect(shownTexts(/Press Enter to search|Finds a/)).toBe(0)
  })
})
