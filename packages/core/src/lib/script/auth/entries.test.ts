import { describe, it, expect } from 'vitest'
import fc from 'fast-check'

const modulePath = './entries'
const entriesModule = async () => await import(/* @vite-ignore */ modulePath)

interface Entry { provider: string, option: string, name: string, label: string, address: string }

const step = (name: string) => ({ kind: 'form', fields: [{ name, label: name, type: 'text' }] })
const option = (id: string, label: string) => ({ id, label, step: step(id) })
const provider = (key: string, label: string, ...signIn: Array<ReturnType<typeof option>>) => ({ key, label, signIn })

const PASSWORD = option('password', 'Password')
const CODE = option('code', 'Code')
const STAFF = provider('staff', 'Staff', PASSWORD)
const GUEST = provider('guest', 'Guest', PASSWORD, CODE)

const chosen = (entries: Entry[]) => entries.map(entry => [entry.provider, entry.option])
const names = (entries: Entry[]) => entries.map(entry => entry.name)

async function entriesOfProviders (providers: Array<ReturnType<typeof provider>>, configured = providers.length): Promise<Entry[]> {
  const { entriesOf } = await entriesModule()
  return entriesOf(providers, configured)
}

const anyText = fc.string({ unit: 'binary', minLength: 1, maxLength: 12 })
const anyProviders = fc.uniqueArray(
  fc.record({ key: anyText, ids: fc.uniqueArray(anyText, { minLength: 1, maxLength: 3 }) }),
  { selector: ({ key }) => key, minLength: 1, maxLength: 3 }
)

describe('the login page\'s entries', () => {
  it('CONTRACT.SIGNIN-15: entries follow the providers\' order, then each one\'s options', async () => {
    const entries = await entriesOfProviders([
      provider('second', 'Second', CODE, PASSWORD),
      provider('first', 'First', PASSWORD, CODE)
    ])

    expect(chosen(entries)).toEqual([['second', 'code'], ['second', 'password'], ['first', 'password'], ['first', 'code']])
    expect(entries).toMatchObject([{ step: CODE.step }, { step: PASSWORD.step }, { step: PASSWORD.step }, { step: CODE.step }])
  })

  it('CONTRACT.SIGNIN-15: one configured provider names its entries by option', async () => {
    expect(names(await entriesOfProviders([GUEST]))).toEqual(['Password', 'Code'])
  })

  it('CONTRACT.SIGNIN-15: several name them by provider, and by both where it has several options', async () => {
    const entries = await entriesOfProviders([STAFF, GUEST])

    expect(names(entries)).toEqual(['Staff', 'Guest: Password', 'Guest: Code'])
    expect(entries.map(entry => entry.label)).toEqual(['Password', 'Password', 'Code'])
  })

  it('CONTRACT.SIGNIN-15: a provider left out still counts as configured', async () => {
    expect(names(await entriesOfProviders([STAFF], 2))).toEqual(['Staff'])
  })

  it('CONTRACT.SIGNIN-15: an entry\'s address is encoded and names it back', async () => {
    const { entriesOf, namedEntry } = await entriesModule()

    fc.assert(fc.property(anyProviders, providers => {
      const entries: Entry[] = entriesOf(providers.map(({ key, ids }) => provider(key, key, ...ids.map(id => option(id, id)))), providers.length)
      for (const entry of entries) {
        const address = new URL(entry.address, 'http://localhost')

        expect(address.pathname).toBe('/login')
        expect([...address.searchParams]).toEqual([['provider', entry.provider], ['option', entry.option]])
        expect(entry.address).toMatch(/^[!-~]*$/)
        expect(namedEntry(entries, address.searchParams.get('provider'), address.searchParams.get('option'))).toEqual(entry)
      }
    }))
  })

  it('CONTRACT.SIGNIN-15: an address without an option names the provider\'s first', async () => {
    const { namedEntry } = await entriesModule()
    const entries = await entriesOfProviders([STAFF, GUEST])

    expect(namedEntry(entries, 'guest', null)).toEqual(entries[1])
  })

  it('CONTRACT.SIGNIN-15: an address that names nothing offered names no entry', async () => {
    const { namedEntry } = await entriesModule()
    const entries = await entriesOfProviders([STAFF, GUEST])

    expect(namedEntry(entries, 'partners', 'password'), 'an unknown provider').toBeUndefined()
    expect(namedEntry(entries, 'guest', 'passkey'), 'an unknown option').toBeUndefined()
    expect(namedEntry(entries, 'staff', 'code'), 'another provider\'s option').toBeUndefined()
    expect(namedEntry(entries, null, 'code'), 'an option without a provider').toBeUndefined()
  })
})
