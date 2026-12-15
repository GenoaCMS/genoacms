import { configured } from '@genoacms/demo-support/instance'

export const { rootPublicKey, origin, cmsOrigin, pageName } =
  configured(import.meta.env as Record<string, string | undefined>)
