import type { FormStep, Option } from '@genoacms/contracts/authentication'

// CONTRACT.SIGNIN-15

/** `name` lists the entry, and `label` is the option's own, for the button of a form without fields (CONTRACT.SIGNIN-17). */
interface LoginEntry { provider: string, option: string, name: string, label: string, address: string, step: FormStep }

interface OfferedProvider { key: string, label: string, signIn: readonly Option<FormStep>[] }

const addressOf = (provider: string, option: string): string =>
  `/login?${new URLSearchParams({ provider, option }).toString()}`

function nameOf (provider: OfferedProvider, option: Option, configured: number): string {
  if (configured === 1) return option.label
  return provider.signIn.length === 1 ? provider.label : `${provider.label}: ${option.label}`
}

function entryOf (provider: OfferedProvider, option: Option<FormStep>, configured: number): LoginEntry {
  return {
    provider: provider.key,
    option: option.id,
    name: nameOf(provider, option, configured),
    label: option.label,
    address: addressOf(provider.key, option.id),
    step: option.step
  }
}

/** `configured` counts the providers of the config, also those left out (CONTRACT.SIGNIN-15). */
function entriesOf (offered: OfferedProvider[], configured: number): LoginEntry[] {
  return offered.flatMap(provider => provider.signIn.map(option => entryOf(provider, option, configured)))
}

/** The entry an address names, `option` being the provider's first when absent. */
function namedEntry (entries: LoginEntry[], provider: string | null, option: string | null): LoginEntry | undefined {
  return entries.find(entry => entry.provider === provider && (option === null || entry.option === option))
}

export { entriesOf, namedEntry }
export type { LoginEntry, OfferedProvider }
