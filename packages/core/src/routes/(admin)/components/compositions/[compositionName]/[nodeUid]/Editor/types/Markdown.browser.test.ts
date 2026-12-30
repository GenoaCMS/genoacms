import { describe, it, expect, vi, afterEach } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { page, userEvent } from 'vitest/browser'
import type { MarkdownAttributeType } from '#lib/script/components/componentHeader/component/types.js'
import type { AttributeData } from '#lib/script/components/composition/entry/types.js'
import Markdown from './Markdown.svelte'
import '../../../../../../../../app.css'

let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
})

const SOURCE = '# A heading'

const attributeData = (): AttributeData<MarkdownAttributeType> => ({
  uid: 'body-uid',
  name: 'body',
  type: 'markdown',
  schema: { type: 'string', title: 'body', description: '', required: false },
  value: SOURCE
})

const boxOf = (selector: string): DOMRect | undefined => document.querySelector(selector)?.getBoundingClientRect()
const codeEditor = (): HTMLElement | null => document.querySelector('.cm-content')
const previewHeading = (): string | null | undefined =>
  document.querySelector<HTMLIFrameElement>('iframe[title="Preview"]')?.contentDocument?.querySelector('h1')?.textContent

async function openDialog (): Promise<{ onvalue: ReturnType<typeof vi.fn<(value: string) => void>> }> {
  const onvalue = vi.fn<(value: string) => void>()
  mounted = mount(Markdown, { target: document.body, props: { data: attributeData(), onvalue } })
  flushSync()
  await page.getByRole('button', { name: 'Open markdown editor' }).click()
  await expect.poll(codeEditor).not.toBeNull()
  return { onvalue }
}

describe('a markdown attribute', () => {
  it('COMPONENTS.COMPOSITION-24: the dialog shows the source and its preview', async () => {
    await openDialog()

    expect(codeEditor()?.textContent).toContain(SOURCE)
    await expect.poll(previewHeading).toBe('A heading')
  })

  it.each([{ width: 500 }, { width: 1200 }])('COMPONENTS.COMPOSITION-24: the preview stands right of the source and fills the dialog at $width pixels', async ({ width }) => {
    const height = 800
    await page.viewport(width, height)
    await openDialog()

    await expect.poll(() => boxOf('iframe[title="Preview"]')).toBeDefined()
    const source = boxOf('.cm-editor') as DOMRect
    const preview = boxOf('iframe[title="Preview"]') as DOMRect

    expect(preview.left).toBeGreaterThanOrEqual(source.right)
    expect(preview.height).toBeGreaterThan(0.7 * height)
  })

  it('COMPONENTS.COMPOSITION-24: a change of the source changes the value', async () => {
    const { onvalue } = await openDialog()

    await userEvent.click(codeEditor() as HTMLElement)
    await userEvent.keyboard('{End} and more')

    await expect.poll(() => onvalue.mock.lastCall?.[0]).toBe(`${SOURCE} and more`)
  })
})
