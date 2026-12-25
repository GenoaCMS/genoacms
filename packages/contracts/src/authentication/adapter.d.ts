import type { Challenge, FormStep, Identity, Option, Rejection, Submission } from './types.d.ts'

export declare namespace Adapter {
  /** CONTRACT.SIGNIN-2. A provider that cannot decide throws `authentication/…` instead (CONTRACT.SIGNIN-3). */
  type respond = (submission: Submission) => Promise<Identity | Challenge | Rejection>
  /** CONTRACT.SIGNIN-4. `null` for a subject that is unknown, deleted or disabled. */
  type getIdentity = (subject: string) => Promise<Identity | null>
}

/** One constructed authentication provider. */
export interface Adapter {
  /** The first screen (CONTRACT.SIGNIN-2). */
  readonly signIn: readonly Option<FormStep>[]
  respond (submission: Submission): Promise<Identity | Challenge | Rejection>
  getIdentity (subject: string): Promise<Identity | null>
}
