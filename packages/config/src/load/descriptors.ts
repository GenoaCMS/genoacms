import type { SecretEncoding } from '@genoacms/contracts'
import type { ConfigIssue } from '../errors.js'
import type { AdapterKind } from '../manifest.js'
import { isPlainObject } from '../references.js'
import { resolveFromProject, importFromProject, packageNameOf, findPackageJson } from './project.js'

interface Service { readonly stanza: string, readonly collection: string, readonly kind: AdapterKind }

/** Where provider entries live, and the descriptor kind each place requires. */
const SERVICES: readonly Service[] = [
  { stanza: 'authentication', collection: 'providers', kind: 'authentication' },
  { stanza: 'database', collection: 'providers', kind: 'database' },
  { stanza: 'storage', collection: 'providers', kind: 'storage' },
  { stanza: 'secrets', collection: 'providers', kind: 'secrets' },
  { stanza: 'logging', collection: 'providers', kind: 'logging' },
  { stanza: 'languages', collection: 'providers', kind: 'language' },
  { stanza: 'deployment', collection: 'targets', kind: 'deployment' }
]

const KINDS: ReadonlySet<string> = new Set(SERVICES.map(service => service.kind))

/** One entry under a providers or targets record, or in the list of languages, well-formed or not. */
interface ProviderSlot {
  readonly stanza: string
  readonly kind: AdapterKind
  /** Absent for a language: it has a place in a list, and no name. */
  readonly key?: string
  /** e.g. 'storage.providers.gcs' or 'languages.providers[0]' */
  readonly path: string
  readonly value: unknown
}

interface WellFormedEntry { adapter: string, options: Record<string, unknown> }

/** A descriptor as loaded, before its shape is trusted. */
interface Descriptor {
  readonly kind: AdapterKind
  readonly runtime?: string
  readonly language?: string
  readonly platforms?: readonly string[]
  readonly secretOptions?: Readonly<Record<string, SecretEncoding>>
  readonly developmentOnly?: boolean
  readonly validate?: (options: unknown) => string[]
  readonly svelteKitAdapter?: () => Promise<{ default: (options?: Record<string, unknown>) => unknown }>
  readonly svelteKitOptions?: (options: unknown, ctx: { outDir: string }) => Record<string, unknown>
  readonly origin?: (options: unknown) => string | undefined
  readonly procedure?: () => Promise<{ default: (options: unknown, ctx: unknown) => Promise<void> }>
}

interface LoadedDescriptor {
  readonly specifier: string
  readonly descriptor: Descriptor
  readonly packageName: string
  readonly version: string
}

type DescriptorResult = { ok: true, value: LoadedDescriptor } | { ok: false, issue: ConfigIssue }

function namedSlots (entries: unknown, { stanza, collection, kind }: Service): ProviderSlot[] {
  if (!isPlainObject(entries)) return []
  return Object.entries(entries).map(([key, value]) => ({ stanza, kind, key, path: `${stanza}.${collection}.${key}`, value }))
}

// CONFIG.LOADER-1
function listedSlots (entries: unknown, { stanza, collection, kind }: Service): ProviderSlot[] {
  if (!Array.isArray(entries)) return []
  return entries.map((value: unknown, index) => ({ stanza, kind, path: `${stanza}.${collection}[${index}]`, value }))
}

function serviceSlots (config: Record<string, unknown>, service: Service): ProviderSlot[] {
  const stanza = config[service.stanza]
  if (!isPlainObject(stanza)) return []
  const entries = stanza[service.collection]
  return service.kind === 'language' ? listedSlots(entries, service) : namedSlots(entries, service)
}

function providerSlots (config: Record<string, unknown>): ProviderSlot[] {
  return SERVICES.flatMap(service => serviceSlots(config, service))
}

const isWellFormedEntry = (value: unknown): value is WellFormedEntry =>
  isPlainObject(value) && typeof value.adapter === 'string' && value.adapter !== '' && isPlainObject(value.options)

const firstLine = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).split('\n')[0]

const isNonEmptyString = (value: unknown): boolean => typeof value === 'string' && value !== ''

function deploymentReasons (candidate: Record<string, unknown>): string[] {
  return typeof candidate.svelteKitAdapter === 'function' && typeof candidate.procedure === 'function'
    ? []
    : ['a deployment descriptor needs svelteKitAdapter and procedure functions']
}

const runtimeReasons = (candidate: Record<string, unknown>): string[] =>
  isNonEmptyString(candidate.runtime) ? [] : ['runtime must be a non-empty bare specifier']

const languageReasons = (candidate: Record<string, unknown>): string[] =>
  isNonEmptyString(candidate.language) ? [] : ['language must be a non-empty string']

const isPlatformList = (value: unknown): boolean =>
  Array.isArray(value) && value.length > 0 && value.every(isNonEmptyString) && new Set(value).size === value.length

const platformReasons = (candidate: Record<string, unknown>): string[] =>
  isPlatformList(candidate.platforms) ? [] : ['platforms must be a non-empty array of distinct non-empty strings']

const languageDescriptorReasons = (candidate: Record<string, unknown>): string[] =>
  candidate.kind !== 'language' ? [] : [...languageReasons(candidate), ...platformReasons(candidate)]

/** Reasons a loaded module is not a usable descriptor. */
function descriptorShapeReasons (candidate: unknown): string[] {
  if (!isPlainObject(candidate)) return ['its default export is not a descriptor object']
  if (typeof candidate.kind !== 'string' || !KINDS.has(candidate.kind)) return [`kind ${JSON.stringify(candidate.kind)} is not a service kind`]
  if (candidate.kind === 'deployment') return deploymentReasons(candidate)
  // CONFIG.LOADER-16
  return [...runtimeReasons(candidate), ...languageDescriptorReasons(candidate)]
}

/**
 * Loads one descriptor from the project, with the package that owns it and its installed version.
 * The descriptor is SDK-free by contract, so this loads no SDK.
 */
async function loadDescriptor (specifier: string, root: string, path = ''): Promise<DescriptorResult> {
  let file: string
  let module: { default?: unknown }
  try {
    file = resolveFromProject(specifier, root)
    module = await importFromProject(specifier, root)
  } catch (error) {
    return { ok: false, issue: { code: 'config/descriptor-not-found', path, message: `cannot load ${specifier}: ${firstLine(error)}` } }
  }
  const reasons = descriptorShapeReasons(module.default)
  if (reasons.length > 0) {
    return { ok: false, issue: { code: 'config/descriptor-invalid', path, message: `${specifier}: ${reasons.join('; ')}` } }
  }
  const packageName = packageNameOf(specifier)
  const { version } = findPackageJson(file, packageName)
  return { ok: true, value: { specifier, descriptor: module.default as unknown as Descriptor, packageName, version } }
}

/** Every distinct descriptor the config names, loaded concurrently. Failures become issues. */
async function loadDescriptors (config: Record<string, unknown>, root: string): Promise<{ bySpecifier: Map<string, LoadedDescriptor>, issues: ConfigIssue[] }> {
  const firstPathOf = new Map<string, string>()
  for (const slot of providerSlots(config)) {
    if (isWellFormedEntry(slot.value) && !firstPathOf.has(slot.value.adapter)) firstPathOf.set(slot.value.adapter, `${slot.path}.adapter`)
  }
  const results = await Promise.all([...firstPathOf].map(async ([specifier, path]) => await loadDescriptor(specifier, root, path)))
  const bySpecifier = new Map<string, LoadedDescriptor>()
  const issues: ConfigIssue[] = []
  for (const result of results) {
    if (result.ok) bySpecifier.set(result.value.specifier, result.value)
    else issues.push(result.issue)
  }
  return { bySpecifier, issues }
}

export { loadDescriptor, loadDescriptors, providerSlots, isWellFormedEntry, SERVICES }
export type { LoadedDescriptor, Descriptor, ProviderSlot, WellFormedEntry }
