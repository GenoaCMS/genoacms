import { describe, it, expect, afterEach } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import type { NumberMetaSchema } from '#lib/script/components/componentHeader/component/types.js'
import type { AttributeData } from '#lib/script/components/composition/entry/types.js'
import SchemaEditor from './Number.svelte'
import ValueInput from '../../../compositions/[compositionName]/[nodeUid]/Editor/types/Number.svelte'

let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
})

const numberSchema = (constraints: Partial<NumberMetaSchema> = {}): NumberMetaSchema =>
  ({ type: 'number', title: 'count', description: '', required: false, ...constraints })

function openSchemaEditor (schema: NumberMetaSchema): HTMLInputElement[] {
  mounted = mount(SchemaEditor, { target: document.body, props: { schema } })
  flushSync()
  return [...document.querySelectorAll('input')]
}

function openValueInput (schema: NumberMetaSchema): HTMLInputElement {
  const data = { uid: 'n', name: 'count', type: 'number', value: 0, schema } as AttributeData<'number'>
  mounted = mount(ValueInput, { target: document.body, props: { data, onvalue: () => {} } })
  flushSync()
  return document.querySelector('input') as HTMLInputElement
}

describe('the number attribute editors', () => {
  it('COMPONENTS.CATALOG-3: number attribute schema and composition value inputs accept decimals and preserve 0 bounds', () => {
    const schemaInputs = openSchemaEditor(numberSchema({ minimum: 0, maximum: 0 }))
    expect(schemaInputs).toHaveLength(4)
    for (const input of schemaInputs) expect(input.getAttribute('step')).toBe('any')
    unmount(mounted as ReturnType<typeof mount>)
    document.body.innerHTML = ''

    const unset = openValueInput(numberSchema({ minimum: 0, maximum: 0 }))
    expect(unset.getAttribute('step')).toBe('any')
    expect(unset.getAttribute('min')).toBe('0')
    expect(unset.getAttribute('max')).toBe('0')
    unmount(mounted as ReturnType<typeof mount>)
    document.body.innerHTML = ''

    const stepped = openValueInput(numberSchema({ multipleOf: 0.5 }))
    expect(stepped.getAttribute('step')).toBe('0.5')
    expect(stepped.hasAttribute('min')).toBe(false)
    expect(stepped.hasAttribute('max')).toBe(false)
  })
})
