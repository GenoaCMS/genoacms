import { describe, it, expect, afterEach } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import MarkdownInput from './MarkdownInput.svelte'
import '../../../../../app.css'

const REM = 16
const SMALLEST_PREVIEW = 15 * REM
const PADDING = 2 * REM
const LONG_SOURCE = Array.from({ length: 80 }, (_, index) => `Line ${index}`).join('\n')

let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
})

function showInWidth (rem: number, value: string): void {
  const container = document.createElement('div')
  container.style.cssText = `width: ${rem}rem; container-type: inline-size`
  document.body.append(container)
  mounted = mount(MarkdownInput, { target: container, props: { value, onvalue: () => {} } })
  flushSync()
}

const boxOf = (selector: string): DOMRect | undefined => document.querySelector(selector)?.getBoundingClientRect()
const previewBox = (): DOMRect | undefined => boxOf('iframe[title="Preview"]')

async function boxes (): Promise<{ editor: DOMRect, preview: DOMRect }> {
  await expect.poll(() => boxOf('.cm-editor')).toBeDefined()
  await expect.poll(previewBox).toBeDefined()
  return { editor: boxOf('.cm-editor') as DOMRect, preview: previewBox() as DOMRect }
}

describe('the markdown field', () => {
  it.fails('COLLECTIONS.EDITOR-10: beside the code editor, the preview ends where a long source ends', async () => {
    showInWidth(43, LONG_SOURCE)

    const { editor, preview } = await boxes()

    expect(editor.height).toBeGreaterThan(2 * SMALLEST_PREVIEW)
    expect(preview.left).toBeGreaterThanOrEqual(editor.right)
    expect(Math.abs(editor.bottom - preview.bottom)).toBeLessThanOrEqual(PADDING)
  })

  it.fails('COLLECTIONS.EDITOR-10: beside a short source, the preview is at least 15rem high', async () => {
    showInWidth(60, 'Short')

    const { preview } = await boxes()

    expect(preview.height).toBeGreaterThanOrEqual(SMALLEST_PREVIEW)
  })

  it.fails('COLLECTIONS.EDITOR-10: below the code editor, the preview is 15rem high', async () => {
    showInWidth(41, LONG_SOURCE)

    const { editor, preview } = await boxes()

    expect(preview.top).toBeGreaterThanOrEqual(editor.bottom)
    expect(preview.height).toBeCloseTo(SMALLEST_PREVIEW, 0)
  })
})
