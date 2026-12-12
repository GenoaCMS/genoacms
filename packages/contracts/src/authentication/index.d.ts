import type { Adapter } from './adapter.d.ts'
import type { Identity, Rejection, RejectionReason } from './types.d.ts'

/** True for a Rejection with a valid RejectionReason, false otherwise (AUTHN-2). */
declare function isRejection (result: unknown): result is Rejection

export { isRejection }
export type { Adapter, Identity, Rejection, RejectionReason }
