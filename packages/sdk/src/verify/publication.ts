import { isGuardCeilings } from '@genoacms/internal/guards'
import type { GuardCeilings } from '@genoacms/internal/guards'
import { propNameIssue } from '@genoacms/internal/attributes'
import type { PropNameIssue } from '@genoacms/internal/attributes'
import type { JsonValue } from './canonical.js'
import type { Read } from './compositionTree.js'

// SDK.PUBLICATION-1, SDK.PUBLICATION-2, COMPONENTS.D-7, SDK.D-24

const PUBLICATION_DOCUMENT = 'genoacms.componentPublication.v1'

/** What this SDK can run. Executing an ES module needs an ES module host and nothing else does. */
const WEB_ESMODULE = 'web-esmodule'

/** Whether the component's code is published here or lives in the consuming application. */
type ComponentType = 'prebuilt' | 'dynamic'

/** One compiled bundle, for one target. */
interface PublishedExecutable {
  /** The target this bundle was built for. */
  platform: string
  /** The bundle itself: the text to execute, or its bytes in base64, as `encoding` says. */
  executableCode: string
  /** How `executableCode` holds the build. */
  encoding: 'text' | 'base64'
  /** Whether the build needs something only its own platform has. */
  platformBound: boolean
  /** When the server compiled it. A different fact from `publishedAt`, which is when a person released it. */
  compiledAt: number
  /**
   * The bounds the CMS compiled this bundle against.
   *
   * Signed, and therefore not something a storage tamperer or a CDN can raise — and not something
   * this SDK can change either, high or low. They are here to be **read**: what an artifact is
   * bounded by, without having to parse the code that enforces it.
   */
  ceilings: GuardCeilings
}

interface ComponentPublication {
  /** The component this describes. */
  uid: string
  /** The release it came from. What a composition pins. */
  publicationId: string
  /** The principal who published it. Attribution, and the audit trail. */
  publisherId: string
  publishedAt: number
  /** The publisher's own account of the release. */
  note: string
  /** Whether to expect code here. */
  type: ComponentType
  /** What a person calls it, and how a prebuilt component is resolved against the host's map. */
  name: string
  /**
   * The attributes, by reference.
   *
   * Read only for each attribute's **name** — see `attributeNames`, which is what connects this to a
   * composition's `data`. Everything else in an attribute is the CMS's validation vocabulary and is passed
   * over: a renderer receives values that have already been resolved, and re-checking a constraint
   * the CMS enforced would be a second opinion nobody asked for.
   */
  attributes: Record<string, JsonValue>
  /** **The order the attributes are passed in.** Without it the values have no destination. */
  attributeOrder: string[]
  /**
   * The compiled bundles, one per target.
   *
   * Absent — not empty — for a prebuilt component. A publication carrying several targets is one
   * release compiled more than once, which is why a composition pins a publication and never a platform.
   */
  executables?: PublishedExecutable[]
}

const failed = (reason: string): Read<never> => ({ ok: false, reason })

const isRecord = (value: unknown): value is Record<string, JsonValue> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const nonEmptyString = (value: JsonValue | undefined): value is string =>
  typeof value === 'string' && value.length > 0

const isStringArray = (value: JsonValue | undefined): value is string[] =>
  Array.isArray(value) && value.every(entry => typeof entry === 'string')

// SDK.PUBLICATION-1
const readExecutable = (candidate: JsonValue): Read<PublishedExecutable> => {
  if (!isRecord(candidate)) return failed('executable-not-an-object')

  const { platform, executableCode, encoding, platformBound, compiledAt, ceilings } = candidate

  if (!nonEmptyString(platform)) return failed('executable-missing-platform')
  if (typeof compiledAt !== 'number') return failed('executable-missing-compiled-at')
  // SDK.PUBLICATION-1
  if (!nonEmptyString(executableCode)) return failed('executable-missing-code')
  // SDK.PUBLICATION-1
  if (!isGuardCeilings(ceilings)) return failed('executable-missing-ceilings')
  // SDK.PUBLICATION-1
  if (encoding !== 'text' && encoding !== 'base64') return failed('executable-unknown-encoding')
  // SDK.PUBLICATION-1
  if (typeof platformBound !== 'boolean') return failed('executable-missing-platform-bound')

  return { ok: true, value: { platform, executableCode, encoding, platformBound, compiledAt, ceilings } }
}

// SDK.PUBLICATION-1
const readExecutables = (
  type: ComponentType,
  candidate: JsonValue | undefined
): Read<PublishedExecutable[] | undefined> => {
  if (type === 'prebuilt') {
    if (candidate !== undefined) {
      return failed(
        'publication-unexpected-executables: this component is prebuilt, so its code lives in the ' +
        'consuming application, yet the publication carries a bundle'
      )
    }
    return { ok: true, value: undefined }
  }

  if (!Array.isArray(candidate)) return failed('publication-missing-executables')
  if (candidate.length === 0) return failed('publication-missing-executables')

  const executables: PublishedExecutable[] = []
  for (const member of candidate) {
    const read = readExecutable(member)
    if (!read.ok) return read
    executables.push(read.value)
  }

  // SDK.PUBLICATION-1
  const platforms = new Set(executables.map(executable => executable.platform))
  if (platforms.size !== executables.length) {
    return failed('publication-duplicate-platforms: several bundles claim the same target')
  }

  return { ok: true, value: executables }
}

/** Reads a verified payload as a publication, or names what is wrong with it. */
const readPublication = (payload: JsonValue): Read<ComponentPublication> => {
  if (!isRecord(payload)) return failed('publication-not-an-object')

  const {
    uid, publicationId, publisherId, publishedAt, note, type, name, attributes, attributeOrder
  } = payload

  if (!nonEmptyString(uid)) return failed('publication-missing-uid')
  if (!nonEmptyString(publicationId)) return failed('publication-missing-publication-id')
  // SDK.PUBLICATION-1
  if (!nonEmptyString(publisherId)) return failed('publication-missing-publisher-id')
  if (typeof publishedAt !== 'number') return failed('publication-missing-published-at')
  if (typeof note !== 'string') return failed('publication-missing-note')
  if (type !== 'prebuilt' && type !== 'dynamic') return failed('publication-unknown-type')
  if (!nonEmptyString(name)) return failed('publication-missing-name')
  if (!isRecord(attributes)) return failed('publication-missing-attributes')
  // SDK.PUBLICATION-1, SDK.PUBLICATION-2
  if (!isStringArray(attributeOrder)) return failed('publication-missing-attribute-order')

  const executables = readExecutables(type, payload.executables)
  if (!executables.ok) return executables

  return {
    ok: true,
    value: {
      uid,
      publicationId,
      publisherId,
      publishedAt,
      note,
      type,
      name,
      attributes,
      attributeOrder,
      ...(executables.value === undefined ? {} : { executables: executables.value })
    }
  }
}

/**
 * Refuses a publication that is not the one the composition pinned, or not the kind it said.
 *
 * Whoever can write to storage can move a **genuine, correctly signed** release of an older
 * publication onto the path a newer one occupies. Every signature involved stays valid; only
 * comparing what the composition pinned against what the document says it is catches it.
 *
 * ## Why the kind is compared too
 *
 * The composition tree and the publication both state it, under **different signatures made at different
 * times** — so they can disagree, and the disagreement is the finding. A composition saying `prebuilt`
 * where the publication says `dynamic` means a consumer is about to render its own local component
 * under a name the CMS published code for; the reverse means it will look for a bundle the
 * publication never had. Neither is caught by verifying either document on its own.
 *
 * `expected.type` is optional because a caller that resolves a publication **without a composition** — a
 * tool inspecting storage, a prefetcher given a uid — has no claim to compare against, and demanding
 * one would make it invent the answer it is checking.
 */
const matchesPin = (
  publication: ComponentPublication,
  expected: { uid: string, publicationId: string, type?: ComponentType }
): Read<ComponentPublication> => {
  if (publication.uid !== expected.uid) {
    return failed(`publication-wrong-component: expected ${expected.uid}, found ${publication.uid}`)
  }
  if (publication.publicationId !== expected.publicationId) {
    return failed(
      `publication-wrong-publication: expected ${expected.publicationId}, found ${publication.publicationId}`
    )
  }
  if (expected.type !== undefined && publication.type !== expected.type) {
    return failed(
      `publication-wrong-type: the composition pinned a ${expected.type} component and the published ` +
      `document describes a ${publication.type} one`
    )
  }
  return { ok: true, value: publication }
}

// SDK.RESOLVE-5
interface BuildAsked {
  platforms: readonly string[]
  under?: string
}

const firstBuildOf = (
  executables: readonly PublishedExecutable[], platforms: readonly string[]
): PublishedExecutable | undefined =>
  platforms.flatMap(platform => executables.filter(executable => executable.platform === platform))[0]

// SDK.RESOLVE-5
const chosenBuild = (
  executables: readonly PublishedExecutable[], { platforms, under }: BuildAsked
): PublishedExecutable | undefined => {
  if (under === undefined) return firstBuildOf(executables, platforms)
  const portable = executables.filter(executable => !executable.platformBound)
  return firstBuildOf(executables, [under]) ?? firstBuildOf(portable, platforms)
}

// SDK.PUBLICATION-1, SDK.RESOLVE-1
const unsupported = (executables: readonly PublishedExecutable[], runs: string): Read<never> => {
  const built = executables.map(executable => executable.platform).join(', ')
  return failed(
    `publication-unsupported-platform: this SDK runs ${runs}, ` +
    `and this publication was built for ${built}`
  )
}

// SDK.RESOLVE-5, SDK.PUBLICATION-1
const buildFor = (publication: ComponentPublication, asked: BuildAsked): Read<PublishedExecutable> => {
  const executables = publication.executables ?? []
  const build = chosenBuild(executables, asked)
  if (build !== undefined) return { ok: true, value: build }
  return unsupported(executables, asked.under ?? asked.platforms.join(', '))
}

/**
 * The bundle this runtime will execute, or the reason none of them will do: the one for the first of
 * `platforms` that the publication has.
 *
 * **Selects rather than refuses**, which is what changed when a publication became able to carry
 * several targets. A release compiled for a platform this consumer cannot run is not a broken
 * release; it is a release that also serves somebody else. Only a release with nothing this consumer
 * can run is an answer it has to stop on.
 *
 * Checked **after** verification, deliberately: an unrecognized platform is a correctly signed
 * artifact meant for another runtime rather than a corrupted one, and the two deserve different
 * answers.
 *
 * A prebuilt component resolves to no bundle and that is success, not absence — its code is the
 * consuming application's, and the publication was never going to carry any.
 */
const runnableOn = (
  publication: ComponentPublication,
  platforms: readonly string[] = [WEB_ESMODULE]
): Read<PublishedExecutable | undefined> =>
  publication.executables === undefined
    ? { ok: true, value: undefined }
    : buildFor(publication, { platforms })

interface AttributeProp {
  /** The prop name a prebuilt component receives the value under. */
  name: string
  /** The key the value is stored under in composition node data. */
  key: string
}

interface DescribedAttribute {
  reference: string
  attribute: Record<string, JsonValue>
  title: string
}

// SDK.PUBLICATION-2
const PROP_NAME_REFUSALS: Record<PropNameIssue, (reference: string, name: JsonValue | undefined) => string> = {
  missing: reference => `publication-attribute-missing-prop-name: ${reference}`,
  invalid: (reference, name) => `publication-attribute-invalid-prop-name: ${reference}: "${String(name)}"`,
  reserved: (reference, name) => `publication-attribute-reserved-prop-name: ${reference}: "${String(name)}"`
}

// SDK.PUBLICATION-2
const describedAttribute = (
  publication: ComponentPublication,
  reference: string,
  titles: Set<string>
): Read<DescribedAttribute> => {
  const attribute = publication.attributes[reference]
  if (!isRecord(attribute)) {
    return failed(`publication-unknown-attribute: the order names ${reference}, which is not described`)
  }
  const schema = attribute.schema
  if (!isRecord(schema)) return failed(`publication-attribute-missing-schema: ${reference}`)
  if (typeof schema.title !== 'string') {
    return failed(`publication-attribute-unnamed: ${reference} has no name to look a value up by`)
  }

  const title = schema.title
  if (titles.has(title.trim())) {
    return failed(
      `publication-duplicate-attribute-name: two attributes are named "${title.trim()}", so a ` +
      'composition stores one value where two belong'
    )
  }
  titles.add(title.trim())
  return { ok: true, value: { reference, attribute, title } }
}

const readInOrder = <Value>(
  publication: ComponentPublication,
  read: (described: DescribedAttribute) => Read<Value>
): Read<Value[]> => {
  const values: Value[] = []
  const titles = new Set<string>()

  for (const reference of publication.attributeOrder) {
    const described = describedAttribute(publication, reference, titles)
    if (!described.ok) return described
    const value = read(described.value)
    if (!value.ok) return value
    values.push(value.value)
  }

  return { ok: true, value: values }
}

// SDK.PUBLICATION-2
const propOf = ({ reference, attribute, title }: DescribedAttribute, taken: Set<string>): Read<AttributeProp> => {
  const name = attribute.name
  const issue = propNameIssue(name)
  if (issue !== undefined) return failed(PROP_NAME_REFUSALS[issue](reference, name))
  const prop = name as string
  if (taken.has(prop)) return failed(`publication-duplicate-prop-name: "${prop}"`)
  taken.add(prop)
  return { ok: true, value: { name: prop, key: title } }
}

/**
 * The name of each attribute, in the order the component's parameters take them.
 *
 * **This is what joins a publication to a composition.** A publication states its parameter order as
 * attribute *references* — uids, which exist so that renaming an attribute in the CMS does not lose
 * the value already bound to it. A published composition, meanwhile, keys each node's `data` by the
 * attribute's **name**, the one a person typed. So a renderer walks the order, turns each reference
 * into a name here, and looks the value up under it.
 *
 * The name is returned **exactly as it was signed**, because that is the key a composition used. Two names
 * are compared with their ends trimmed, though, which is a slightly wider net than equality: `Body`
 * and `Body ` are different keys and the same name to anybody reading them.
 *
 * ## Why a duplicate is refused here as well
 *
 * The CMS refuses to save a component whose attributes share a name, for the reason this exists: the
 * composition's `data` is keyed by name, so the second value overwrites the first as the tree is built, and
 * the tree is signed **afterwards**. One parameter silently receives another's value and every
 * signature is valid.
 *
 * A consumer checks it again anyway. Publications are immutable and a composition pins one, so a release
 * made before the CMS enforced this is still out there, still verifying, and still reachable — the
 * same reason this SDK refuses a bundle whose entry was never exported. A rule the producer enforces
 * protects documents made after it; a rule the consumer enforces protects the documents it is handed.
 */
const attributeNames = (publication: ComponentPublication): Read<string[]> =>
  readInOrder(publication, ({ title }) => ({ ok: true, value: title }))

/** Each attribute's prop name and composition-data key, in attribute order: what a prebuilt component takes. */
const attributeProps = (publication: ComponentPublication): Read<AttributeProp[]> => {
  const taken = new Set<string>()
  return readInOrder(publication, described => propOf(described, taken))
}

export {
  PUBLICATION_DOCUMENT,
  WEB_ESMODULE,
  readPublication,
  matchesPin,
  buildFor,
  runnableOn,
  attributeNames,
  attributeProps
}

export type { ComponentPublication, PublishedExecutable, ComponentType, AttributeProp }
