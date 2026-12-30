import { describe, it, expect, vi, afterEach } from 'vitest'
import { flushSync, mount, unmount, type Component } from 'svelte'
import DocumentReference from './DocumentReference.svelte'
import { page, userEvent } from 'vitest/browser'
import type { Grant } from '#lib/script/authorization/grants.js'
import { reactive } from '#lib/script/testing/reactive.svelte.js'
import { STORED_REFERENCES } from '../../../storedReferences.js'
import { cellOf } from '../../../../../../collections/[collectionName]/listing.js'
import '../../../../../../../../app.css'

interface Reference { collection: string, id: string }
interface Message { eventName: string, data?: unknown }
type ReferencedDocument = Reference & (
  | { state: 'found', fields: Array<{ name: string, kind: string, value: unknown }> }
  | { state: 'absent' }
  | { state: 'no-collection' }
  | { state: 'failed', message: string }
)

const mockedPage = vi.hoisted(() => ({
  data: {
    readableCollections: [] as string[],
    grants: [] as unknown[]
  }
}))

const pickedDocument = vi.hoisted(() => vi.fn(async (reference: { collection: string, id: string }): Promise<unknown> => ({ ...reference, state: 'absent' })))

vi.mock('$app/state', () => ({ page: mockedPage }))
vi.mock('../../documents.remote', () => ({ pickedDocument }))
vi.mock('../../../page.remote.js', () => ({ nodeReferencedDocuments: vi.fn() }))

let mounted: ReturnType<typeof mount> | undefined
const channels: BroadcastChannel[] = []

function close (): void {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
}

afterEach(() => {
  for (const channel of channels.splice(0)) channel.close()
  close()
  pickedDocument.mockReset()
})

const reference = (collection: string, id: string): Reference => ({ collection, id })
const reading = (...collections: string[]): Grant[] =>
  collections.map(id => ({ permission: 'db:collection:read', resource: { scope: 'collection', id } }) as Grant)

interface Opening {
  value: Reference[]
  pickable?: string[]
  accepted?: string[]
  maxItems?: number
  documents?: Promise<ReferencedDocument[]>
  grants?: Grant[]
}

function attributeData ({ value, accepted, maxItems }: Opening) {
  return {
    uid: 'refs-1',
    name: 'Authors',
    type: 'documentReference',
    schema: {
      type: 'array',
      title: 'Authors',
      description: '',
      required: false,
      items: {
        type: 'object',
        properties: {
          collection: accepted === undefined ? { type: 'string', minLength: 1 } : { type: 'string', minLength: 1, enum: accepted },
          id: { type: 'string', minLength: 1 }
        },
        required: ['collection', 'id'],
        additionalProperties: false
      },
      uniqueItems: true,
      ...(maxItems === undefined ? {} : { maxItems })
    },
    value
  }
}

async function open (opening: Opening): Promise<{ sent: () => Reference[][] }> {
  const sent: Reference[][] = []
  mockedPage.data = {
    readableCollections: opening.pickable ?? [],
    grants: opening.grants ?? []
  }
  const data = reactive(attributeData(opening))
  mounted = mount(DocumentReference as unknown as Component<Record<string, unknown>>, {
    target: document.body,
    context: new Map([[STORED_REFERENCES, async () => await (opening.documents ?? opening.value.map(stored => ({ ...stored, state: 'absent' })))]]),
    props: {
      data,
      onvalue: (next: Reference[]) => {
        data.value = next
        sent.push(JSON.parse(JSON.stringify(next)))
      }
    }
  })
  flushSync()
  return { sent: () => sent }
}

const chooseLinks = (): HTMLAnchorElement[] =>
  [...document.querySelectorAll('a')].filter(link => link.textContent?.trim().startsWith('Choose from'))
const selectionIdOf = (link: Element): string =>
  new URL(link.getAttribute('href') ?? '', location.origin).searchParams.get('selectionId') ?? ''

async function pick (collection: string, chosen: string[]): Promise<Message[]> {
  const link = page.getByRole('link', { name: `Choose from ${collection}` }).element()
  const picker = new BroadcastChannel(selectionIdOf(link))
  channels.push(picker)
  const received: Message[] = []
  const next = (eventName: string): Promise<Message> => new Promise(resolve => {
    picker.addEventListener('message', function listen (event: MessageEvent<Message>) {
      received.push(event.data)
      if (event.data.eventName !== eventName) return
      picker.removeEventListener('message', listen)
      resolve(event.data)
    })
  })

  const initData = next('selectionInitData')
  picker.postMessage({ eventName: 'selectionInit' })
  await initData
  const kill = next('selectionKill')
  picker.postMessage({ eventName: 'selectionDone', data: chosen })
  await kill
  flushSync()
  return received
}

const deferred = <T>(): { promise: Promise<T>, resolve: (value: T) => void } => {
  let settle: (value: T) => void = () => {}
  const promise = new Promise<T>(resolve => { settle = resolve })
  return { promise, resolve: settle }
}

describe('picking documents', () => {
  it('COMPONENTS.COMPOSITION-16: one Choose button per accepted collection the user can read, none when it is full', async () => {
    await open({ value: [], pickable: ['a', 'b'], maxItems: 2 })
    expect(chooseLinks().map(link => link.textContent?.trim())).toEqual(['Choose from a', 'Choose from b'])
    for (const link of chooseLinks()) expect(link.getAttribute('href')).toMatch(/^\/collections\/[ab]\?selectionId=[0-9a-f-]{36}$/)
    close()

    await open({ value: [reference('a', '1'), reference('a', '2')], pickable: ['a', 'b'], maxItems: 2 })
    expect(chooseLinks().map(link => link.textContent?.trim())).toEqual(['Choose from a'])
    close()

    await open({ value: [reference('c', '1'), reference('c', '2')], pickable: ['a', 'b'], maxItems: 2 })
    expect(chooseLinks()).toEqual([])
  })

  it('COMPONENTS.COMPOSITION-16: the picker gets the room left and that collection\'s ids; the selection replaces that collection\'s references', async () => {
    const value = [reference('a', '1'), reference('b', '2'), reference('a', '3')]
    pickedDocument.mockImplementation(async picked => ({ ...picked, state: 'found', fields: [{ name: 'title', kind: 'string', value: 'Picked four' }] }))
    const editor = await open({ value, pickable: ['a', 'b'], maxItems: 3 })

    const received = await pick('a', ['4'])

    expect(received.find(message => message.eventName === 'selectionInitData')?.data)
      .toMatchObject({ parameters: { maxItems: 2 }, defaultValue: ['1', '3'] })
    expect(editor.sent().at(-1)).toEqual([reference('b', '2'), reference('a', '4')])
    expect(pickedDocument).toHaveBeenCalledWith({ collection: 'a', id: '4' })
    await expect.element(page.getByText('Picked four', { exact: true })).toBeInTheDocument()
    close()

    const untouched = await open({ value, pickable: ['a', 'b'] })
    const unlimited = await pick('a', [])
    expect(unlimited.find(message => message.eventName === 'selectionInitData')?.data)
      .toMatchObject({ parameters: { maxItems: 0 } })
    expect(untouched.sent()).toEqual([])
  })

  it('COMPONENTS.COMPOSITION-16, COLLECTIONS.PICKER-2: a picker opened before its collection lost its room is closed, never given a limit', async () => {
    await open({ value: [], pickable: ['a', 'b'], maxItems: 2 })
    const stale = new BroadcastChannel(selectionIdOf(page.getByRole('link', { name: 'Choose from b' }).element()))
    channels.push(stale)
    await pick('a', ['1', '2'])
    const answers: Message[] = []
    const killed = new Promise<void>(resolve => {
      stale.addEventListener('message', (event: MessageEvent<Message>) => {
        answers.push(event.data)
        if (event.data.eventName === 'selectionKill') resolve()
      })
    })

    stale.postMessage({ eventName: 'selectionInit' })
    await Promise.race([killed, new Promise(resolve => setTimeout(resolve, 1000))])

    expect(answers.map(answer => answer.eventName)).toEqual(['selectionKill'])
  })

  it('COMPONENTS.COMPOSITION-16: each button has its own selectionId', async () => {
    await open({ value: [], pickable: ['a', 'b'] })

    const ids = chooseLinks().map(selectionIdOf)

    expect(ids).toHaveLength(2)
    expect(ids[0]).not.toBe('')
    expect(ids[0]).not.toBe(ids[1])
  })
})

const TAGS = ['x', 'y', 'z', 'w', 'v']

describe('the referenced documents', () => {
  it('COMPONENTS.COMPOSITION-17: a reference shows loading, then its document, or a warning', async () => {
    const documents = deferred<ReferencedDocument[]>()
    await open({
      value: [reference('a', '1'), reference('a', '2'), reference('c', '3'), reference('a', '4')],
      documents: documents.promise
    })

    await expect.element(page.getByText('Loading a/1…')).toBeInTheDocument()
    documents.resolve([
      { collection: 'a', id: '1', state: 'found', fields: [{ name: 'name', kind: 'string', value: 'Ada' }, { name: 'count', kind: 'number', value: 42 }, { name: 'tags', kind: 'list', value: TAGS }] },
      { collection: 'a', id: '2', state: 'absent' },
      { collection: 'c', id: '3', state: 'no-collection' },
      { collection: 'a', id: '4', state: 'failed', message: 'boom' }
    ])

    await expect.element(page.getByText(cellOf('string', 'Ada').text, { exact: true })).toBeInTheDocument()
    await expect.element(page.getByText(cellOf('number', 42).text, { exact: true })).toBeInTheDocument()
    await expect.element(page.getByTitle(cellOf('list', TAGS).title)).toHaveTextContent(cellOf('list', TAGS).text)
    await expect.element(page.getByText('name', { exact: true })).toBeInTheDocument()
    const id = page.getByText('1', { exact: true })
    await expect.element(id).toBeInTheDocument()
    expect(getComputedStyle(id.element()).fontFamily).toMatch(/mono/i)
    await expect.element(page.getByText('Document 2 not found in a')).toBeInTheDocument()
    await expect.element(page.getByText('Collection c no longer exists')).toBeInTheDocument()
    await expect.element(page.getByText('Could not load a/4: boom')).toBeInTheDocument()
    expect(page.getByText('Loading a/1…').elements()).toHaveLength(0)
  })

  it('COMPONENTS.COMPOSITION-17: a reference picked before the node was shown again shows its document, though it is not saved', async () => {
    pickedDocument.mockImplementation(async picked => ({ ...picked, state: 'found', fields: [{ name: 'title', kind: 'string', value: 'Picked' }] }))

    await open({
      value: [reference('a', '1'), reference('a', '2')],
      documents: Promise.resolve([{ collection: 'a', id: '1', state: 'found', fields: [{ name: 'title', kind: 'string', value: 'Saved' }] }])
    })

    await expect.element(page.getByText('Picked', { exact: true })).toBeInTheDocument()
    await expect.element(page.getByText('Saved', { exact: true })).toBeInTheDocument()
    expect(pickedDocument.mock.calls).toEqual([[{ collection: 'a', id: '2' }]])
  })

  it('COMPONENTS.COMPOSITION-17: Open opens a new tab, for a reader only; an unaccepted collection is marked', async () => {
    await open({
      value: [reference('b', '1'), reference('a', '2')],
      accepted: ['a'],
      grants: reading('b'),
      documents: Promise.resolve([
        { collection: 'b', id: '1', state: 'found', fields: [] },
        { collection: 'a', id: '2', state: 'found', fields: [] }
      ])
    })

    const openLink = page.getByRole('link', { name: 'Open 1' })
    await expect.element(openLink).toHaveAttribute('target', '_blank')
    await expect.element(openLink).toHaveAttribute('href', '/collections/b/1')
    await expect.element(page.getByText('b is no longer accepted by this attribute')).toBeInTheDocument()
    expect(page.getByText('a is no longer accepted by this attribute').elements()).toHaveLength(0)
    expect(page.getByRole('link', { name: 'Open 2' }).elements()).toHaveLength(0)
  })

  it('COMPONENTS.COMPOSITION-17: Remove takes one reference out', async () => {
    const editor = await open({ value: [reference('a', '1'), reference('b', '2'), reference('a', '3')] })

    await page.getByRole('button', { name: 'Remove a/1' }).click()

    expect(editor.sent().at(-1)).toEqual([reference('b', '2'), reference('a', '3')])
  })
})

async function dragByKeyboard (handle: string, key: 'ArrowUp' | 'ArrowDown', index = 0): Promise<void> {
  const button = page.getByRole('button', { name: handle, exact: true }).nth(index).element() as HTMLElement
  button.focus()
  await userEvent.keyboard('{Enter}')
  flushSync()
  await userEvent.keyboard(`{${key}}`)
  flushSync()
  await userEvent.keyboard('{Escape}')
  flushSync()
}

describe('ordering the references', () => {
  it('COMPONENTS.COMPOSITION-16, COMPONENTS.COMPOSITION-17, COMPONENTS.COMPOSITION-22: document references render leading drag handles without arrow buttons and picker preserves interleaved order', async () => {
    const editor = await open({ value: [reference('a', '1'), reference('b', '1'), reference('a', '2')], pickable: ['a', 'b'] })
    for (const handle of ['Drag a/1', 'Drag b/1', 'Drag a/2']) {
      const button = page.getByRole('button', { name: handle }).element()
      expect(button.parentElement?.firstElementChild).toBe(button)
    }
    expect(page.getByRole('button', { name: /Move (Up|Down)/ }).elements()).toHaveLength(0)

    await dragByKeyboard('Drag b/1', 'ArrowUp')
    expect(editor.sent().at(-1)).toEqual([reference('b', '1'), reference('a', '1'), reference('a', '2')])

    await pick('a', ['1', '2', '3'])
    expect(editor.sent().at(-1)).toEqual([reference('b', '1'), reference('a', '1'), reference('a', '2'), reference('a', '3')])
  })
})
