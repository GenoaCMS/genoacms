import { describe, it, expect, vi } from 'vitest'
import { render } from 'svelte/server'
import type { Component } from 'svelte'
import { JSDOM } from 'jsdom'

vi.mock('$app/forms', () => ({
  applyAction: async () => {},
  deserialize: (text: string) => JSON.parse(text),
  enhance: () => ({ destroy: () => {} })
}))
vi.mock('$app/navigation', () => ({
  invalidateAll: async () => {},
  refreshAll: async () => {},
  invalidate: async () => {},
  afterNavigate: () => {},
  goto: async () => {}
}))
vi.mock('$app/state', () => ({
  page: { form: null, status: 200, url: new URL('http://localhost/passkey'), data: {} }
}))
vi.mock('#lib/script/alert.svelte.js', () => ({
  alertPending: () => ({ close: () => {}, cancel: () => {} }),
  toastSuccess: () => {},
  toastError: () => {},
  toastWarning: () => {}
}))

const routeModule: string = './+page.svelte'

async function renderedOnServer (): Promise<Document> {
  const { default: PasskeyRoute } = await import(/* @vite-ignore */ routeModule)
  const route = PasskeyRoute as unknown as Component<{ data: object, form: null }>
  const { body } = render(route, { props: { data: {}, form: null } })
  return new JSDOM(`<body>${body}</body>`).window.document
}

describe('the setup page without JavaScript', () => {
  it('PASSKEYS.KEY-8: without JavaScript the page does not say that it checks the link', async () => {
    const document = await renderedOnServer()

    expect(document.body.textContent).not.toContain('Checking the link…')
  })

  it('PASSKEYS.KEY-8: without JavaScript the page says that it needs it', async () => {
    const document = await renderedOnServer()

    const said = [...document.querySelectorAll('noscript')].map(element => element.textContent?.trim()).join(' ')
    expect(said).toContain('Setting up a passkey needs JavaScript')
  })
})
