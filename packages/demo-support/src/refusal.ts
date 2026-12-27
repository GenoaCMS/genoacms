import { UnreachableError } from '@genoacms/sdk'
import type { Composition, CompositionFailureKind } from '@genoacms/sdk'
import { ConfigurationError } from './instance.js'

/** Why nothing is shown, in the words a demo shows. */
interface Refusal {
  reason: string
  detail?: string
}

const NOT_CONFIGURED = 'This application is not configured yet.'
const UNREACHABLE = 'The instance\'s storage could not be reached.'
const UNSHOWABLE = 'This application cannot show the published page.'

const HEADINGS: Record<CompositionFailureKind, (name: string) => string> = {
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

/** What a composition the SDK refused to show is shown as, given the reason it was refused with. */
const compositionRefusal = (composition: Composition, reason: string): Refusal =>
  ({ reason: composition.ok ? UNSHOWABLE : HEADINGS[composition.kind](composition.name), detail: reason })

export { bootRefusal, compositionRefusal }
export type { Refusal }
