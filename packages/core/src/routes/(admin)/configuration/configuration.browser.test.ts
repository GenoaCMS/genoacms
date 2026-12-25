import { describe, it, expect, vi, afterEach } from 'vitest'
import { flushSync, mount, unmount, type Component } from 'svelte'
import { permissions } from '#lib/script/authorization/permissions.js'
import type { Grant } from '#lib/script/authorization/grants.js'

const app = vi.hoisted(() => ({ data: {} as Record<string, unknown> }))

vi.mock('$app/state', () => ({ page: { get data () { return app.data }, url: new URL('http://localhost/configuration') } }))

const OWN = '/configuration/passkeys'

const routeModule: string = './+page.svelte'

let mounted: ReturnType<typeof mount> | undefined

function close (): void {
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
}

async function show (provider: string, grants: Grant[]): Promise<void> {
  close()
  app.data = { grants, user: { sub: 'ada', email: 'ada@example.com', provider } }
  const { default: ConfigurationRoute } = await import(/* @vite-ignore */ routeModule)
  mounted = mount(ConfigurationRoute as Component<{ data: unknown }>, { target: document.body, props: { data: app.data } })
  flushSync()
}

const cardAddresses = (): string[] => [...document.querySelectorAll('a:has(.card)')].map(card => card.getAttribute('href') ?? '')

afterEach(close)

describe('the configuration index', () => {
  it('PASSKEYS.KEY-12: only a passkey session is offered My passkeys', async () => {
    const every = permissions.map(permission => ({ permission, resource: '*' }) as Grant)

    await show('primary', every)

    expect(cardAddresses()).toContain('/configuration/iam')
    expect(cardAddresses()).not.toContain(OWN)
    expect(document.body.textContent).not.toContain('My passkeys')

    await show('passkey', [])

    expect(cardAddresses()).toEqual([OWN])
    expect(document.body.textContent).toContain('My passkeys')
  })
})
