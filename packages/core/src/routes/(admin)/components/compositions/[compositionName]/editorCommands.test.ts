import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Parsed } from '#lib/script/testing/requests.js'

const { setPreviewURL, setWebhookURLs, toastError, close } = vi.hoisted(() => ({
  setPreviewURL: vi.fn(),
  setWebhookURLs: vi.fn(),
  toastError: vi.fn(),
  close: vi.fn()
}))

vi.mock('./composition.remote.js', () => ({ setPreviewURL, setWebhookURLs, saveComposition: vi.fn(), buildComposition: vi.fn(), undoComposition: vi.fn(), redoComposition: vi.fn() }))
vi.mock('#lib/script/alert.svelte.js', () => ({ alertPending: () => ({ close }), toastError, toastSuccess: vi.fn(), toastWarning: vi.fn() }))

const editor = (): Parsed => ({ version: 'v1', isBusy: false, applyPreviewURL: vi.fn(), applyWebhookURLs: vi.fn(), applySnapshot: vi.fn() })

beforeEach(() => { for (const mock of [setPreviewURL, setWebhookURLs, toastError, close]) mock.mockReset() })

describe('the commands of the composition dialogs', () => {
  it('COMPONENTS.COMPOSITION-6, COMPONENTS.COMPOSITION-18, COMPONENTS.COMPOSITION-19: a command that throws is shown, and the unsaved edits stay', async () => {
    const { savePreviewURL, saveWebhookURLs } = await import('./editorCommands.js')
    const shown = editor()
    for (const command of [setPreviewURL, setWebhookURLs]) command.mockRejectedValue(new Error('the server is gone'))

    expect(await savePreviewURL(shown as never, 'home', '')).toBe(false)
    expect(await saveWebhookURLs(shown as never, 'home', [])).toBe(false)

    expect(toastError.mock.calls).toEqual([['Edit failed: the server is gone'], ['Webhook URLs not saved: the server is gone']])
    expect(close).toHaveBeenCalledTimes(2)
    expect(shown.isBusy).toBe(false)
    for (const apply of [shown.applyPreviewURL, shown.applyWebhookURLs, shown.applySnapshot]) expect(apply).not.toHaveBeenCalled()
  })
})
