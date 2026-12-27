import type { ComponentHeader } from '../componentHeader/component/types'
import type { ComponentHeaderReader } from '../composition/entry'
import type { ComponentDefinition } from '../editor/types'
import type { ComponentShape, Diagnostic } from '@genoacms/internal/languageAdapter'
import type { PublishedExecutable, SignedComponentPublication } from './payload'
import type { ComponentPublicationOrder, PublishedComponent } from './types'

import { getComponentHeader, listComponentHeaderReferences } from '../componentHeader/io.server'
import { getComponentDefiniton } from '../editor/io'
import { updateComponentDefinition } from '../editor/index'
import { analyzeComponentBody, compileComponentBody, signatureFor } from '../editor/compilation'
import type { CompiledComponent } from '../editor/compilation'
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
import { ComponentDiffError, NoSuchComponentError } from '../editor/errors'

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
 * Whether there is anything to publish.
 *
 * Three things can have moved, and a publication is warranted if any of them has:
 *
 * - the **header**, compared by the canonical digest of its describing half. This is the whole of
 *   the rule for a prebuilt component, and it is what makes a prebuilt component publishable at all.
 * - the **body**, against what the last publication compiled.
 * - the **signature** the body is wrapped in, which is emitted from the shape. Compared through the
 *   emitted text rather than through the stored attributes, because that is the shape's entire
 *   contribution to what gets compiled — so it cannot drift from what is actually built, and an edit
 *   that changes a description without changing what compiles does not count as a code change.
 *
 * The signature check is not redundant with the header digest even though both derive from the
 * shape: the digest also moves when a name or a description changes, and the emitted signature is
 * what says whether the *executable* would differ. Keeping them apart is what lets the refusal
 * message say which of the two is the reason.
 */
const hasChanged = async (subject: PublicationSubject): Promise<boolean> => {
  const { header, definition, published } = subject
  if (published === null) return true
  if (published.headerDigest !== describingDigest(header)) return true
  if (await isLatestPublicationUnverifiable(header.uid, published)) return true
  if (definition === undefined) return false

  if (definition.body !== definition.publishedBody) return true
  const { text } = await signatureFor(definition.language, shapeOf(header))
  return text !== definition.publishedSignature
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
  /** The signature the bundles were compiled around, recorded so the next rule can compare it. */
  signature: string | undefined
  /** What analysis reported and did not refuse, for the author to read after a successful publish. */
  warnings: Diagnostic[]
}

/** SIGNING.POLICY-3: the policy a publication is built under, or the refusal while it is damaged. */
const policyToPublishUnder = async (): Promise<SecurityPolicy> => {
  const governing = await governingPolicy()
  if (!governing.ok) {
    throw new Error(`security-policy/damaged: ${governing.reason}. An administrator must rewrite it on /configuration/security.`)
  }
  return governing.policy
}

/**
 * Compiles and signs everything, and writes nothing.
 *
 * The executable is built from the draft `body`. There is no separate committed state to publish
 * from: a draft is saved on every edit that lands, so what an author is looking at is what the
 * bucket holds, and publishing it is publishing what they meant.
 */
const build = async (
  subject: PublicationSubject,
  publicationId: string,
  publisherId: string,
  publishedAt: number,
  note: string
): Promise<BuiltPublication> => {
  const { header, definition } = subject
  const release = { publicationId, publisherId, publishedAt, note }
  // Read at publish time rather than carried on the order: what a component runs under is the
  // instance's decision, not something the person publishing gets to state. **One read**, because a
  // second could return a policy an administrator changed in between — and then a component would be
  // checked against one allowlist while another was compiled into it.
  const policy = await policyToPublishUnder()
  if (definition === undefined) {
    // A prebuilt component has no body to analyze, so there is nothing to warn about.
    return {
      publication: await signComponentPublication(release, header),
      signature: undefined,
      warnings: []
    }
  }

  const shape = shapeOf(header)
  const ceilings = guardCeilings(policy)
  const warnings = await analyzeComponentBody(
    definition.language, definition.body, shape, policy.fetchOrigins
  )
  const compiled = await compileComponentBody(
    definition.language, definition.body, shape, ceilings, policy.fetchOrigins
  )
  // Taken from the adapter rather than rebuilt here, so it is the same text the bundle was compiled
  // around and not a second emitter's opinion of it.
  const { text: signature } = await signatureFor(definition.language, shape)

  return {
    publication: await signComponentPublication(release, header, [compiledBundle(compiled)]),
    signature,
    warnings
  }
}

/**
 * The bundles one compilation produced.
 *
 * A list of one, because `compileComponentBody` compiles for a single target and the adapter
 * contract emits one bundle per call. The publication carries a list so that a second target is an
 * extra element rather than a second signed format — see `payload.ts`.
 *
 * `compiledAt` is stamped here rather than inside the payload builder, so the payload stays a
 * function of its inputs and a test can assert the exact bytes that get signed.
 */
const compiledBundle = (compiled: CompiledComponent): PublishedExecutable => ({
  platform: compiled.platform,
  executableCode: compiled.executableCode,
  compiledAt: Date.now(),
  // Taken from what compiled, not read from the policy a second time: a second read could return a
  // policy an administrator changed in between, and record bounds the code was never built against.
  ceilings: compiled.ceilings
})

/**
 * Writes what was built.
 *
 * **The signed release first, the pointers after.** Object storage has no transaction, so the writes
 * cannot be one act; what can be chosen is which failure is survivable. A publication nothing points
 * at is unreferenced and harmless — the next publication supersedes it. A pointer advanced past a
 * document that was never written is a component that reports a publication nothing can serve.
 *
 * **There is no longer an order to get right among the documents**, because there is one. A release
 * used to be written as an executable and then a header, sequenced so that the pair was never
 * observably half-formed in the direction a consumer would notice. A single conditional write is
 * either there or it is not.
 */
const store = async (
  subject: PublicationSubject,
  built: BuiltPublication,
  record: PublishedComponent
): Promise<void> => {
  await uploadPublication(built.publication)

  await Promise.all([
    uploadPublishedComponent(record),
    advanceDefinition(subject, built)
  ])
}

/**
 * Records on the definition what the publication compiled.
 *
 * Only for a dynamic component, and only the code half: the body that was built and the signature it
 * was built against are what `no change, no publication` compares next time, and neither can be
 * recovered from the header.
 *
 * **The publication identifier is not recorded here.** The definition used to keep a copy of it for
 * a composition build to pin, which meant one fact in two places — and the copy could only ever answer for
 * a dynamic component, so a prebuilt one had no pin at all. The pointer record holds it for both.
 */
const advanceDefinition = async (
  subject: PublicationSubject,
  built: BuiltPublication
): Promise<void> => {
  const { definition } = subject
  if (definition === undefined || built.signature === undefined) return
  await updateComponentDefinition(definition.uid, d => {
    d.publishedBody = definition.body
    d.publishedSignature = built.signature as string
    return d
  }, definition)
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
): Promise<{ record: PublishedComponent, warnings: Diagnostic[] }> => {
  const subject = await readSubject(order.componentId)
  await requireSomethingToPublish(subject)
  requirePublishablePropNames(subject.header) // COMPONENTS.PUBLICATION-1

  const publicationId = crypto.randomUUID()
  const publishedAt = Date.now()
  const built = await build(subject, publicationId, publisherId, publishedAt, order.note)

  const record: PublishedComponent = {
    uid: subject.header.uid,
    publicationId,
    publisherId,
    publishedAt,
    note: order.note,
    headerDigest: describingDigest(subject.header)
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
 * **header** is what the editor needs and the pointer record holds no shape. The publications are
 * read as a *set of uids* — two listings, not one listing and a read per component. The composition editor
 * asks this on every load, so an answer costing a round trip per component in the catalog would get
 * slower as the catalog grew, on the path an author waits on.
 *
 * This does not decide which shape a node is built from. That stays the header the registrar holds,
 * so an author editing a published component's description still sees their edits in the composition
 * editor — what is gated here is whether the component may be *introduced* to a composition at all.
 */
const listComposableComponentHeaders = async (
  readHeader: ComponentHeaderReader = getComponentHeader
): Promise<ComponentHeader[]> => {
  const [published, references] = await Promise.all([
    listPublishedComponentUids(),
    listComponentHeaderReferences()
  ])
  if (published.size === 0) return []

  const composableReferences = references.filter(ref => published.has(ref))
  return presentHeaders(await Promise.all(composableReferences.map(readHeader)))
}

const presentHeaders = (headers: Array<ComponentHeader | null>): ComponentHeader[] =>
  headers.filter((header): header is ComponentHeader => header !== null)

export { publishComponent, getPublishedComponent, listComposableComponentHeaders }
export type { PublishedComponent }

// Re-exported so callers have one import for the concept rather than reaching into storage.
export { deleteComponentPublications } from './io.server'
