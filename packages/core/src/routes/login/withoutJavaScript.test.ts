import { describe, it, expect, vi } from 'vitest'
import { render } from 'svelte/server'
import type { Component } from 'svelte'
import { JSDOM } from 'jsdom'
import LoginRoute from './+page.svelte'

vi.mock('$app/forms', () => ({
  applyAction: async () => {},
  deserialize: (text: string) => JSON.parse(text),
  enhance: () => ({ destroy: () => {} })
}))
vi.mock('$app/navigation', () => ({
  invalidateAll: async () => {},
  refreshAll: async () => {},
  invalidate: async () => {},
  goto: async () => {}
}))
vi.mock('#lib/script/alert.svelte.js', () => ({
  alertPending: () => ({ close: () => {}, cancel: () => {} }),
  toastSuccess: () => {},
  toastError: () => {},
  toastWarning: () => {}
}))

const PASSKEY_OPTION = { id: 'passkey', label: 'Use a passkey', step: { kind: 'webauthn', request: { challenge: 'Y2hhbGxlbmdl' } } }
const CODE_OPTION = { id: 'code', label: 'Code', step: { kind: 'form', fields: [{ name: 'code', label: 'Code from the app', type: 'code' }] } }

const PAGE = { kind: 'next-step', options: [PASSKEY_OPTION, CODE_OPTION], open: 'passkey', pending: 'a'.repeat(64) }

function renderedOnServer (): Document {
  const route = LoginRoute as unknown as Component<{ data: { page: typeof PAGE }, form: null }>
  const { body } = render(route, { props: { data: { page: PAGE }, form: null } })
  return new JSDOM(body).window.document
}

const textOf = (element: Element): string => element.textContent?.trim() ?? ''

const outsideNoScript = (element: Element): boolean => element.closest('noscript') === null

const all = <Kind extends Element>(document: Document, selector: string): Kind[] => [...document.querySelectorAll<Kind>(selector)]

describe('the passkey step without JavaScript', () => {
  it('CONTRACT.SIGNIN-18: without JavaScript the step says that it needs it, and the rest of the page works', () => {
    const document = renderedOnServer()

    expect(all(document, 'noscript').map(textOf).join(' ')).toContain('This step needs JavaScript')

    const link = all(document, 'a[href="/login?option=code"]')
    expect(link.map(textOf)).toEqual(['Code'])
    expect(link.every(outsideNoScript)).toBe(true)

    const restart = all(document, 'form[action="?/restart"]')
    expect(restart).toHaveLength(1)
    expect(restart[0].getAttribute('method')).toBe('post')
    expect(outsideNoScript(restart[0])).toBe(true)

    const buttons = all<HTMLButtonElement>(document, 'button')
    expect(buttons.filter(button => textOf(button) === 'Use a passkey').map(button => button.getAttribute('type'))).toEqual(['button'])
    expect(buttons.filter(button => button.type === 'submit').map(textOf)).toEqual(['Start again'])
  })
})
