import type { AdapterDescriptor, Secret } from '@genoacms/contracts'

export interface SteppedUser {
  subject: string
  email: string
  password: string
  code: string
  backup: string
}

export interface SteppedOptions {
  users: Secret<SteppedUser[]>
}

declare module '@genoacms/contracts' {
  interface AuthenticationAdapters { '@genoacms/e2e-authentication': SteppedOptions }
}

declare const descriptor: AdapterDescriptor<'authentication', SteppedOptions>
export default descriptor
