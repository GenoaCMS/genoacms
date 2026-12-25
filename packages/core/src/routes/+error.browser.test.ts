import { describe, it, expect, vi, afterEach } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import ErrorPage from './+error.svelte'

interface ShownError { status: number, error: { message: string, errorId?: string } | null }

const page = vi.hoisted((): ShownError => ({ status: 500, error: null }))

vi.mock('$app/state', () => ({ page }))

let mounted: ReturnType<typeof mount> | undefined

afterEach(() => {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
})

function textShownFor (shown: ShownError): string {
  Object.assign(page, shown)
  mounted = mount(ErrorPage, { target: document.body })
  flushSync()
  return document.body.textContent ?? ''
}

describe('the root error page', () => {
  it('SHELL.PAGE-2: error page renders status, message, and correlation ID when present', () => {
    const errorId = '0b6f5a2e-1c3d-4e5f-8a9b-0c1d2e3f4a5b'

    const text = textShownFor({ status: 403, error: { message: 'The storage service refused access.', errorId } })

    expect(document.querySelector('h1')?.textContent).toBe('403')
    expect(text).toContain('The storage service refused access.')
    expect(text).toContain(`Reference: ${errorId}`)
  })

  it('SHELL.PAGE-2: error page shows no reference without a correlation ID', () => {
    const text = textShownFor({ status: 404, error: { message: 'Not Found' } })

    expect(document.querySelector('h1')?.textContent).toBe('404')
    expect(text).toContain('Not Found')
    expect(text).not.toContain('Reference:')
  })

  it('SHELL.PAGE-2: error page falls back to a generic message when error is null', () => {
    const text = textShownFor({ status: 500, error: null })

    expect(document.querySelector('h1')?.textContent).toBe('500')
    expect(text).toContain('An error occurred.')
    expect(text).not.toContain('Reference:')
  })
})
