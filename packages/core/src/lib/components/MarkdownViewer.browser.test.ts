import { describe, it, expect, afterEach } from 'vitest'
import { flushSync, hydrate, mount, unmount } from 'svelte'
import { commands } from 'vitest/browser'
import MarkdownViewer from './MarkdownViewer.svelte'
import { reactive } from '#lib/script/testing/reactive.svelte.js'
import '../../app.css'

declare module 'vitest/browser' {
  interface BrowserCommands {
    renderOnServer: (component: string, props: Record<string, unknown>) => Promise<string>
  }
}

const VIEWER_PATH = '/src/lib/components/MarkdownViewer.svelte'
const PERMISSIONS = ['allow-popups', 'allow-popups-to-escape-sandbox', 'allow-same-origin']

let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
  document.documentElement.removeAttribute('data-mode')
})

function sizedBox (): HTMLDivElement {
  const box = document.createElement('div')
  box.style.cssText = 'width: 320px; height: 240px'
  document.body.append(box)
  return box
}

function show (markdown: string, target: HTMLElement = sizedBox()): { markdown: string } {
  const props = reactive({ markdown })
  mounted = mount(MarkdownViewer, { target, props })
  flushSync()
  return props
}

function change (props: { markdown: string }, markdown: string): void {
  props.markdown = markdown
  flushSync()
}

const previewFrame = (): HTMLIFrameElement | null => document.querySelector('iframe[title="Preview"]')
const previewBody = (): HTMLElement | undefined => previewFrame()?.contentDocument?.body ?? undefined
const previewText = (): string => previewBody()?.textContent ?? ''
const previewBackground = (): string => {
  const body = previewBody()
  return body?.ownerDocument.defaultView?.getComputedStyle(body).backgroundColor ?? ''
}
const previewColorScheme = (): string => {
  const root = previewFrame()?.contentDocument?.documentElement
  return root?.ownerDocument.defaultView?.getComputedStyle(root).colorScheme ?? ''
}

function previewMode (): 'light' | 'dark' | undefined {
  const channels = previewBackground().match(/^rgb\((\d+), (\d+), (\d+)\)$/)?.slice(1).map(Number)
  if (channels === undefined) return undefined
  return Math.max(...channels) < 128 ? 'dark' : 'light'
}

const previewShows = async (text: string): Promise<void> => {
  await expect.poll(previewText).toContain(text)
}

const loaded = async (frame: HTMLIFrameElement): Promise<void> => {
  await new Promise(resolve => { frame.addEventListener('load', resolve, { once: true }) })
}

function elementAtCentreOf (element: Element): Element | null {
  const { left, top, width, height } = element.getBoundingClientRect()
  return document.elementFromPoint(left + width / 2, top + height / 2)
}

function besideAndPreview (): { beside: HTMLElement, box: HTMLElement } {
  const beside = document.createElement('p')
  beside.textContent = 'Beside the preview'
  beside.style.cssText = 'width: 200px; height: 40px'
  document.body.append(beside)
  return { beside, box: sizedBox() }
}

describe('the markdown preview', () => {
  it.fails('COLLECTIONS.EDITOR-10: the preview is a frame that runs no script and sends no form', async () => {
    show('Any **markdown**')

    expect(previewFrame()).not.toBeNull()
    expect([...previewFrame()?.sandbox ?? []].sort()).toEqual(PERMISSIONS)
  })

  it.fails('COLLECTIONS.EDITOR-10: a style of the markdown changes nothing outside the preview', async () => {
    const { beside, box } = besideAndPreview()

    show('Hello <style>body { display: none }</style>\n\n<div style="position:fixed; inset:0">covering</div>', box)

    await previewShows('Hello')
    await previewShows('covering')
    expect(beside.checkVisibility()).toBe(true)
    expect(elementAtCentreOf(beside)).toBe(beside)
  })

  it.fails('COLLECTIONS.EDITOR-10, COMPONENTS.TREE-3: the preview holds no style and no form of the markdown', async () => {
    show('Hello <style>body { display: none }</style>\n\n<form action="https://evil.test/"><p>asked</p></form>')

    await previewShows('Hello')
    await previewShows('asked')
    expect(previewBody()?.querySelector('style, form')).toBeNull()
    expect(previewBody()?.checkVisibility()).toBe(true)
  })

  it.fails('COLLECTIONS.EDITOR-10: the preview follows the source and keeps its scroll position', async () => {
    const long = Array.from({ length: 60 }, (_, index) => `Paragraph ${index}`).join('\n\n')
    const props = show(long)
    await previewShows('Paragraph 59')
    previewFrame()?.contentWindow?.scrollTo(0, 200)
    const scrolled = previewFrame()?.contentWindow?.scrollY
    expect(scrolled).toBeGreaterThan(100)

    change(props, `${long}\n\nThe last words`)

    await previewShows('The last words')
    expect(previewFrame()?.contentWindow?.scrollY).toBe(scrolled)
  })

  const LINKS = [
    { name: 'a plain link', markdown: '[there](https://example.com/)', selector: 'a' },
    { name: 'a link with rel="opener"', markdown: '<a href="https://example.com/" rel="opener">there</a>', selector: 'a' },
    { name: 'a link in an svg', markdown: '<svg><a href="https://example.com/"><text x="0" y="20">there</text></a></svg>', selector: 'svg a' },
    { name: 'an area', markdown: '<map name="m"><area href="https://example.com/" shape="rect" coords="0,0,9,9"></map>', selector: 'area' }
  ]

  const expectIsolatedLinks = async (selector: string, count: number): Promise<void> => {
    await expect.poll(() => previewBody()?.querySelectorAll(selector).length).toBe(count)
    for (const link of previewBody()?.querySelectorAll(selector) ?? []) {
      const rel = (link.getAttribute('rel') ?? '').split(/\s+/)
      expect(link.getAttribute('target')).toBe('_blank')
      expect(rel).toContain('noopener')
      expect(rel).not.toContain('opener')
    }
  }

  it.fails.each(LINKS)('COLLECTIONS.EDITOR-10: a link opens in a new tab that cannot reach back: $name', async ({ markdown, selector }) => {
    const props = show(markdown)
    await expectIsolatedLinks(selector, 1)

    change(props, `${markdown}\n\n${markdown}`)

    await expectIsolatedLinks(selector, 2)
  })

  const MATHML = 'http://www.w3.org/1998/Math/MathML'
  const FORMULA_LINKS = ['href', 'xlink:href'].map(name => ({ name }))
  const linkedFormula = (name: string): string =>
    `<math ${name}="https://example.com/"><mrow ${name}="https://example.com/"><mtext>there</mtext></mrow></math>`
  const SVG_IMAGE = '<svg><image href="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="1" height="1"></image></svg>'

  const expectSilentFormulas = async (name: string, count: number): Promise<void> => {
    await expect.poll(() => previewBody()?.querySelectorAll('mrow').length).toBe(count)
    const parts = [...previewBody()?.querySelectorAll('math, math *') ?? []].filter(part => part.namespaceURI === MATHML)
    expect(parts.length).toBeGreaterThanOrEqual(2 * count)
    expect(parts.filter(part => part.hasAttribute(name))).toEqual([])
    expect(previewBody()?.querySelector('svg image')?.getAttribute('href')).toContain('data:image/gif')
  }

  it.fails.each(FORMULA_LINKS)('COLLECTIONS.EDITOR-10: a link of a formula does nothing: $name', async ({ name }) => {
    const formula = linkedFormula(name)
    const props = show(`${formula}\n\n${SVG_IMAGE}`)
    await expectSilentFormulas(name, 1)

    change(props, `${formula}\n\n${formula}\n\n${SVG_IMAGE}`)

    await expectSilentFormulas(name, 2)
  })

  it.fails('COLLECTIONS.EDITOR-10: the preview shows what is behind it until the page is interactive', async () => {
    const target = sizedBox()
    target.innerHTML = await commands.renderOnServer(VIEWER_PATH, { markdown: 'Some text' })
    const served = target.querySelector<HTMLIFrameElement>('iframe[title="Preview"]')
    expect(served).not.toBeNull()
    await loaded(served as HTMLIFrameElement)

    expect(previewText()).toBe('')
    expect(previewBackground()).toBe('rgba(0, 0, 0, 0)')
    expect(previewColorScheme()).toBe('normal')
  })

  it.fails('COLLECTIONS.EDITOR-10: the preview fills a frame that was loaded before it', async () => {
    const props = { markdown: '# Rendered on the server' }
    const target = sizedBox()
    target.innerHTML = await commands.renderOnServer(VIEWER_PATH, props)
    const served = target.querySelector<HTMLIFrameElement>('iframe[title="Preview"]')
    expect(served).not.toBeNull()
    await loaded(served as HTMLIFrameElement)

    mounted = hydrate(MarkdownViewer, { target, props })
    flushSync()

    await previewShows('Rendered on the server')
    expect(previewFrame()).toBe(served)
  })

  const MODES = [
    { mode: 'dark', attribute: 'dark', shown: 'dark' },
    { mode: 'light', attribute: 'light', shown: 'light' },
    { mode: 'absent', attribute: undefined, shown: 'dark' }
  ]

  it.fails.each(MODES)('COLLECTIONS.EDITOR-10: the preview starts in the mode of the CMS: $mode', async ({ attribute, shown }) => {
    if (attribute !== undefined) document.documentElement.setAttribute('data-mode', attribute)

    show('Some text')

    await previewShows('Some text')
    await expect.poll(previewMode).toBe(shown)
  })

  it.fails.each(MODES)('COLLECTIONS.EDITOR-10: the scrollbar of the preview has the mode of the CMS: $mode', async ({ attribute, shown }) => {
    if (attribute !== undefined) document.documentElement.setAttribute('data-mode', attribute)
    show('Some text')
    await expect.poll(previewColorScheme).toBe(shown)

    const other = shown === 'dark' ? 'light' : 'dark'
    document.documentElement.setAttribute('data-mode', other)

    await expect.poll(previewColorScheme).toBe(other)
  })

  it.fails('COLLECTIONS.EDITOR-10: the preview follows the mode of the CMS', async () => {
    document.documentElement.setAttribute('data-mode', 'light')
    show('Some text')
    await expect.poll(previewMode).toBe('light')

    document.documentElement.setAttribute('data-mode', 'dark')
    await expect.poll(previewMode).toBe('dark')

    document.documentElement.setAttribute('data-mode', 'light')
    await expect.poll(previewMode).toBe('light')
  })
})
