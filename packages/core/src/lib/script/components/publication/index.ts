import type { ComponentHeader } from '../componentHeader/component/types'
import type { ComponentHeaderReader } from '../composition/entry'
import type { ComponentDefinition } from '../editor/types'
import type { ComponentShape } from '@genoacms/internal/languageAdapter'
import type { GuardCeilings } from '@genoacms/internal/guards'
import type { PublishedExecutable, ReleaseSubject, SignedComponentPublication } from './payload'
import type { ComposableComponent, ComponentPublicationOrder, PublicationWarning, PublishedBuild, PublishedComponent } from './types'

import { getComponentHeader, listComponentHeaderReferences } from '../componentHeader/io.server'
import { getComponentDefiniton, getComponentDefinitionVersioned, uploadComponentDefinition } from '../editor/io'
import { analyzeComponentBody, compileComponentBody, signatureFor } from '../editor/compilation'
import type { CompiledComponent } from '../editor/compilation'
import { requireDeclared, targetsInOrder, withPublished, type PublishedTargets } from '../editor/targets'
import { writeConditionally, isConflict } from '../conflict'
import { settle } from '#lib/script/utils.js'
import { host } from '#lib/script/host.server.js'
import { guardCeilings, type SecurityPolicy } from '#lib/script/securityPolicy/policy.js'
import { governingPolicy } from '#lib/script/securityPolicy/policy.server.js'
import { signComponentPublication } from './payload.server'
import { describingDigest, requirePublishablePropNames } from './payload'
import { peekUnverifiedHeader } from '#lib/script/signing/envelope.js'
import { resolveVerificationKey } from '#lib/script/signing/keyResolution.server.js'
import {
  getPublishedComponent,
  readPublicationEnvelope,
  listPublishedComponentUids,
  uploadPublication,
  uploadPublishedComponent
} from './io.server'
import { ComponentCodeError, ComponentDiffError, NoSuchComponentError } from '../editor/errors'

/**
 * Publishing a component.
 *
 * **One act for both kinds**, which is the governing idea of the whole rework reaching the release
 * path: a prebuilt component and a dynamic one differ only in that the dynamic one also has
 * executable code. So publishing always signs one document describing the component, and that
 * document additionally carries the compiled bundles when there is code to compile. There is no
 * second pipeline for the second kind, and no branch anywhere except the one that asks whether code
 * exists.
 *
 * **One document, and therefore one signature.** A release used to be a header and an executable
 * signed separately — everything a consumer needed, with nothing saying the two belonged together.
 * Merging them retires the binding check, the corpus section that demonstrated the hazard, and the
 * write ordering that made a partial failure survivable. A publication is now either written or it
 * is not.
 *
 * This module lives outside `editor/` on purpose. Publication used to be the editor's, because only
 * dynamic components had one; an act a prebuilt component performs cannot be owned by the surface
 * that edits source, and leaving it there is what made a prebuilt component unpublishable.
 *
 * ## The order is the point
 *
 * Everything that can refuse runs before anything is written — reading, the no-change rule, static
 * analysis, compilation and the signature. A component that does not analyze, does not compile or
 * cannot be signed leaves the bucket exactly as it was, so a rejected publication is something to
 * fix rather than something to recover from.
 *
 * Merging the two documents removed the *other* reason this mattered — a half-written release that
 * verified and served nothing — but not this one. Compiling after writing would still publish a
 * description of a component whose code turned out not to build.
 */

/** Everything a publication is built from, read together because none of it is useful alone. */
interface PublicationSubject {
  header: ComponentHeader
  /** Absent for a prebuilt component, which has no code. That absence is the only branch here. */
  definition: ComponentDefinition | undefined
  published: PublishedComponent | null
}

const readSubject = async (componentId: string): Promise<PublicationSubject> => {
  const header = await getComponentHeader(componentId)
  if (header === null) {
    throw new NoSuchComponentError(componentId, `components/no-such-component: ${componentId} does not exist.`)
  }
  const [definition, published] = await Promise.all([
    header.type === 'dynamic' ? getComponentDefiniton(componentId) : undefined,
    getPublishedComponent(componentId)
  ])
  return { header, definition, published }
}

/** The shape the component is published with: the one the registrar holds, never one read from code. */
const shapeOf = (header: ComponentHeader): ComponentShape => ({
  attributes: header.attributes,
  attributeOrder: header.attributeOrder
})

/**
 * COMPONENTS.PUBLICATION-2: whether there is anything to publish. The header is compared by the digest
 * of its describing half, and each target by its body and by the signature that would be compiled
 * around it.
 */
const hasChanged = async (subject: PublicationSubject): Promise<boolean> => {
  const { header, definition, published } = subject
  if (published === null) return true
  if (published.headerDigest !== describingDigest(header)) return true
  if (await isLatestPublicationUnverifiable(header.uid, published)) return true
  if (definition === undefined) return false

  if (!buildsAreOf(published.builds, definition)) return true
  return await anyTargetChanged(definition, shapeOf(header))
}

// COMPONENTS.PUBLICATION-2, COMPONENTS.CODE-8
const buildsAreOf = (builds: PublishedBuild[] | undefined, definition: ComponentDefinition): boolean =>
  builds !== undefined &&
  builds.length === Object.keys(definition.targets).length &&
  builds.every(build => Object.hasOwn(definition.targets, build.platform))

const targetChanged = async (definition: ComponentDefinition, shape: ComponentShape, platform: string): Promise<boolean> => {
  const { body, publishedBody, publishedSignature } = definition.targets[platform]
  if (body !== publishedBody) return true
  const { text } = await signatureFor(definition.language, shape, platform)
  return text !== publishedSignature
}

const anyTargetChanged = async (definition: ComponentDefinition, shape: ComponentShape): Promise<boolean> => {
  const changed = await Promise.all(Object.keys(definition.targets).map(async platform => await targetChanged(definition, shape, platform)))
  return changed.includes(true)
}

/**
 * COMPONENTS.PUBLICATION-2: the latest publication is absent, unparseable, or signed by a key that no longer resolves.
 * The signer is read from the stored envelope; the unsigned pointer is never trusted for it.
 */
const isLatestPublicationUnverifiable = async (uid: string, published: PublishedComponent): Promise<boolean> => {
  const envelope = await readPublicationEnvelope(uid, published.publicationId)
  const signer = envelope === null ? undefined : peekUnverifiedHeader(envelope)
  if (signer === undefined) return true
  return !(await resolveVerificationKey(signer.keyId)).ok
}

const requireSomethingToPublish = async (subject: PublicationSubject): Promise<void> => {
  if (await hasChanged(subject)) return
  throw new ComponentDiffError(
    'no-change',
    'Nothing has changed since the last publication: neither the component\'s description nor, ' +
    'where it has one, its code.'
  )
}

interface BuiltPublication {
  publication: SignedComponentPublication
  /** What each target was compiled from, recorded so the next publication can compare it. */
  published: PublishedTargets
  builds: PublishedBuild[] | undefined
  /** What analysis reported and did not refuse, for the author to read after a successful publish. */
  warnings: PublicationWarning[]
}

/** SIGNING.POLICY-3: the policy a publication is built under, or the refusal while it is damaged. */
const policyToPublishUnder = async (): Promise<SecurityPolicy> => {
  const governing = await governingPolicy()
  if (!governing.ok) {
    throw new Error(`security-policy/damaged: ${governing.reason}. An administrator must rewrite it on /configuration/security.`)
  }
  return governing.policy
}

/** What every target of one component is built from. */
interface BuildInput {
  language: string
  shape: ComponentShape
  ceilings: GuardCeilings
  fetchOrigins: readonly string[]
}

interface BuiltTarget {
  compiled: CompiledComponent
  signature: string
  warnings: PublicationWarning[]
}

const buildTarget = async (input: BuildInput, platform: string, body: string): Promise<BuiltTarget> => {
  const { language, shape, ceilings, fetchOrigins } = input
  const warnings = await analyzeComponentBody(language, body, shape, platform, fetchOrigins)
  const compiled = await compileComponentBody(language, body, shape, platform, ceilings, fetchOrigins)
  // Asked of the adapter, so that it is the text the bundle was compiled around.
  const { text: signature } = await signatureFor(language, shape, platform)
  return { compiled, signature, warnings }
}

// COMPONENTS.PUBLICATION-8
const namingTarget = async <T>(platform: string, work: () => Promise<T>): Promise<T> => {
  try {
    return await work()
  } catch (error) {
    if (error instanceof ComponentCodeError) throw new ComponentCodeError(error.code, `${platform}: ${error.message}`)
    throw error
  }
}

// COMPONENTS.PUBLICATION-6, COMPONENTS.PUBLICATION-8
const buildOneOfSeveral = async (input: BuildInput, platform: string, body: string): Promise<BuiltTarget> => {
  const built = await namingTarget(platform, async () => await buildTarget(input, platform, body))
  return { ...built, warnings: built.warnings.map(warning => ({ ...warning, platform })) }
}

/** COMPONENTS.PUBLICATION-8: one target after the other, in order, so that the first refusal is always the same. */
const buildTargets = async (input: BuildInput, definition: ComponentDefinition): Promise<BuiltTarget[]> => {
  const platforms = host.platformsOf(definition.language)
  const targets = targetsInOrder(definition.targets, platforms)
  const build = targets.length > 1 ? buildOneOfSeveral : buildTarget
  const built: BuiltTarget[] = []
  for (const platform of targets) {
    requireDeclared(platform, platforms) // COMPONENTS.CODE-7
    built.push(await build(input, platform, definition.targets[platform].body))
  }
  return built
}

/**
 * The bundle of one compiled target.
 *
 * `compiledAt` is stamped here rather than inside the payload builder, so the payload stays a
 * function of its inputs and a test can assert the exact bytes that get signed.
 */
const compiledBundle = ({ compiled }: BuiltTarget): PublishedExecutable => ({
  platform: compiled.platform,
  executableCode: compiled.executableCode,
  encoding: compiled.encoding,
  platformBound: compiled.platformBound,
  compiledAt: Date.now(),
  // Taken from what compiled: a second read could return a policy changed in between.
  ceilings: compiled.ceilings
})

const buildOf = ({ compiled }: BuiltTarget): PublishedBuild =>
  ({ platform: compiled.platform, platformBound: compiled.platformBound })

const publishedTargets = (definition: ComponentDefinition, built: BuiltTarget[]): PublishedTargets =>
  Object.fromEntries(built.map(({ compiled, signature }) =>
    [compiled.platform, { publishedBody: definition.targets[compiled.platform].body, publishedSignature: signature }]))

/** A prebuilt component has no body, so there is nothing to build and nothing to warn about. */
const buildDescription = async (release: ReleaseSubject, header: ComponentHeader): Promise<BuiltPublication> => ({
  publication: await signComponentPublication(release, header),
  published: {},
  builds: undefined,
  warnings: []
})

const buildCode = async (
  release: ReleaseSubject,
  header: ComponentHeader,
  definition: ComponentDefinition,
  policy: SecurityPolicy
): Promise<BuiltPublication> => {
  const input = {
    language: definition.language,
    shape: shapeOf(header),
    ceilings: guardCeilings(policy),
    fetchOrigins: policy.fetchOrigins
  }
  const built = await buildTargets(input, definition)
  return {
    publication: await signComponentPublication(release, header, built.map(compiledBundle)),
    published: publishedTargets(definition, built),
    builds: built.map(buildOf),
    warnings: built.flatMap(target => target.warnings)
  }
}

/**
 * Compiles and signs everything, and writes nothing.
 *
 * The executables are built from the draft bodies: a draft is saved on every edit that lands, so what
 * an author is looking at is what the bucket holds.
 */
const build = async (subject: PublicationSubject, release: ReleaseSubject): Promise<BuiltPublication> => {
  const { header, definition } = subject
  // Read at publish time, and **once**: a second read could return a policy changed in between, and a
  // component would be checked against one allowlist while another was compiled into it.
  const policy = await policyToPublishUnder()
  return definition === undefined
    ? await buildDescription(release, header)
    : await buildCode(release, header, definition, policy)
}

/**
 * Writes what was built.
 *
 * **The signed release first, the pointers after.** Object storage has no transaction. A publication
 * nothing points at is harmless; a pointer to a document that was never written is not.
 */
const store = async (
  subject: PublicationSubject,
  built: BuiltPublication,
  record: PublishedComponent
): Promise<void> => {
  await uploadPublication(built.publication)

  await Promise.all([
    uploadPublishedComponent(record),
    advanceDefinition(subject, built.published)
  ])
}

const ADVANCE_ATTEMPTS = 3

/** Answers `false` when the definition changed between its read and its write. */
const advancedOnce = async (uid: string, published: PublishedTargets): Promise<boolean> => {
  const { definition, version } = await getComponentDefinitionVersioned(uid)
  try {
    await writeConditionally(
      async options => { await uploadComponentDefinition(withPublished(definition, published), options) },
      `component source ${uid}`,
      version
    )
    return true
  } catch (error) {
    if (isConflict(error)) return false
    throw error
  }
}

/**
 * COMPONENTS.PUBLICATION-5: records on the definition what the publication compiled, without undoing
 * anything saved meanwhile.
 */
const advanceDefinition = async (
  { definition }: PublicationSubject,
  published: PublishedTargets
): Promise<void> => {
  if (definition === undefined) return
  for (let attempt = 0; attempt < ADVANCE_ATTEMPTS; attempt++) {
    if (await advancedOnce(definition.uid, published)) return
  }
  console.warn(`[genoacms:components] ${definition.uid} kept changing while it was published; what was published is not recorded on it`)
}

/**
 * Publishes a component: read, refuse, analyze, compile, sign, write.
 *
 * `publisherId` is a parameter rather than something read here, because this module has no
 * principal: the authenticated subject arrives from `user.server.ts`. It is carried into the signed
 * payload so the artifact names who released it.
 */
const publishComponent = async (
  order: ComponentPublicationOrder,
  publisherId: string
): Promise<{ record: PublishedComponent, warnings: PublicationWarning[] }> => {
  const subject = await readSubject(order.componentId)
  await requireSomethingToPublish(subject)
  requirePublishablePropNames(subject.header) // COMPONENTS.PUBLICATION-1

  const release = { publicationId: crypto.randomUUID(), publisherId, publishedAt: Date.now(), note: order.note }
  const built = await build(subject, release)

  const record: PublishedComponent = {
    uid: subject.header.uid,
    publicationId: release.publicationId,
    publisherId,
    publishedAt: release.publishedAt,
    note: order.note,
    headerDigest: describingDigest(subject.header),
    ...(built.builds === undefined ? {} : { builds: built.builds })
  }
  await store(subject, built, record)
  // The record is what is stored; the warnings are for the person who just published and are not
  // part of any document.
  return { record, warnings: built.warnings }
}

/**
 * The components a composition may be composed from: those that have been published.
 *
 * A composition is built against a component's shape, and a shape nobody has published is one no
 * consumer can verify — so composing from it produces a composition whose nodes name a publication that
 * does not exist. Refusing at render time would be discovering it too late; the editor is where the
 * choice is made, so the editor is where the choice is narrowed.
 *
 * A filter over the whole catalog rather than a listing of the publication directory, because the
 * **header** is what the editor needs and the pointer record holds no shape. Which components are
 * published comes from a listing; a pointer is read only for a published dynamic component, for its
 * builds (COMPONENTS.PUBLICATION-7).
 *
 * This does not decide which shape a node is built from. That stays the header the registrar holds,
 * so an author editing a published component's description still sees their edits in the composition
 * editor — what is gated here is whether the component may be *introduced* to a composition at all.
 */
const listComposableComponentHeaders = async (
  readHeader: ComponentHeaderReader = getComponentHeader
): Promise<ComposableComponent[]> => {
  const [published, references] = await Promise.all([
    listPublishedComponentUids(),
    listComponentHeaderReferences()
  ])
  if (published.size === 0) return []

  const composableReferences = references.filter(ref => published.has(ref))
  return present(await Promise.all(composableReferences.map(async reference => await composableComponent(reference, readHeader))))
}

const composableComponent = async (reference: string, readHeader: ComponentHeaderReader): Promise<ComposableComponent | null> => {
  const header = await readHeader(reference)
  if (header === null || header.type !== 'dynamic') return header
  return { ...header, ...await listedPublication(header.uid) }
}

// COMPONENTS.PUBLICATION-7
const listedPublication = async (uid: string): Promise<Pick<ComposableComponent, 'publication'>> => {
  const read = await settle(getPublishedComponent(uid))
  if (!read.ok || read.value === null) return {}
  const { builds } = read.value
  return { publication: builds === undefined ? {} : { builds } }
}

const present = (components: Array<ComposableComponent | null>): ComposableComponent[] =>
  components.filter((component): component is ComposableComponent => component !== null)

export { publishComponent, getPublishedComponent, listComposableComponentHeaders }
export type { PublishedComponent }

// Re-exported so callers have one import for the concept rather than reaching into storage.
export { deleteComponentPublications } from './io.server'
