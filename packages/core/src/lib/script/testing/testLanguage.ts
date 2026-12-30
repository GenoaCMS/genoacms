import { stringify as stringifyFlatted } from 'flatted'
import { memory } from './memoryStorage'
import { definitionPath } from './componentStorage'
import type { Parsed } from './requests'

const TEST_LANGUAGE = 'test'
const PLATFORMS = ['first', 'second']

interface TestLanguage {
  adapter: Parsed
  calls: Array<[string, Parsed]>
  analysis: Record<string, Parsed[]>
  signatures: Record<string, string>
  whileCompiling?: () => void
}

const signatureText = (platform: string): string => `SIGNATURE for ${platform}`
const textBuild = (body: string): string => `built for first: ${body}`
const bytesBuild = (body: string): Uint8Array => new Uint8Array([0, 97, 255, ...new TextEncoder().encode(body)])

const buildFor = (platform: string, body: string): string | Uint8Array => platform === 'second' ? bytesBuild(body) : textBuild(body)

function compile (state: TestLanguage, request: Parsed): Parsed {
  state.calls.push(['compile', request])
  const interrupt = state.whileCompiling
  state.whileCompiling = undefined
  interrupt?.()
  return { executableCode: buildFor(request.platform, request.body), platformBound: request.platform !== 'second', diagnostics: [] }
}

/** A language adapter with the platforms `first`, whose build is text, and `second`, whose build is bytes and not platform-bound. */
function createTestLanguage (): TestLanguage {
  const state: TestLanguage = { adapter: undefined, calls: [], analysis: {}, signatures: {} }
  state.adapter = {
    language: TEST_LANGUAGE,
    analyze: (request: Parsed) => {
      state.calls.push(['analyze', request])
      return { diagnostics: state.analysis[request.platform] ?? [] }
    },
    emitSignature: (request: Parsed) => {
      state.calls.push(['emitSignature', request])
      return { text: state.signatures[request.platform] ?? signatureText(request.platform), diagnostics: [] }
    },
    compileBundle: (request: Parsed) => compile(state, request)
  }
  return state
}

const boundMember = (target: object, key: string | symbol): unknown => {
  const value = Reflect.get(target, key)
  return typeof value === 'function' ? value.bind(target) : value
}

/** `configured` with one more language, `test`, whose adapter is what `load` answers. */
function withTestLanguage<H extends object> (configured: H, load: () => unknown): H {
  const real = configured as Parsed
  const members: Record<string, () => unknown> = {
    languages: () => [...real.languages, TEST_LANGUAGE],
    language: () => async (name: string) => name === TEST_LANGUAGE ? load() : await real.language(name),
    platformsOf: () => (name: string) => name === TEST_LANGUAGE ? [...PLATFORMS] : real.platformsOf(name)
  }
  return new Proxy(configured, {
    get: (target, key) => Object.hasOwn(members, key) ? members[key as string]() : boundMember(target, key)
  })
}

const targetOf = (body: string, publishedBody = '', publishedSignature = '') => ({ body, publishedBody, publishedSignature })

function storeTargets (uid: string, targets: Record<string, ReturnType<typeof targetOf> | undefined>): void {
  memory.set(definitionPath(uid), stringifyFlatted({ uid, language: TEST_LANGUAGE, targets }))
}

export { TEST_LANGUAGE, PLATFORMS, createTestLanguage, withTestLanguage, signatureText, textBuild, bytesBuild, targetOf, storeTargets }
export type { TestLanguage }
