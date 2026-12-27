import type { ComponentDefinition, DefinitionFromBefore } from './types'
import { ComponentCodeError } from './errors'

/** COMPONENTS.CODE-7: what a component holds for one platform. */
interface TargetSource {
  body: string
  /** What the most recent publication was built from, or empty. */
  publishedBody: string
  /** The signature that publication was built against, or empty. */
  publishedSignature: string
}

type Targets = Record<string, TargetSource>

type PublishedTargets = Record<string, Pick<TargetSource, 'publishedBody' | 'publishedSignature'>>

const emptyTarget = (): TargetSource => ({ body: '', publishedBody: '', publishedSignature: '' })

const emptyTargets = (platforms: readonly string[]): Targets =>
  Object.fromEntries(platforms.map(platform => [platform, emptyTarget()]))

const targetRequired = (): ComponentCodeError => new ComponentCodeError(
  'components/target-required', 'components/target-required: a dynamic component needs at least one target.')

const unknownTarget = (platform: string): ComponentCodeError =>
  new ComponentCodeError('components/unknown-target', `components/unknown-target: ${platform}`)

const targetExists = (platform: string): ComponentCodeError =>
  new ComponentCodeError('components/target-exists', `components/target-exists: ${platform}`)

function requireDeclared (platform: string, platforms: readonly string[]): void {
  if (!platforms.includes(platform)) throw unknownTarget(platform)
}

function requireHeld (targets: Targets, platform: string): void {
  if (!Object.hasOwn(targets, platform)) throw unknownTarget(platform)
}

// COMPONENTS.CATALOG-6
function chosenTargets (requested: readonly string[] | undefined, platforms: readonly string[]): string[] {
  if (requested === undefined) return platforms.slice(0, 1)
  if (requested.length === 0) throw targetRequired()
  requested.forEach(platform => { requireDeclared(platform, platforms) })
  return platforms.filter(platform => requested.includes(platform))
}

// COMPONENTS.CODE-7
function targetsInOrder (targets: Targets, platforms: readonly string[]): string[] {
  const declared = platforms.filter(platform => Object.hasOwn(targets, platform))
  const dropped = Object.keys(targets).filter(platform => !platforms.includes(platform))
  return [...declared, ...dropped]
}

const shownTarget = (requested: string | null, ordered: readonly string[]): string =>
  requested !== null && ordered.includes(requested) ? requested : ordered[0]

// COMPONENTS.CODE-7
const addableTargets = (targets: Targets, platforms: readonly string[]): string[] =>
  platforms.filter(platform => !Object.hasOwn(targets, platform))

// COMPONENTS.CODE-7
function withTarget (definition: ComponentDefinition, target: string, platforms: readonly string[]): ComponentDefinition {
  if (Object.hasOwn(definition.targets, target)) throw targetExists(target)
  requireDeclared(target, platforms)
  return { ...definition, targets: { ...definition.targets, [target]: emptyTarget() } }
}

// AGENT.TOOL-31
const withMissingTarget = (definition: ComponentDefinition, target: string, platforms: readonly string[]): ComponentDefinition =>
  Object.hasOwn(definition.targets, target) ? definition : withTarget(definition, target, platforms)

// COMPONENTS.CODE-7
function withoutTarget (definition: ComponentDefinition, target: string): ComponentDefinition {
  requireHeld(definition.targets, target)
  const { [target]: _removed, ...targets } = definition.targets
  if (Object.keys(targets).length === 0) throw targetRequired()
  return { ...definition, targets }
}

// COMPONENTS.CODE-4
function withBody (definition: ComponentDefinition, target: string, body: string): ComponentDefinition {
  requireHeld(definition.targets, target)
  return { ...definition, targets: { ...definition.targets, [target]: { ...definition.targets[target], body } } }
}

// COMPONENTS.PUBLICATION-5
function withPublished (definition: ComponentDefinition, published: PublishedTargets): ComponentDefinition {
  const targets = Object.entries(definition.targets).map(([platform, source]) =>
    [platform, Object.hasOwn(published, platform) ? { ...source, ...published[platform] } : source])
  return { ...definition, targets: Object.fromEntries(targets) }
}

// COMPONENTS.CODE-8
function definitionFromBefore (stored: DefinitionFromBefore, platforms: readonly string[]): ComponentDefinition {
  const { uid, language, body, publishedBody, publishedSignature } = stored
  return { uid, language, targets: { [platforms[0]]: { body, publishedBody, publishedSignature } } }
}

export {
  emptyTargets,
  unknownTarget,
  requireDeclared,
  chosenTargets,
  targetsInOrder,
  shownTarget,
  addableTargets,
  withTarget,
  withMissingTarget,
  withoutTarget,
  withBody,
  withPublished,
  definitionFromBefore
}
export type { TargetSource, Targets, PublishedTargets }
