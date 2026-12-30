import { createHost, type Host, type RuntimeLoader } from '@genoacms/config/host'
import type { Parsed } from './requests'

const OTHER_RUNTIME = 'other-language/runtime'

const languageRecord = (language: string, runtime: string): Parsed =>
  ({ kind: 'language', language, platforms: ['web-esmodule'], runtime, secretOptions: {}, developmentOnly: false, package: runtime, version: '1.0.0' })

const twoLanguages = (): Parsed => ({
  version: 1,
  mode: 'development',
  adapters: {
    'typescript-language': languageRecord('typescript', 'typescript-language/runtime'),
    'other-language': languageRecord('other', OTHER_RUNTIME)
  },
  config: {
    secrets: { providers: {} },
    languages: { providers: [{ adapter: 'typescript-language', options: {} }, { adapter: 'other-language', options: {} }] }
  }
})

const boundMember = (target: object, key: string | symbol): unknown => {
  const value = Reflect.get(target, key)
  return typeof value === 'function' ? value.bind(target) : value
}

/** A host that reads every member from whichever host `current` answers at that moment. */
function switchedHost (current: () => Host): Host {
  return new Proxy({} as Host, { get: (_, key) => boundMember(current(), key) })
}

/**
 * `configured` with a second language, `other`, after `typescript`. `typescript` stays `configured`'s own;
 * `load` answers the runtime of `other`, and `asked` collects every language an adapter was asked for.
 */
function withSecondLanguage (configured: Host, load: RuntimeLoader, asked: string[] = []): Host {
  const both = createHost({ manifest: twoLanguages(), load })
  const language: Host['language'] = async name => {
    asked.push(name)
    return await (name === 'typescript' ? configured : both).language(name)
  }
  return new Proxy(configured, {
    get: (target, key) => {
      if (key === 'language') return language
      return boundMember(key === 'languages' || key === 'platformsOf' ? both : target, key)
    }
  })
}

export { OTHER_RUNTIME, switchedHost, withSecondLanguage }
