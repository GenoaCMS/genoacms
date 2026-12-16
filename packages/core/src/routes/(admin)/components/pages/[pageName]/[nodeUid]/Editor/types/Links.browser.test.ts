import { describe, it, expect, vi, afterEach } from 'vitest'
import { flushSync, mount, unmount, type Component } from 'svelte'
import { page } from 'vitest/browser'
import type { LinkAttributeValue } from '#lib/script/components/componentHeader/component/types.js'
import '../../../../../../../../app.css'

vi.mock('$app/state', () => ({ page: { data: { pages: ['home', 'about'] } } }))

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

describe('ordering the links', () => {
  it('PGE-22, PGE-12: links reorder with Move Up/Down preserving per-row draft state and remove individually', async () => {
    const editor = await open([{ isExternal: false, pageName: 'home' }, { isExternal: false, pageName: 'about' }])
    await page.getByRole('checkbox', { name: 'External' }).nth(1).click()
    await page.getByPlaceholder('https://example.com').fill('https://example.com/x')
    expect(editor.sent().at(-1)).toEqual([{ isExternal: false, pageName: 'home' }, { isExternal: true, url: 'https://example.com/x' }])

    await page.getByRole('button', { name: 'Move Up' }).nth(1).click()
    expect(editor.sent().at(-1)).toEqual([{ isExternal: true, url: 'https://example.com/x' }, { isExternal: false, pageName: 'home' }])
    expect(page.getByRole('button', { name: 'Move Up' }).nth(0).element()).toBeDisabled()
    expect(page.getByRole('button', { name: 'Move Down' }).nth(1).element()).toBeDisabled()

    await page.getByRole('checkbox', { name: 'External' }).nth(0).click()
    expect(editor.sent().at(-1)).toEqual([{ isExternal: false, pageName: 'about' }, { isExternal: false, pageName: 'home' }])

    await page.getByRole('button', { name: 'Remove' }).nth(1).click()
    expect(editor.sent().at(-1)).toEqual([{ isExternal: false, pageName: 'about' }])
  })
})
