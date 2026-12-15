import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { flushSync, mount, unmount, type Component } from 'svelte'
import { page } from 'vitest/browser'
import { reactive } from '#lib/script/testing/reactive.svelte.js'

interface PreviewFrameProps {
  page: string
  previewURL: string
  version: string
}

const { savedPageDraft } = vi.hoisted(() => ({ savedPageDraft: vi.fn() }))

vi.mock('./draft.remote', () => ({ savedPageDraft }))

const NOT_A_WEB_URL = 'The preview URL must be an http: or https: URL without credentials'
const SITE_URL = 'http://localhost:1/home'

const draft = {
  envelope: { type: 'genoacms.pageDraft.v1', payload: { draft: true, name: 'home', signedAt: 1 } },
  signedAt: 1,
  built: false
}

let mounted: ReturnType<typeof mount> | undefined
const scripted = window as unknown as { ran?: unknown }

beforeEach(() => {
  savedPageDraft.mockReset()
  savedPageDraft.mockResolvedValue({ ok: true, draft })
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

const show = async (previewURL: string, version = 'v1'): Promise<PreviewFrameProps> => {
  const props = reactive<PreviewFrameProps>({ page: 'home', previewURL, version })
  mounted = mount(await previewFrame(), { target: document.body, props })
  flushSync()
  return props
}

const pendingDraft = (): PromiseWithResolvers<unknown> => {
  const pending = Promise.withResolvers<unknown>()
  savedPageDraft.mockReturnValueOnce(pending.promise)
  return pending
}

const showVersion = async (props: PreviewFrameProps, version: string): Promise<void> => {
  props.version = version
  flushSync()
  await pause()
}

const frames = (): NodeListOf<HTMLIFrameElement> => document.querySelectorAll('iframe')
const pause = async (): Promise<void> => { await new Promise(resolve => setTimeout(resolve, 100)) }

describe('the preview frame', () => {
  it('DRF-2: an empty preview URL shows no frame', async () => {
    await show('')

    await expect.element(page.getByText('No preview URL set')).toBeVisible()
    expect(frames()).toHaveLength(0)
    expect(savedPageDraft).not.toHaveBeenCalled()
  })

  it('DRF-2, NF36: a javascript: preview URL is never framed', async () => {
    await show('javascript:parent.ran=1')
    await pause()

    await expect.element(page.getByText(NOT_A_WEB_URL)).toBeVisible()
    expect(frames()).toHaveLength(0)
    expect(scripted.ran).toBeUndefined()
    expect(savedPageDraft).not.toHaveBeenCalled()
  })

  it('DRF-2: an http URL is framed', async () => {
    await show(SITE_URL)

    await expect.element(page.getByTitle('Preview')).toBeInTheDocument()
    expect(document.querySelector('iframe[title="Preview"]')?.getAttribute('src')).toBe(SITE_URL)
  })

  it('DRF-3: opening obtains one draft, and only a new version another', async () => {
    const props = await show(SITE_URL)
    await pause()

    props.version = 'v1'
    flushSync()
    await pause()
    expect(savedPageDraft).toHaveBeenCalledTimes(1)

    props.version = 'v2'
    flushSync()
    await pause()
    expect(savedPageDraft.mock.calls).toEqual([['home'], ['home']])
  })

  it('DRF-4: a refused draft is shown as unavailable', async () => {
    savedPageDraft.mockResolvedValue({ ok: false, reason: 'No page named "home"' })

    await show(SITE_URL)

    await expect.element(page.getByText('Preview unavailable: No page named "home"')).toBeVisible()
  })

  it('DRF-4: a failed request shows its message', async () => {
    savedPageDraft.mockRejectedValue(new Error('Internal Error'))

    await show(SITE_URL)

    await expect.element(page.getByText('Preview unavailable: Internal Error')).toBeVisible()
  })

  it('DRF-3, DRF-4: a failure answered after a later request is ignored', async () => {
    const first = pendingDraft()
    const props = await show(SITE_URL)
    await showVersion(props, 'v2')
    expect(savedPageDraft).toHaveBeenCalledTimes(2)

    first.reject(new Error('Internal Error'))
    await pause()

    expect(document.body.textContent).not.toContain('Preview unavailable')
  })

  it('DRF-3, DRF-4: a draft answered after a later request failed is ignored', async () => {
    const first = pendingDraft()
    savedPageDraft.mockResolvedValueOnce({ ok: false, reason: 'slot' })
    const props = await show(SITE_URL)
    await showVersion(props, 'v2')
    await expect.element(page.getByText('Preview unavailable: slot')).toBeVisible()

    first.resolve({ ok: true, draft })
    await pause()

    await expect.element(page.getByText('Preview unavailable: slot')).toBeVisible()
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
