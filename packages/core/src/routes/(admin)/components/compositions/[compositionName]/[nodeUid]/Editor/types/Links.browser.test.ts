import { describe, it, expect, vi, afterEach } from 'vitest'
import { flushSync, mount, unmount, type Component } from 'svelte'
import { page, userEvent } from 'vitest/browser'
import type { LinkAttributeValue } from '#lib/script/components/componentHeader/component/types.js'
import '../../../../../../../../app.css'

vi.mock('$app/state', () => ({ page: { data: { compositions: ['home', 'about'] } } }))

let mounted: ReturnType<typeof mount> | undefined

const links = async (): Promise<Component<Record<string, unknown>>> => {
  const path = './Links.svelte'
  return (await import(/* @vite-ignore */ path)).default
}

afterEach(() => {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
})

async function open (value: LinkAttributeValue[]): Promise<{ sent: () => LinkAttributeValue[][] }> {
  const sent: LinkAttributeValue[][] = []
  mounted = mount(await links(), {
    target: document.body,
    props: {
      data: {
        uid: 'links-1',
        name: 'Links',
        type: 'link',
        schema: { type: 'array', title: 'Links', description: '', required: false },
        value
      },
      onvalue: (next: LinkAttributeValue[]) => { sent.push(JSON.parse(JSON.stringify(next))) }
    }
  })
  flushSync()
  return { sent: () => sent }
}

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

describe('ordering the links', () => {
  it('COMPONENTS.COMPOSITION-22, COMPONENTS.COMPOSITION-12: links render leading drag handles, reorder preserving per-row draft state, and remove individually', async () => {
    const editor = await open([{ isExternal: false, compositionName: 'home' }, { isExternal: false, compositionName: 'about' }])
    await page.getByRole('checkbox', { name: 'External' }).nth(1).click()
    await page.getByPlaceholder('https://example.com').fill('https://example.com/x')
    expect(editor.sent().at(-1)).toEqual([{ isExternal: false, compositionName: 'home' }, { isExternal: true, url: 'https://example.com/x' }])

    const handles = page.getByRole('button', { name: 'Drag link' }).elements()
    expect(handles).toHaveLength(2)
    for (const handle of handles) expect(handle.parentElement?.firstElementChild).toBe(handle)
    expect(page.getByRole('button', { name: /Move (Up|Down)/ }).elements()).toHaveLength(0)

    await dragByKeyboard('Drag link', 'ArrowUp', 1)
    expect(editor.sent().at(-1)).toEqual([{ isExternal: true, url: 'https://example.com/x' }, { isExternal: false, compositionName: 'home' }])

    await page.getByRole('checkbox', { name: 'External' }).nth(0).click()
    expect(editor.sent().at(-1)).toEqual([{ isExternal: false, compositionName: 'about' }, { isExternal: false, compositionName: 'home' }])

    await page.getByRole('button', { name: 'Remove' }).nth(1).click()
    expect(editor.sent().at(-1)).toEqual([{ isExternal: false, compositionName: 'about' }])
  })
})
