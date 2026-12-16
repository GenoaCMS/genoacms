import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { flushSync, mount, unmount, type Component } from 'svelte'
import { page } from 'vitest/browser'
import { reactive } from '#lib/script/testing/reactive.svelte.js'
import { attribute, header, node } from '#lib/script/testing/components.js'

interface PreviewFrameProps {
  page: string
  previewURL: string
  workingContents: Record<string, unknown>
  componentSchemas: Record<string, unknown>
  activeNodeUid: string
}

const { issuePreviewGrant, resolvePreviewComponentPin, resolvePreviewLinkURL, resolvePreviewStorageURL, goto } = vi.hoisted(() => ({
  issuePreviewGrant: vi.fn(),
  resolvePreviewComponentPin: vi.fn(),
  resolvePreviewLinkURL: vi.fn(),
  resolvePreviewStorageURL: vi.fn(),
  goto: vi.fn()
}))

vi.mock('./draft.remote', () => ({ issuePreviewGrant, resolvePreviewComponentPin, resolvePreviewLinkURL, resolvePreviewStorageURL }))
vi.mock('$app/navigation', () => ({ goto }))

const NOT_A_WEB_URL = 'The preview URL must be an http: or https: URL without credentials'
const SITE_URL = 'http://localhost:1/home'

let mounted: ReturnType<typeof mount> | undefined
const scripted = window as unknown as { ran?: unknown }

beforeEach(() => {
  issuePreviewGrant.mockReset()
  issuePreviewGrant.mockResolvedValue({ grant: { alg: 'ML-DSA-65', keyId: 'issuer', type: 'genoacms.previewGrant.v1', payload: { page: 'home' }, signature: 'Z3JhbnQ=' }, issuedAt: Date.now(), expiresAt: Date.now() + 600_000, publications: {}, pageURLs: {}, storageURLs: {} })
})

afterEach(() => {
  if (mounted !== undefined) unmount(mounted)
  vi.restoreAllMocks()
  mounted = undefined
  delete scripted.ran
  document.body.innerHTML = ''
})

const previewFrame = async (): Promise<Component<PreviewFrameProps>> => {
  const path = './PreviewFrame.svelte'
  return (await import(/* @vite-ignore */ path)).default
}

const show = async (previewURL: string): Promise<PreviewFrameProps> => {
  const props = reactive<PreviewFrameProps>({
    page: 'home',
    previewURL,
    workingContents: { rootNodeUid: 'root', nodes: { root: { uid: 'root', entryReference: 'section', name: 'Section', data: {} } } },
    componentSchemas: {},
    activeNodeUid: 'root'
  })
  mounted = mount(await previewFrame(), { target: document.body, props })
  flushSync()
  return props
}

const frames = (): NodeListOf<HTMLIFrameElement> => document.querySelectorAll('iframe')
const pause = async (): Promise<void> => { await new Promise(resolve => setTimeout(resolve, 100)) }

describe('the preview frame', () => {
  it('DRF-2: an empty preview URL shows no frame', async () => {
    await show('')

    await expect.element(page.getByText('No preview URL set')).toBeVisible()
    expect(frames()).toHaveLength(0)
    expect(issuePreviewGrant).not.toHaveBeenCalled()
  })

  it('DRF-2, NF36: a javascript: preview URL is never framed', async () => {
    await show('javascript:parent.ran=1')
    await pause()

    await expect.element(page.getByText(NOT_A_WEB_URL)).toBeVisible()
    expect(frames()).toHaveLength(0)
    expect(scripted.ran).toBeUndefined()
    expect(issuePreviewGrant).not.toHaveBeenCalled()
  })

  it('DRF-2: an http URL is framed', async () => {
    await show(SITE_URL)

    await expect.element(page.getByTitle('Preview')).toBeInTheDocument()
    expect(document.querySelector('iframe[title="Preview"]')?.getAttribute('src')).toBe(SITE_URL)
  })

  it('DRF-4: a new origin starts with nothing shown', async () => {
    const id = '00000000-0000-4000-8000-000000000000'
    vi.spyOn(crypto, 'randomUUID').mockReturnValue(id)
    const props = await show(SITE_URL)
    await pause()
    window.dispatchEvent(new MessageEvent('message', {
      data: { protocol: 'genoacms.preview.v1', kind: 'refused', id, reason: 'superseded' },
      origin: new URL(SITE_URL).origin,
      source: frames()[0].contentWindow
    }))
    await expect.element(page.getByText('Preview refused: superseded')).toBeVisible()

    props.previewURL = 'http://localhost:2/home'
    flushSync()
    await pause()

    expect(document.body.textContent).not.toContain('Preview refused')
  })
})

const PROTOCOL = 'genoacms.preview.v1'
const LIVE_URL = 'http://localhost:1/home'
const LIVE_ORIGIN = new URL(LIVE_URL).origin
const DEBOUNCE_MS = 80
const section = header('3e9c8d5b-4f60-4182-8d2e-3f4a5b6c7d8e', 'Section', [attribute.string('heading-uid', 'heading'), attribute.components('children-uid', 'children')])

interface LiveProps {
  page: string
  previewURL: string
  workingContents: Record<string, unknown>
  componentSchemas: Record<string, unknown>
  activeNodeUid: string
}

const workingWith = (heading: string): Record<string, unknown> => ({
  rootNodeUid: 'root',
  nodes: {
    root: node('root', section, { 'heading-uid': heading, 'children-uid': ['c1'] }),
    c1: node('c1', section, { 'heading-uid': 'child' })
  }
})

const grantContext = (over: Record<string, unknown> = {}) => ({
  grant: { alg: 'ML-DSA-65', keyId: 'issuer', type: 'genoacms.previewGrant.v1', payload: { page: 'home' }, signature: 'Z3JhbnQ=' },
  issuedAt: Date.now(),
  expiresAt: Date.now() + 600_000,
  publications: { [section.uid]: { type: 'prebuilt', uid: section.uid, publicationId: 'pub-1' } },
  pageURLs: {},
  storageURLs: {},
  ...over
})

const live = async (): Promise<{ props: LiveProps, site: { postMessage: ReturnType<typeof vi.fn> } }> => {
  const props = reactive<LiveProps>({
    page: 'home',
    previewURL: LIVE_URL,
    workingContents: workingWith('first'),
    componentSchemas: { [section.uid]: section },
    activeNodeUid: 'root'
  })
  mounted = mount(await previewFrame() as unknown as Component<LiveProps>, { target: document.body, props })
  flushSync()
  await expect.element(page.getByTitle('Preview')).toBeInTheDocument()
  const site = { postMessage: vi.fn() }
  Object.defineProperty(frames()[0], 'contentWindow', { configurable: true, get: () => site })
  return { props, site }
}

const fromSite = (site: unknown, data: unknown): void => {
  const event = new MessageEvent('message', { data, origin: LIVE_ORIGIN })
  Object.defineProperty(event, 'source', { value: site })
  window.dispatchEvent(event)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sentOf = (site: { postMessage: ReturnType<typeof vi.fn> }, kind: string): Array<Record<string, any>> =>
  site.postMessage.mock.calls.map(([message]) => message).filter(message => message.kind === kind)

describe('the resizable preview box', () => {
  it('DRF-2: dragging the edge sets a free width and the presets still apply', async () => {
    vi.spyOn(Element.prototype, 'setPointerCapture').mockImplementation(() => undefined)
    await show(SITE_URL)
    const box = frames()[0].parentElement as HTMLElement
    const handle = page.getByRole('separator', { name: 'Resize preview width' }).element()
    const pointer = (type: string, clientX: number): void => {
      handle.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, clientX }))
      flushSync()
    }

    await page.getByRole('button', { name: 'Mobile' }).click()
    pointer('pointerdown', 500)
    expect(frames()[0].classList.contains('pointer-events-none')).toBe(true)
    pointer('pointermove', 480)
    expect(box.style.width).toBe('335px')
    await expect.element(page.getByText('335px')).toBeVisible()
    pointer('pointermove', 0)
    expect(box.style.width).toBe('280px')
    pointer('pointerup', 0)
    expect(frames()[0].classList.contains('pointer-events-none')).toBe(false)
    pointer('pointermove', 600)
    expect(box.style.width).toBe('280px')

    for (const [name, width] of [['Desktop', '100%'], ['Tablet', '768px'], ['Mobile', '375px']]) {
      await page.getByRole('button', { name }).click()
      expect(box.style.width).toBe(width)
    }
  })
})

describe('the live delegated preview', () => {
  beforeEach(() => {
    for (const mock of [issuePreviewGrant, resolvePreviewComponentPin, resolvePreviewLinkURL, resolvePreviewStorageURL, goto]) mock.mockReset()
    issuePreviewGrant.mockResolvedValue(grantContext())
  })

  it('DRF-2, DRF-3: live typing posts debounced draft, presets resize, and select switches node', async () => {
    const { props, site } = await live()
    await pause()
    fromSite(site, { protocol: PROTOCOL, kind: 'ready', page: 'home' })
    await vi.waitFor(() => expect(sentOf(site, 'draft').length).toBeGreaterThan(0))
    expect(sentOf(site, 'draft').at(-1)).toMatchObject({ protocol: PROTOCOL, grant: grantContext().grant, draft: { type: 'genoacms.pageDraft.v1', payload: { name: 'home', root: { nodeUid: 'root' } } } })
    const before = sentOf(site, 'draft').length

    props.workingContents = workingWith('typed')
    props.workingContents = workingWith('typed more')
    flushSync()
    await new Promise(resolve => setTimeout(resolve, DEBOUNCE_MS * 3))

    const drafts = sentOf(site, 'draft')
    expect(drafts.length).toBe(before + 1)
    expect(drafts.at(-1)?.draft.payload.root.data.heading).toBe('typed more')
    expect(issuePreviewGrant).toHaveBeenCalledTimes(1)
    for (const lookup of [resolvePreviewComponentPin, resolvePreviewLinkURL, resolvePreviewStorageURL]) expect(lookup).not.toHaveBeenCalled()

    await page.getByRole('button', { name: 'Mobile' }).click()
    expect(getComputedStyle(frames()[0].parentElement as HTMLElement).width).toBe('375px')
    await page.getByRole('button', { name: 'Tablet' }).click()
    expect(getComputedStyle(frames()[0].parentElement as HTMLElement).width).toBe('768px')
    await page.getByRole('button', { name: 'Desktop' }).click()
    expect((frames()[0].parentElement as HTMLElement).style.width === '' || (frames()[0].parentElement as HTMLElement).style.width === '100%').toBe(true)

    fromSite(site, { protocol: PROTOCOL, kind: 'select', page: 'home', nodeUid: 'c1' })
    await vi.waitFor(() => expect(goto).toHaveBeenCalledWith('/components/pages/home/c1', expect.objectContaining({ shallow: true })))
    goto.mockClear()
    for (const nodeUid of ['constructor', '__proto__', 'ghost']) fromSite(site, { protocol: PROTOCOL, kind: 'select', page: 'home', nodeUid })
    fromSite(site, { protocol: PROTOCOL, kind: 'select', page: 'about', nodeUid: 'c1' })
    await pause()
    expect(goto).not.toHaveBeenCalled()

    props.activeNodeUid = 'c1'
    flushSync()
    await vi.waitFor(() => expect(sentOf(site, 'highlight').at(-1)).toEqual({ protocol: PROTOCOL, kind: 'highlight', page: 'home', nodeUid: 'c1' }))
  })

  it('DRF-3, DRF-4: clock-skew expiry on fresh grant halts refresh loop', async () => {
    const { site } = await live()
    await pause()
    fromSite(site, { protocol: PROTOCOL, kind: 'ready', page: 'home' })
    await vi.waitFor(() => expect(sentOf(site, 'draft').length).toBeGreaterThan(0))
    const id = sentOf(site, 'draft').at(-1)?.id

    fromSite(site, { protocol: PROTOCOL, kind: 'refused', id, reason: 'preview-grant-expired' })

    await expect.element(page.getByText('Preview unavailable: preview-grant-expired')).toBeVisible()
    const issued = issuePreviewGrant.mock.calls.length
    fromSite(site, { protocol: PROTOCOL, kind: 'ready', page: 'home' })
    await pause()
    expect(issuePreviewGrant).toHaveBeenCalledTimes(issued)
  })

  it('DRF-4: a failing grant request shows Preview unavailable and posts no draft', async () => {
    issuePreviewGrant.mockRejectedValue(new Error('pages/invalid-preview-key'))

    const { site } = await live()
    fromSite(site, { protocol: PROTOCOL, kind: 'ready', page: 'home' })

    await expect.element(page.getByText('Preview unavailable: pages/invalid-preview-key')).toBeVisible()
    expect(sentOf(site, 'draft')).toEqual([])
  })

  it('DRF-3, DRF-4: a slot below minItems reports Preview unavailable and posts no broken draft', async () => {
    const strict = header(section.uid, 'Section', [attribute.string('heading-uid', 'heading'), attribute.components('children-uid', 'children', undefined, { minItems: 2 })])
    const { props, site } = await live()
    fromSite(site, { protocol: PROTOCOL, kind: 'ready', page: 'home' })
    await vi.waitFor(() => expect(sentOf(site, 'draft').length).toBeGreaterThan(0))
    const before = sentOf(site, 'draft').length

    props.componentSchemas = { [section.uid]: strict }
    flushSync()

    await expect.element(page.getByText(/Preview unavailable: pages\/slot-under-minimum/)).toBeVisible()
    expect(sentOf(site, 'draft').length).toBe(before)
  })
})
