import { describe, it, expect, afterEach } from 'vitest'
import { flushSync, mount, unmount, type Component } from 'svelte'
import { page } from 'vitest/browser'
import Attribute from './Attribute.svelte'
import { reactive } from '#lib/script/testing/reactive.svelte.js'

let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
})

const unnamedHeading = () => ({
  uid: '8c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f',
  name: '',
  type: 'string',
  schema: { type: 'string', title: 'Hero heading', description: '', required: false }
})

function openEditor (attribute: ReturnType<typeof unnamedHeading>): void {
  mounted = mount(Attribute as unknown as Component<Record<string, unknown>>, {
    target: document.body,
    props: { attribute, onvalue: () => {}, ondelete: () => {} }
  })
  flushSync()
}

describe('the inputs of an attribute', () => {
  it('COMPONENTS.CATALOG-15: registrar shows Label and Prop name inputs for attributes', async () => {
    const attribute = reactive(unnamedHeading())
    openEditor(attribute)

    const label = page.getByLabelText('Label:')
    const propName = page.getByLabelText('Prop name:')
    await expect.element(label).toHaveValue('Hero heading')
    await expect.element(propName).toHaveValue('')
    await expect.element(page.getByLabelText('Name:', { exact: true })).not.toBeInTheDocument()

    await label.fill('Page heading')
    await propName.fill('heading')

    expect(attribute.schema.title).toBe('Page heading')
    expect(attribute.name).toBe('heading')
  })
})
