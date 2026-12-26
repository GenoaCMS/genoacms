import { describe, it, expect } from 'vitest'
import { ComponentCodeError } from './errors'
import { importModule } from '#lib/script/testing/requests.js'

type Choose = (requested: string | undefined, configured: readonly string[]) => string

const BOTH = ['typescript', 'liquid']
const NONE_CONFIGURED = 'No language adapters are configured at all.'
const CONFIGURED_BOTH = 'Configured languages: typescript, liquid.'

const notConfigured = (message: string) => ({ code: 'language/not-configured', message: `language/not-configured: ${message}` })
const unknown = (name: string, rest: string) => notConfigured(`No language adapter is configured for '${name}'. ${rest}`)

async function chosenLanguage (): Promise<Choose> {
  return (await importModule<{ chosenLanguage: Choose }>('#lib/script/components/editor/languageChoice.js')).chosenLanguage
}

async function outcomeOf (requested: string | undefined, configured: readonly string[]): Promise<object> {
  const choose = await chosenLanguage()
  try {
    return { chosen: choose(requested, configured) }
  } catch (error) {
    if (!(error instanceof ComponentCodeError)) throw error
    return { code: error.code, message: error.message }
  }
}

describe('the language of a new component', () => {
  it.fails.each([
    { name: 'a configured one, of several', requested: 'liquid', configured: BOTH, outcome: { chosen: 'liquid' } },
    { name: 'the one configured', requested: 'typescript', configured: ['typescript'], outcome: { chosen: 'typescript' } },
    { name: 'absent, with one configured', requested: undefined, configured: ['liquid'], outcome: { chosen: 'liquid' } },
    { name: 'absent, with none configured', requested: undefined, configured: [], outcome: notConfigured(NONE_CONFIGURED) },
    {
      name: 'absent, with several configured',
      requested: undefined,
      configured: BOTH,
      outcome: { code: 'components/language-required', message: 'components/language-required: choose one of typescript, liquid.' }
    },
    { name: 'an unknown one, of several', requested: 'kotlin', configured: BOTH, outcome: unknown('kotlin', CONFIGURED_BOTH) },
    { name: 'an unknown one, with one configured', requested: 'kotlin', configured: ['typescript'], outcome: unknown('kotlin', 'Configured languages: typescript.') },
    { name: 'one asked for, with none configured', requested: 'kotlin', configured: [], outcome: unknown('kotlin', NONE_CONFIGURED) }
  ])('COMPONENTS.CODE-6: the language of a new component: $name', async ({ requested, configured, outcome }) => {
    expect(await outcomeOf(requested, configured)).toEqual(outcome)
  })

  it.fails.each([{ name: 'constructor' }, { name: '__proto__' }])('COMPONENTS.CODE-6: a name every object has is not a language: $name', async ({ name }) => {
    expect(await outcomeOf(name, BOTH)).toEqual(unknown(name, CONFIGURED_BOTH))
  })
})
