import { describe, it, expect, afterEach } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import type { CollectionReference, JsonSchema } from '@genoacms/contracts/database'
import { page, userEvent } from 'vitest/browser'
import Editor from './Editor.svelte'

type Data = Record<string, unknown>

const snapshot = (value: Data): Data => JSON.parse(JSON.stringify(value))

let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
})

const collectionOf = (properties: Record<string, JsonSchema>): CollectionReference =>
  ({ name: 'articles', primaryKey: { key: 'id', schema: { type: 'string' } }, schema: { type: 'object', properties } })

/** The parent's side of a controlled editor: what was reported becomes the value it is given next. */
function adopt (value: Data, reported: Data): Data {
  for (const key of Object.keys(value)) delete value[key]
  return Object.assign(value, reported)
}

function openEditor (properties: Record<string, JsonSchema>, value: Data = {}): { latest: () => Data, raw: () => Data } {
  let latest: Data = snapshot(value)
  let raw: Data = { ...value }
  mounted = mount(Editor, {
    target: document.body,
    props: {
      collectionReference: collectionOf(properties),
      value,
      onvalue: (next: Data) => {
        raw = { ...next }
        latest = snapshot(next)
        return adopt(value, next)
      }
    }
  })
  flushSync()
  return { latest: () => latest, raw: () => raw }
}

describe('defaults on mount', () => {
  const discriminatedObject = {
    type: 'object',
    discriminator: { propertyName: 'type' },
    oneOf: [{ properties: { type: { const: 'hero' }, headline: { type: 'string' } } }]
  }

  it('COLLECTIONS.EDITOR-5: mounting Editor on a partial document does not write defaults or optional object consts', () => {
    const reported: Data[] = []
    const value: Data = {}
    mounted = mount(Editor, {
      target: document.body,
      props: {
        collectionReference: collectionOf({
          string: { type: 'string' },
          markdown: { type: 'string', format: 'markdown' },
          number: { type: 'number' },
          boolean: { type: 'boolean' },
          choice: { type: 'string', enum: ['a', 'b'], default: 'b' },
          block: discriminatedObject,
          constant: { const: 'fixed' },
          list: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' } } } }
        }),
        value,
        onvalue: (next: Data) => reported.push(snapshot(next))
      }
    })
    flushSync()

    expect(reported).toEqual([])
    expect(value).toStrictEqual({})
  })

  it('COLLECTIONS.EDITOR-5: a field that has a value keeps it', () => {
    const stored = { string: 'kept', number: 7, boolean: true }
    const editor = openEditor({ string: { type: 'string' }, number: { type: 'number' }, boolean: { type: 'boolean' } }, { ...stored })

    expect(editor.latest()).toStrictEqual(stored)
  })

  it('COLLECTIONS.EDITOR-5: toggling an absent boolean stores true', async () => {
    const editor = openEditor({ done: { type: 'boolean' } })
    await userEvent.click(page.getByLabelText('done', { exact: true }))
    expect(editor.latest()).toStrictEqual({ done: true })
  })
})

describe('lists', () => {
  it('COLLECTIONS.EDITOR-11: adding an item to a scalar or discriminated-object list seeds a valid initial item', async () => {
    const scalars = openEditor({ tags: { type: 'array', items: { type: 'string' } } })
    await userEvent.click(page.getByRole('button', { name: 'Add item' }))
    expect(scalars.latest()).toStrictEqual({ tags: [''] })

    unmount(mounted as ReturnType<typeof mount>)
    document.body.innerHTML = ''

    const blocks = openEditor({
      blocks: {
        type: 'array',
        items: {
          type: 'object',
          discriminator: { propertyName: 'type' },
          oneOf: [
            { properties: { type: { const: 'hero' }, headline: { type: 'string', default: 'Welcome' } } },
            { properties: { type: { const: 'rich' }, body: { type: 'string' } } }
          ]
        }
      }
    })
    await userEvent.click(page.getByRole('button', { name: 'Add item' }))
    expect(blocks.latest()).toStrictEqual({ blocks: [{ type: 'hero', headline: 'Welcome' }] })
  })

  it('COLLECTIONS.EDITOR-11: an added number or boolean item starts at 0 or false', async () => {
    const numbers = openEditor({ sizes: { type: 'array', items: { type: 'number' } } })
    await userEvent.click(page.getByRole('button', { name: 'Add item' }))
    expect(numbers.latest()).toStrictEqual({ sizes: [0] })

    unmount(mounted as ReturnType<typeof mount>)
    document.body.innerHTML = ''

    const flags = openEditor({ flags: { type: 'array', items: { type: 'boolean' } } })
    await userEvent.click(page.getByRole('button', { name: 'Add item' }))
    expect(flags.latest()).toStrictEqual({ flags: [false] })
  })

  it('COLLECTIONS.EDITOR-11: an added item applies schema.default and seeds nested arrays as []', async () => {
    const defaulted = openEditor({ labels: { type: 'array', items: { type: 'string', default: 'untitled' } } })
    await userEvent.click(page.getByRole('button', { name: 'Add item' }))
    expect(defaulted.latest()).toStrictEqual({ labels: ['untitled'] })

    unmount(mounted as ReturnType<typeof mount>)
    document.body.innerHTML = ''

    const matrix = openEditor({ rows: { type: 'array', items: { type: 'array', items: { type: 'string' } } } })
    await userEvent.click(page.getByRole('button', { name: 'Add item' }))
    expect(matrix.latest()).toStrictEqual({ rows: [[]] })
  })
})

describe('numbers', () => {
  it('COLLECTIONS.EDITOR-7: a number field stores the number typed, decimals included', async () => {
    const editor = openEditor({ price: { type: 'number' } })
    await userEvent.fill(page.getByLabelText('price', { exact: true }), '13.9')
    expect(editor.latest()).toStrictEqual({ price: 13.9 })
  })

  it('COLLECTIONS.EDITOR-7: clearing a number field removes the key instead of storing 0', async () => {
    const editor = openEditor({ count: { type: 'number' } }, { count: 5 })
    await userEvent.clear(page.getByLabelText('count', { exact: true }))
    expect('count' in editor.raw()).toBe(false)
    expect(editor.latest()).not.toHaveProperty('count')
  })
})

describe('choices', () => {
  async function choose (field: string, option: string): Promise<void> {
    await userEvent.click(page.getByRole('group', { name: new RegExp(`^${field}\\b`) }).getByPlaceholder('Select an option...'))
    await userEvent.click(page.getByRole('option', { name: option, exact: true }))
  }

  it('COLLECTIONS.EDITOR-8: a choice offers each option as text', async () => {
    openEditor({ size: { type: 'number', enum: [1, 2, 3] } })
    await userEvent.click(page.getByPlaceholder('Select an option...'))
    const options = page.getByRole('option').elements().map(option => option.textContent?.trim())
    expect(options).toEqual(['1', '2', '3'])
  })

  it('COLLECTIONS.EDITOR-8: clearing a chosen enum removes the key', async () => {
    const editor = openEditor({ status: { type: 'string', enum: ['draft', 'published'] } }, { status: 'draft' })
    await userEvent.click(page.getByRole('button', { name: 'Clear selection' }))
    expect('status' in editor.raw()).toBe(false)
    expect(editor.latest()).not.toHaveProperty('status')
  })

  it('COLLECTIONS.EDITOR-8: a choice stores the option of its original type', async () => {
    const editor = openEditor({ size: { type: 'number', enum: [1, 2, 3] }, flag: { type: 'boolean', enum: [true, false] } })
    await choose('size', '2')
    await choose('flag', 'false')
    expect(editor.latest()).toStrictEqual({ size: 2, flag: false })
  })
})

describe('the editor\'s document', () => {
  it('COLLECTIONS.EDITOR-9: fields the schema does not declare keep their stored values', async () => {
    const editor = openEditor({ title: { type: 'string' } }, { title: 'Old', legacy: { kept: true } })
    await userEvent.fill(page.getByLabelText('title', { exact: true }), 'New')
    expect(editor.latest()).toStrictEqual({ title: 'New', legacy: { kept: true } })
  })

  it('COLLECTIONS.EDITOR-9: every change is reported as the whole document', async () => {
    const reported: Data[] = []
    mounted = mount(Editor, {
      target: document.body,
      props: {
        collectionReference: collectionOf({ title: { type: 'string' }, body: { type: 'string' } }),
        value: { title: 'a', body: 'b' },
        onvalue: (next: Data) => {
          reported.push(snapshot(next))
          return next
        }
      }
    })
    flushSync()
    await userEvent.fill(page.getByLabelText('body', { exact: true }), 'c')
    expect(reported.at(-1)).toStrictEqual({ title: 'a', body: 'c' })
  })
})

describe('the control of each field', () => {
  const group = (name: string) => page.getByRole('group', { name: new RegExp(`^${name}\\b`) })

  it('COLLECTIONS.EDITOR-4: each kind of schema gets its control, in the order of precedence', async () => {
    const editor = openEditor({
      author: { type: 'string', title: 'reference', 'x-reference': 'authors' },
      id: { type: 'string', format: 'uuid' },
      summary: { type: 'string', format: 'text' },
      body: { type: 'string', format: 'markdown' },
      size: { type: 'string', enum: ['s', 'm'] },
      title: { type: 'string' },
      count: { type: 'number' },
      done: { type: 'boolean' },
      contributors: { type: 'array', items: { type: 'string', title: 'reference', 'x-reference': 'authors' } },
      images: { type: 'array', items: { type: 'object', title: 'storageResource', properties: { bucket: { type: 'string' }, name: { type: 'string' } } } },
      cover: { title: 'storageResource', oneOf: [{ type: 'object' }, { type: 'null' }] },
      tags: { type: 'array', items: { type: 'string' } },
      meta: { type: 'object', properties: { inner: { type: 'string' } } },
      kind: { const: 'article' },
      age: { type: 'integer' }
    }, { age: 41 })

    await expect.element(group('author').getByRole('link', { name: 'Choose from authors' })).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'Generate UUID' })).toBeVisible()
    expect(page.getByLabelText('summary', { exact: true }).element().tagName).toBe('TEXTAREA')
    expect(group('body').element().querySelector('.cm-editor')).not.toBeNull()
    await expect.element(group('size').getByPlaceholder('Select an option...')).toBeVisible()
    expect(page.getByLabelText('title', { exact: true }).element().getAttribute('type')).toBe(null)
    expect(page.getByLabelText('count', { exact: true }).element().getAttribute('type')).toBe('number')
    expect(page.getByLabelText('done', { exact: true }).element().getAttribute('type')).toBe('checkbox')
    await expect.element(group('contributors').getByRole('link', { name: 'Choose from authors' })).toBeVisible()
    await expect.element(group('images').getByRole('link', { name: 'Choose files from storage' })).toBeVisible()
    await expect.element(group('cover').getByRole('link', { name: 'Choose a file from storage' })).toBeVisible()
    await expect.element(group('tags').getByRole('button', { name: 'Add item' })).toBeVisible()
    await expect.element(group('meta').getByLabelText('inner', { exact: true })).toBeVisible()
    expect(page.getByText('kind', { exact: true }).elements()).toHaveLength(0)
    expect(page.getByLabelText('age', { exact: true }).element().getAttribute('type')).toBe('number')
    expect(editor.latest()).toStrictEqual({ age: 41 })
  })
})

describe('integer, nullable and reference schemas', () => {
  it('COLLECTIONS.EDITOR-4, COLLECTIONS.EDITOR-6, COLLECTIONS.EDITOR-7: integer, number, nullable type lists, and reference hints behave as specified', async () => {
    openEditor({
      age: { type: 'integer' },
      optionalAge: { type: ['integer', 'null'] },
      ratio: { type: 'number' },
      bio: { type: ['string', 'null'] },
      nickname: { type: ['null', 'string'] },
      author: { type: 'string', title: 'reference', 'x-reference': 'authors', description: 'Post author' },
      coauthors: { type: 'array', items: { type: 'string', title: 'reference', 'x-reference': 'authors' } }
    })

    expect(page.getByLabelText('age', { exact: true }).element().getAttribute('step')).toBe('1')
    expect(page.getByLabelText('optionalAge', { exact: true }).element().getAttribute('step')).toBe('1')
    expect(page.getByLabelText('ratio', { exact: true }).element().getAttribute('step')).toBe('any')
    expect(page.getByLabelText('bio', { exact: true }).element().tagName).toBe('INPUT')
    expect(page.getByLabelText('nickname', { exact: true }).element().tagName).toBe('INPUT')
    expect(page.getByText('→ authors').elements()).toHaveLength(1)
    await expect.element(page.getByText('0 documents · authors')).toBeVisible()
  })

  it('COLLECTIONS.EDITOR-6: a reference schema with only description and no x-reference is rejected rather than reading description', () => {
    expect(() => openEditor({
      untypedRef: { type: 'string', title: 'reference', description: 'Should not become target' }
    })).toThrow('For reference use helper function')
  })
})

describe('objects and variants', () => {
  const block = {
    type: 'object',
    discriminator: { propertyName: 'type' },
    oneOf: [
      { properties: { type: { const: 'hero' }, headline: { type: 'string' } } },
      { properties: { type: { const: 'rich' }, body: { type: 'string' } } },
      { properties: { caption: { type: 'string' } } }
    ]
  }

  it('COLLECTIONS.EDITOR-12: variants are listed by the constant of their discriminator, or by their index', async () => {
    openEditor({ block })

    expect(page.getByRole('radio').elements().map(radio => radio.getAttribute('value'))).toEqual(['hero', 'rich', '2'])
  })

  it('COLLECTIONS.EDITOR-12: the variant shown is the one whose constant equals the discriminator of the value', async () => {
    openEditor({ block }, { block: { type: 'rich', body: 'text' } })

    await expect.element(page.getByLabelText('body', { exact: true })).toHaveValue('text')
    expect(page.getByLabelText('headline', { exact: true }).elements()).toHaveLength(0)
  })

  it('COLLECTIONS.EDITOR-12: a value whose discriminator matches no variant shows the first', async () => {
    openEditor({ block }, { block: { type: 'unknown' } })

    await expect.element(page.getByLabelText('headline', { exact: true })).toBeVisible()
  })

  it('COLLECTIONS.EDITOR-12: choosing a variant removes the fields it does not declare and sets the discriminator', async () => {
    const editor = openEditor({ block }, { block: { type: 'rich', body: 'text', stray: true } })
    await userEvent.click(page.getByText('hero', { exact: true }))

    expect(editor.latest()).toStrictEqual({ block: { type: 'hero' } })
  })

  it('COLLECTIONS.EDITOR-5, COLLECTIONS.EDITOR-12: editing a field inside an absent discriminated object sets the displayed variant discriminator', async () => {
    const editor = openEditor({ block })
    await userEvent.fill(page.getByLabelText('headline', { exact: true }), 'Hello')

    expect(editor.latest()).toStrictEqual({ block: { type: 'hero', headline: 'Hello' } })
  })
})
