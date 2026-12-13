import { describe, it, expect, vi, afterEach } from 'vitest'
import { flushSync, mount, unmount, type Component } from 'svelte'
import { page } from 'vitest/browser'
import { reactive } from '#lib/script/testing/reactive.svelte.js'

interface CollectionSchema { type: 'string', minLength: 1, enum?: string[] }
interface DocumentReferenceSchema {
  type: 'array'
  title: string
  description: string
  required: boolean
  items: {
    type: 'object'
    properties: { collection: CollectionSchema, id: { type: 'string', minLength: 1 } }
    required: ['collection', 'id']
    additionalProperties: false
  }
  uniqueItems: true
  minItems?: number
  maxItems?: number
}

const mockedPage = vi.hoisted(() => ({ data: { collections: [] as string[] } }))

vi.mock('$app/state', () => ({ page: mockedPage }))

const editors = import.meta.glob<{ default: Component<Record<string, unknown>> }>('./DocumentReference.svelte')
async function editor (): Promise<Component<Record<string, unknown>>> {
  const load = editors['./DocumentReference.svelte']
  if (load === undefined) throw new Error('DocumentReference.svelte does not exist')
  return (await load()).default
}

let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
})

const schemaAccepting = (accepted?: string[]): DocumentReferenceSchema => ({
  type: 'array',
  title: 'authors',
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
  uniqueItems: true
})

async function openEditor (schema: DocumentReferenceSchema, collections: string[]): Promise<void> {
  mockedPage.data = { collections }
  mounted = mount(await editor(), { target: document.body, props: { schema } })
  flushSync()
}

const checkbox = (name: string) => page.getByRole('checkbox', { name, exact: true })
const limit = (name: RegExp) => page.getByRole('spinbutton', { name })
const offered = (): string[] =>
  [...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].map(input => input.labels?.[0]?.textContent?.trim() ?? '')

describe('choosing the accepted collections', () => {
  it.fails('CMP-14: every collection of the catalog is offered, and a vanished one is marked', async () => {
    const schema = reactive(schemaAccepting(['authors', 'gone']))
    await openEditor(schema, ['authors', 'articles'])

    await expect.element(page.getByText('Accepted collections')).toBeInTheDocument()
    expect(offered()).toEqual(['authors', 'articles', 'gone (no longer exists)'])
    await expect.element(checkbox('authors')).toBeChecked()
    await expect.element(checkbox('articles')).not.toBeChecked()
    await expect.element(checkbox('gone (no longer exists)')).toBeChecked()

    await checkbox('gone (no longer exists)').click()
    expect(schema.items.properties.collection.enum).toEqual(['authors'])

    await checkbox('authors').click()
    expect('enum' in schema.items.properties.collection).toBe(false)
    await expect.element(page.getByText('Any collection')).toBeInTheDocument()
  })

  it.fails('CMP-14: chosen names are kept in the catalog\'s order, and the item limits are edited', async () => {
    const schema = reactive(schemaAccepting())
    await openEditor(schema, ['authors', 'articles'])

    await checkbox('articles').click()
    await checkbox('authors').click()
    expect(schema.items.properties.collection.enum).toEqual(['authors', 'articles'])

    await limit(/min/i).fill('1')
    await limit(/max/i).fill('3')
    expect(schema.minItems).toBe(1)
    expect(schema.maxItems).toBe(3)
  })

  it.fails('CMP-14: a change replaces items and never mutates the schema it was given', async () => {
    const schema = schemaAccepting()
    const given = schema.items
    const before = structuredClone(given)
    await openEditor(schema, ['authors', 'articles'])

    await checkbox('authors').click()

    expect(given).toEqual(before)
    expect(schema.items).not.toBe(given)
    expect(schema.items.properties.collection.enum).toEqual(['authors'])
  })
})
