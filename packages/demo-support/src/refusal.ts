import { UnreachableError } from '@genoacms/sdk'
import type { Page, PageFailureKind } from '@genoacms/sdk'
import { ConfigurationError } from './instance.js'

/** Why nothing is shown, in the words a demo shows. */
interface Refusal {
  reason: string
  detail?: string
}

const NOT_CONFIGURED = 'This application is not configured yet.'
const UNREACHABLE = 'The instance\'s storage could not be reached.'
const UNSHOWABLE = 'This application cannot show the published page.'

const HEADINGS: Record<PageFailureKind, (name: string) => string> = {
  absent: name => `Nothing is published at "${name}".`,
  refused: () => 'The published page did not verify, so it was not rendered.',
  unreachable: () => UNREACHABLE
}

const detailOf = (error: unknown): string =>
  error instanceof UnreachableError ? `${error.reason}: ${error.message}` : String(error)

/** What a failure to start — a bad setting, or a rejected `hoistGenoa` — is shown as. */
const bootRefusal = (error: unknown): Refusal =>
  error instanceof ConfigurationError
    ? { reason: NOT_CONFIGURED, detail: error.message }
    : { reason: UNREACHABLE, detail: detailOf(error) }

/** What a page the SDK refused to show is shown as, given the reason it was refused with. */
const pageRefusal = (page: Page, reason: string): Refusal =>
  ({ reason: page.ok ? UNSHOWABLE : HEADINGS[page.kind](page.name), detail: reason })

export { bootRefusal, pageRefusal }
export type { Refusal }
