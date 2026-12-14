import { hoistGenoa, httpSource, UnreachableError } from '@genoacms/sdk'
import type { Grants, Page, PageFailureKind, ReadingGenoa, RenderingOptions } from '@genoacms/sdk'
import { rootPublicKey, unconfigured, type InstanceSettings } from './instance.js'

/**
 * Fetching a page and verifying it — the part all four demos do identically.
 *
 * What each demo adds is how its components are registered and how the page is shown.
 *
 * ## Every signature is checked in the browser
 *
 * The dev server holds the credentials and serves bytes; it verifies nothing. The root key arrives in
 * the bundle — it is public by construction — and everything is checked here, exactly as it would be
 * against a public bucket. A lying proxy is refused for the same reason a lying bucket would be.
 */

/** What a demo tells the SDK about rendering. */
interface Hoisting {
  components: RenderingOptions['components']
  grants?: Grants
}

/** What happened, in a shape a demo can show without knowing any of the reasons. */
type Outcome =
  | { ok: true, genoa: ReadingGenoa, page: Extract<Page, { ok: true }> }
  | { ok: false, reason: string, detail?: string }

/** What a consumer with a server of its own adds: the instance's secret mark (VFY-2). */
interface LoadOptions {
  minimumRegistrySequence?: number
}

const refused = (reason: string, detail?: string): Outcome =>
  ({ ok: false, reason, ...(detail === undefined ? {} : { detail }) })

const UNREACHABLE = 'The instance\'s storage could not be reached.'
const UNSHOWABLE = 'This application cannot show the published page.'

const HEADINGS: Record<PageFailureKind, (name: string) => string> = {
  absent: name => `Nothing is published at "${name}".`,
  refused: () => 'The published page did not verify, so it was not rendered.',
  unreachable: () => UNREACHABLE
}

const detailOf = (error: unknown): string =>
  error instanceof UnreachableError ? `${error.reason}: ${error.message}` : String(error)

const hoisted = async (
  settings: InstanceSettings, hoisting: Hoisting, options: LoadOptions
): Promise<ReadingGenoa> =>
  await hoistGenoa({
    rootPublicKey: rootPublicKey(settings.rootPublicKey),
    storage: httpSource(settings.origin),
    ...hoisting,
    ...options
  })

const showable = (genoa: ReadingGenoa, page: Extract<Page, { ok: true }>): Outcome => {
  const viewed = genoa.view(page)
  return viewed.ok ? { ok: true, genoa, page } : refused(UNSHOWABLE, viewed.reason)
}

const outcomeOf = (genoa: ReadingGenoa, page: Page): Outcome =>
  page.ok ? showable(genoa, page) : refused(HEADINGS[page.kind](page.name), page.reason)

/**
 * Hoists the SDK and reads the configured page.
 *
 * Each failure the SDK recognises is turned into a sentence, because these applications are meant to
 * be run from a clean checkout by somebody who has not seen them before. A bug is not one of them,
 * and rejects.
 */
const loadPage = async (
  settings: InstanceSettings, hoisting: Hoisting, options: LoadOptions = {}
): Promise<Outcome> => {
  const missing = unconfigured(settings)
  if (missing !== undefined) return refused('This application is not configured yet.', missing)

  let genoa: ReadingGenoa
  try {
    genoa = await hoisted(settings, hoisting, options)
  } catch (error) {
    return refused(UNREACHABLE, detailOf(error))
  }
  return outcomeOf(genoa, await genoa.page(settings.page))
}

export { loadPage }
export type { Outcome, LoadOptions, Hoisting }
