import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { flushSync, mount, unmount, type Component } from 'svelte'
import { page } from 'vitest/browser'
import { reactive } from '#lib/script/testing/reactive.svelte.js'
import { attribute, header, node } from '#lib/script/testing/components.js'

interface PreviewFrameProps {
  composition: string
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
  issuePreviewGrant.mockResolvedValue({ grant: { alg: 'ML-DSA-65', keyId: 'issuer', type: 'genoacms.previewGrant.v1', payload: { composition: 'home' }, signature: 'Z3JhbnQ=' }, issuedAt: Date.now(), expiresAt: Date.now() + 600_000, publications: {}, compositionURLs: {}, storageURLs: {} })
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
    composition: 'home',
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
  it('COMPONENTS.PREVIEW-2: an empty preview URL shows no frame', async () => {
    await show('')

    await expect.element(page.getByText('No preview URL set')).toBeVisible()
    expect(frames()).toHaveLength(0)
    expect(issuePreviewGrant).not.toHaveBeenCalled()
  })

  it('COMPONENTS.PREVIEW-2, COMPONENTS.F-36: a javascript: preview URL is never framed', async () => {
    await show('javascript:parent.ran=1')
    await pause()

    await expect.element(page.getByText(NOT_A_WEB_URL)).toBeVisible()
    expect(frames()).toHaveLength(0)
    expect(scripted.ran).toBeUndefined()
    expect(issuePreviewGrant).not.toHaveBeenCalled()
  })

  it('COMPONENTS.PREVIEW-2: an http URL is framed', async () => {
    await show(SITE_URL)

    await expect.element(page.getByTitle('Preview')).toBeInTheDocument()
    expect(document.querySelector('iframe[title="Preview"]')?.getAttribute('src')).toBe(SITE_URL)
  })

  it('COMPONENTS.PREVIEW-4: a new origin starts with nothing shown', async () => {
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
  composition: string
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
  grant: { alg: 'ML-DSA-65', keyId: 'issuer', type: 'genoacms.previewGrant.v1', payload: { composition: 'home' }, signature: 'Z3JhbnQ=' },
  issuedAt: Date.now(),
  expiresAt: Date.now() + 600_000,
  publications: { [section.uid]: { type: 'prebuilt', uid: section.uid, publicationId: 'pub-1' } },
  compositionURLs: {},
  storageURLs: {},
  ...over
})

const live = async (): Promise<{ props: LiveProps, site: { postMessage: ReturnType<typeof vi.fn> } }> => {
  const props = reactive<LiveProps>({
    composition: 'home',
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
  it('COMPONENTS.PREVIEW-2: dragging the edge sets a free width and the presets still apply', async () => {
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

  it('COMPONENTS.PREVIEW-2: the edge can be dragged to 16 px less than the area below the toolbar, and no further', async () => {
    vi.spyOn(Element.prototype, 'setPointerCapture').mockImplementation(() => undefined)
    await show(SITE_URL)
    const box = frames()[0].parentElement as HTMLElement
    const area = box.parentElement as HTMLElement
    const handle = page.getByRole('separator', { name: 'Resize preview width' }).element()
    const pointer = (type: string, clientX: number): void => {
      handle.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, clientX }))
      flushSync()
    }
    area.style.width = '600px'
    await vi.waitFor(() => expect(area.clientWidth).toBe(600))
    await pause()

    await page.getByRole('button', { name: 'Mobile' }).click()
    pointer('pointerdown', 500)
    pointer('pointermove', 5_000)

    expect(box.style.width).toBe('584px')
  })
})

describe('the live delegated preview', () => {
  beforeEach(() => {
    for (const mock of [issuePreviewGrant, resolvePreviewComponentPin, resolvePreviewLinkURL, resolvePreviewStorageURL, goto]) mock.mockReset()
    issuePreviewGrant.mockResolvedValue(grantContext())
  })

  it('COMPONENTS.PREVIEW-2, COMPONENTS.PREVIEW-3: live typing posts debounced draft, presets resize, and select switches node', async () => {
    const { props, site } = await live()
    await pause()
    fromSite(site, { protocol: PROTOCOL, kind: 'ready', composition: 'home' })
    await vi.waitFor(() => expect(sentOf(site, 'draft').length).toBeGreaterThan(0))
    expect(sentOf(site, 'draft').at(-1)).toMatchObject({ protocol: PROTOCOL, grant: grantContext().grant, draft: { type: 'genoacms.compositionDraft.v1', payload: { name: 'home', root: { nodeUid: 'root' } } } })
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

    fromSite(site, { protocol: PROTOCOL, kind: 'select', composition: 'home', nodeUid: 'c1' })
    await vi.waitFor(() => expect(goto).toHaveBeenCalledWith('/components/compositions/home/c1', expect.objectContaining({ shallow: true })))
    goto.mockClear()
    for (const nodeUid of ['constructor', '__proto__', 'ghost']) fromSite(site, { protocol: PROTOCOL, kind: 'select', composition: 'home', nodeUid })
    fromSite(site, { protocol: PROTOCOL, kind: 'select', composition: 'about', nodeUid: 'c1' })
    await pause()
    expect(goto).not.toHaveBeenCalled()

    props.activeNodeUid = 'c1'
    flushSync()
    await vi.waitFor(() => expect(sentOf(site, 'highlight').at(-1)).toEqual({ protocol: PROTOCOL, kind: 'highlight', composition: 'home', nodeUid: 'c1' }))
  })

  it('COMPONENTS.PREVIEW-3, COMPONENTS.PREVIEW-4: clock-skew expiry on fresh grant halts refresh loop', async () => {
    const { site } = await live()
    await pause()
    fromSite(site, { protocol: PROTOCOL, kind: 'ready', composition: 'home' })
    await vi.waitFor(() => expect(sentOf(site, 'draft').length).toBeGreaterThan(0))
    const id = sentOf(site, 'draft').at(-1)?.id

    fromSite(site, { protocol: PROTOCOL, kind: 'refused', id, reason: 'preview-grant-expired' })

    await expect.element(page.getByText('Preview unavailable: preview-grant-expired')).toBeVisible()
    const issued = issuePreviewGrant.mock.calls.length
    fromSite(site, { protocol: PROTOCOL, kind: 'ready', composition: 'home' })
    await pause()
    expect(issuePreviewGrant).toHaveBeenCalledTimes(issued)
  })

  it('COMPONENTS.PREVIEW-3, COMPONENTS.PREVIEW-4: a browser clock ahead of the server does not loop over fresh grants', async () => {
    const issuedAt = Date.now() - 11 * 60_000
    issuePreviewGrant.mockImplementation(async () => grantContext({ issuedAt, expiresAt: issuedAt + 600_000 }))
    const { site } = await live()
    site.postMessage.mockImplementation(({ kind, id }: { kind: string, id: string }) => {
      if (kind === 'draft') setTimeout(() => { fromSite(site, { protocol: PROTOCOL, kind: 'refused', id, reason: 'preview-grant-expired' }) }, 0)
    })
    fromSite(site, { protocol: PROTOCOL, kind: 'ready', composition: 'home' })

    await expect.element(page.getByText('Preview unavailable: preview-grant-expired')).toBeVisible()
    await pause()
    expect(issuePreviewGrant).toHaveBeenCalledTimes(1)
  })

  it('COMPONENTS.PREVIEW-3: a grant is refreshed by the time since it was received', async () => {
    const issuedAt = Date.now() - 3_600_000
    let receive = (_context: unknown): void => undefined
    issuePreviewGrant.mockImplementation(async () => await new Promise(resolve => { receive = resolve }))
    await live()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      receive(grantContext({ issuedAt, expiresAt: issuedAt + 600_000 }))
      await vi.advanceTimersByTimeAsync(539_000)
      expect(issuePreviewGrant).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(2_000)
      expect(issuePreviewGrant).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('COMPONENTS.PREVIEW-3, COMPONENTS.PREVIEW-4: a stored link to a composition that does not exist reports Preview unavailable', async () => {
    const linking = header(section.uid, 'Section', [attribute.link('links-uid', 'links')])
    resolvePreviewLinkURL.mockRejectedValue({ status: 404, body: { message: 'No composition named "ghost"' } })
    const { props, site } = await live()
    await pause()
    site.postMessage.mockClear()

    props.componentSchemas = { [section.uid]: linking }
    props.workingContents = { rootNodeUid: 'root', nodes: { root: node('root', linking, { 'links-uid': [{ isExternal: false, compositionName: 'ghost' }] }) } }
    flushSync()

    await expect.element(page.getByText('Preview unavailable: No composition named "ghost"')).toBeVisible()
    expect(sentOf(site, 'draft')).toEqual([])
  })

  it('COMPONENTS.PREVIEW-4: a failing grant request shows Preview unavailable and posts no draft', async () => {
    issuePreviewGrant.mockRejectedValue(new Error('compositions/invalid-preview-key'))

    const { site } = await live()
    fromSite(site, { protocol: PROTOCOL, kind: 'ready', composition: 'home' })

    await expect.element(page.getByText('Preview unavailable: compositions/invalid-preview-key')).toBeVisible()
    expect(sentOf(site, 'draft')).toEqual([])
  })

  it('COMPONENTS.PREVIEW-3, COMPONENTS.PREVIEW-4: a slot below minItems reports Preview unavailable and posts no broken draft', async () => {
    const strict = header(section.uid, 'Section', [attribute.string('heading-uid', 'heading'), attribute.components('children-uid', 'children', undefined, { minItems: 2 })])
    const { props, site } = await live()
    fromSite(site, { protocol: PROTOCOL, kind: 'ready', composition: 'home' })
    await vi.waitFor(() => expect(sentOf(site, 'draft').length).toBeGreaterThan(0))
    const before = sentOf(site, 'draft').length

    props.componentSchemas = { [section.uid]: strict }
    flushSync()

    await expect.element(page.getByText(/Preview unavailable: compositions\/slot-under-minimum/)).toBeVisible()
    expect(sentOf(site, 'draft').length).toBe(before)
  })
})

const GRANT_LIFETIME_MS = 600_000
const EXPIRED = 'preview-grant-expired'

const drafts = (site: { postMessage: ReturnType<typeof vi.fn> }) => sentOf(site, 'draft')
const ready = (site: unknown): void => { fromSite(site, { protocol: PROTOCOL, kind: 'ready', composition: 'home' }) }
const refuseLatest = (site: { postMessage: ReturnType<typeof vi.fn> }, reason = EXPIRED): void => {
  fromSite(site, { protocol: PROTOCOL, kind: 'refused', id: drafts(site).at(-1)?.id, reason })
}

const opened = async () => {
  const shown = await live()
  await pause()
  ready(shown.site)
  await vi.waitFor(() => expect(drafts(shown.site).length).toBeGreaterThan(0))
  return shown
}

const reload = (): { postMessage: ReturnType<typeof vi.fn> } => {
  document.querySelector<HTMLButtonElement>('button[aria-label="Reload"]')?.click()
  flushSync()
  const site = { postMessage: vi.fn() }
  Object.defineProperty(frames()[0], 'contentWindow', { configurable: true, get: () => site })
  return site
}

const movableClocks = (): { running: number, wall: number } => {
  const moved = { running: 0, wall: 0 }
  const running = performance.now.bind(performance)
  const wall = Date.now.bind(Date)
  vi.spyOn(performance, 'now').mockImplementation(() => running() + moved.running)
  vi.spyOn(Date, 'now').mockImplementation(() => wall() + moved.wall)
  return moved
}

const grantNumbered = (count: number) => ({ ...grantContext().grant, signature: `grant-${count}` })

const withFakeTimers = async (run: () => Promise<void>): Promise<void> => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    await run()
  } finally {
    vi.useRealTimers()
  }
}

describe('the lifetime of a preview grant', () => {
  beforeEach(() => {
    for (const mock of [issuePreviewGrant, resolvePreviewComponentPin, resolvePreviewLinkURL, resolvePreviewStorageURL, goto]) mock.mockReset()
    let issued = 0
    issuePreviewGrant.mockImplementation(async () => grantContext({ grant: grantNumbered(++issued) }))
  })

  it('COMPONENTS.PREVIEW-3: a grant that ran out while the computer slept is renewed', async () => {
    const clocks = movableClocks()
    const { site } = await opened()

    clocks.wall += 11 * 60_000
    refuseLatest(site)

    await vi.waitFor(() => expect(drafts(site).at(-1)?.grant).toEqual(grantNumbered(2)))
    expect(document.body.textContent).not.toContain('Preview unavailable')
  })

  it('COMPONENTS.PREVIEW-3: an old grant is renewed also when the wall clock was set back', async () => {
    const clocks = movableClocks()
    const { site } = await opened()

    clocks.running += 11 * 60_000
    clocks.wall -= 3_600_000
    refuseLatest(site)

    await vi.waitFor(() => expect(drafts(site).at(-1)?.grant).toEqual(grantNumbered(2)))
  })

  it('COMPONENTS.PREVIEW-3: a grant is renewed a minute before its own end, and a draft posted with the new one', async () => {
    issuePreviewGrant.mockImplementationOnce(async () => grantContext({ grant: grantNumbered(1), expiresAt: Date.now() + 300_000 }))
    issuePreviewGrant.mockImplementation(async () => grantContext({ grant: grantNumbered(2) }))
    await withFakeTimers(async () => {
      const { site } = await live()
      await vi.advanceTimersByTimeAsync(239_000)
      expect(issuePreviewGrant).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(2_000)
      expect(issuePreviewGrant).toHaveBeenCalledTimes(2)
      expect(drafts(site).at(-1)?.grant).toEqual(grantNumbered(2))
    })
  })

  it('COMPONENTS.PREVIEW-3, COMPONENTS.PREVIEW-4: after a renewal that failed, no grant is asked for until Reload', async () => {
    await withFakeTimers(async () => {
      await live()
      await vi.advanceTimersByTimeAsync(1_000)
      issuePreviewGrant.mockImplementationOnce(async () => { throw new Error('storage is down') })
      await vi.advanceTimersByTimeAsync(GRANT_LIFETIME_MS)
      expect(document.body.textContent).toContain('Preview unavailable: storage is down')
      await vi.advanceTimersByTimeAsync(2 * GRANT_LIFETIME_MS)
      expect(issuePreviewGrant).toHaveBeenCalledTimes(2)

      const site = reload()
      await vi.advanceTimersByTimeAsync(1_000)

      expect(issuePreviewGrant).toHaveBeenCalledTimes(3)
      expect(drafts(site)).toHaveLength(1)
      expect(document.body.textContent).not.toContain('Preview unavailable')
    })
  })

  it('COMPONENTS.PREVIEW-2, COMPONENTS.PREVIEW-3: a reloaded frame keeps the grant, and its renewal', async () => {
    await withFakeTimers(async () => {
      await live()
      await vi.advanceTimersByTimeAsync(1_000)
      const site = reload()
      await vi.advanceTimersByTimeAsync(1_000)
      ready(site)
      expect(drafts(site).at(-1)?.grant).toEqual(grantNumbered(1))
      expect(issuePreviewGrant).toHaveBeenCalledTimes(1)

      await vi.advanceTimersByTimeAsync(GRANT_LIFETIME_MS - 60_000)

      expect(issuePreviewGrant).toHaveBeenCalledTimes(2)
      expect(drafts(site).at(-1)?.grant).toEqual(grantNumbered(2))
    })
  })

  it('COMPONENTS.PREVIEW-3: a draft refused while a new grant is on its way does not stop the preview', async () => {
    const clocks = movableClocks()
    let receive = (_context: unknown): void => undefined
    await withFakeTimers(async () => {
      const { site } = await live()
      ready(site)
      await vi.advanceTimersByTimeAsync(100)
      ready(site)
      issuePreviewGrant.mockImplementation(async () => await new Promise(resolve => { receive = resolve }))
      clocks.running += 541_000
      clocks.wall += 541_000
      await vi.advanceTimersByTimeAsync(541_000)
      expect(issuePreviewGrant).toHaveBeenCalledTimes(2)

      refuseLatest(site)
      await vi.advanceTimersByTimeAsync(0)
      receive(grantContext({ grant: grantNumbered(2) }))
      await vi.advanceTimersByTimeAsync(0)

      expect(issuePreviewGrant).toHaveBeenCalledTimes(2)
      expect(drafts(site).at(-1)?.grant).toEqual(grantNumbered(2))
      expect(document.body.textContent).not.toContain('Preview unavailable')
    })
  })

  it('COMPONENTS.PREVIEW-3, COMPONENTS.PREVIEW-4: a stopped preview posts nothing more, until Reload starts it with a new grant', async () => {
    const { props, site } = await opened()
    refuseLatest(site)
    await expect.element(page.getByText(`Preview unavailable: ${EXPIRED}`)).toBeVisible()
    const posted = drafts(site).length

    ready(site)
    props.workingContents = workingWith('typed after the stop')
    flushSync()
    await new Promise(resolve => setTimeout(resolve, DEBOUNCE_MS * 3))
    expect(drafts(site)).toHaveLength(posted)
    expect(issuePreviewGrant).toHaveBeenCalledTimes(1)

    const reloaded = reload()
    await pause()
    ready(reloaded)

    expect(drafts(reloaded).at(-1)?.grant).toEqual(grantNumbered(2))
    expect(document.body.textContent).not.toContain('Preview unavailable')
  })

  it('COMPONENTS.PREVIEW-3: an editor closed while its grant is on the way asks for no other', async () => {
    let receive = (_context: unknown): void => undefined
    issuePreviewGrant.mockImplementation(async () => await new Promise(resolve => { receive = resolve }))
    await withFakeTimers(async () => {
      await live()
      if (mounted !== undefined) unmount(mounted)
      mounted = undefined
      await vi.advanceTimersByTimeAsync(1_000)

      receive(grantContext())
      await vi.advanceTimersByTimeAsync(0)

      expect(vi.getTimerCount()).toBe(0)
    })
  })
})

describe('the drafts of the live preview', () => {
  const linking = header(section.uid, 'Section', [attribute.link('links-uid', 'links')])
  const linkingTo = (compositionName: string): Record<string, unknown> => ({ rootNodeUid: 'root', nodes: { root: node('root', linking, { 'links-uid': [{ isExternal: false, compositionName }] }) } })
  const type = (props: LiveProps, workingContents: Record<string, unknown>): void => {
    props.workingContents = workingContents
    flushSync()
  }

  beforeEach(() => {
    for (const mock of [issuePreviewGrant, resolvePreviewComponentPin, resolvePreviewLinkURL, resolvePreviewStorageURL, goto]) mock.mockReset()
    issuePreviewGrant.mockResolvedValue(grantContext())
  })

  it('COMPONENTS.PREVIEW-3: a change is posted 80 ms after the last one', async () => {
    await withFakeTimers(async () => {
      const { props, site } = await live()
      await vi.advanceTimersByTimeAsync(1_000)
      const before = drafts(site).length

      type(props, workingWith('t'))
      await vi.advanceTimersByTimeAsync(79)
      type(props, workingWith('ty'))
      await vi.advanceTimersByTimeAsync(79)
      expect(drafts(site)).toHaveLength(before)
      await vi.advanceTimersByTimeAsync(1)

      expect(drafts(site).slice(before).map(message => message.draft.payload.root.data.heading)).toEqual(['ty'])
    })
  })

  it('COMPONENTS.PREVIEW-3: each draft is signed later than the one before it, also when the clock stands still', async () => {
    const { props, site } = await opened()
    vi.spyOn(Date, 'now').mockReturnValue(drafts(site)[0].draft.payload.signedAt)
    for (const heading of ['one', 'two']) {
      type(props, workingWith(heading))
      await new Promise(resolve => setTimeout(resolve, DEBOUNCE_MS * 2))
    }

    const [first, second] = drafts(site).slice(-2).map(message => message.draft.payload)
    expect([first.root.data.heading, second.root.data.heading]).toEqual(['one', 'two'])
    expect(second.signedAt).toBeGreaterThan(first.signedAt)
  })

  it('COMPONENTS.PREVIEW-3: an older draft that becomes ready or fails after a newer one is dropped', async () => {
    const waiting: Record<string, { resolve: (url: string) => void, reject: (cause: Error) => void }> = {}
    resolvePreviewLinkURL.mockImplementation(async (name: string) => await new Promise((resolve, reject) => { waiting[name] = { resolve, reject } }))
    const { props, site } = await opened()
    props.componentSchemas = { [section.uid]: linking }
    for (const name of ['slow', 'failing', 'newest']) {
      type(props, linkingTo(name))
      await new Promise(resolve => setTimeout(resolve, DEBOUNCE_MS * 2))
    }
    site.postMessage.mockClear()

    waiting.newest.resolve('https://site.example/newest')
    await pause()
    waiting.slow.resolve('https://site.example/slow')
    waiting.failing.reject(new Error('dropped'))
    await pause()

    expect(drafts(site).map(message => message.draft.payload.root.data.links)).toEqual([['https://site.example/newest']])
    expect(document.body.textContent).not.toContain('Preview unavailable')
  })

  it('COMPONENTS.PREVIEW-1, COMPONENTS.PREVIEW-3: a link typed while an older draft waits is never posted without its URL', async () => {
    let resolveSlow = (_url: string): void => undefined
    resolvePreviewLinkURL.mockImplementationOnce(async () => await new Promise(resolve => { resolveSlow = resolve }))
    resolvePreviewLinkURL.mockRejectedValue(new Error('No composition named "ghost"'))
    const { props, site } = await opened()
    props.componentSchemas = { [section.uid]: linking }
    type(props, linkingTo('slow'))
    await new Promise(resolve => setTimeout(resolve, DEBOUNCE_MS * 2))

    type(props, linkingTo('ghost'))
    resolveSlow('https://site.example/slow')
    await expect.element(page.getByText('Preview unavailable: No composition named "ghost"')).toBeVisible()

    expect(drafts(site).map(message => message.draft.payload.root.data.links)).not.toContainEqual([''])
  })

  it('COMPONENTS.PREVIEW-3: an editor opened without a preview URL highlights the shown node once it has one', async () => {
    const props = await show('')
    props.previewURL = SITE_URL
    flushSync()
    const site = { postMessage: vi.fn() }
    Object.defineProperty(frames()[0], 'contentWindow', { configurable: true, get: () => site })

    props.activeNodeUid = 'c1'
    flushSync()

    expect(sentOf(site, 'highlight').at(-1)).toMatchObject({ nodeUid: 'c1' })
  })
})
