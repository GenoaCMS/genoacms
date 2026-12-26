import { languageNotConfigured } from '@genoacms/config/host'
import { ComponentCodeError } from './errors'

const refusalOfLanguage = (requested: string | undefined, configured: readonly string[]): ComponentCodeError => {
  const { code, message } = languageNotConfigured(requested, configured)
  return new ComponentCodeError(code, message)
}

function onlyLanguage (configured: readonly string[]): string {
  if (configured.length === 0) throw refusalOfLanguage(undefined, configured)
  if (configured.length > 1) {
    throw new ComponentCodeError('components/language-required',
      `components/language-required: choose one of ${configured.join(', ')}.`)
  }
  return configured[0]
}

function configuredLanguage (requested: string, configured: readonly string[]): string {
  if (!configured.includes(requested)) throw refusalOfLanguage(requested, configured)
  return requested
}

// COMPONENTS.CODE-6
export function chosenLanguage (requested: string | undefined, configured: readonly string[]): string {
  return requested === undefined ? onlyLanguage(configured) : configuredLanguage(requested, configured)
}
