import { hoistGenoa, httpSource } from '@genoacms/sdk'
import { vue } from '@genoacms/vue'
import { components } from './components/index'
import { passthrough } from './galaxy'
import { cmsOrigin, origin, rootPublicKey } from './env'

export const genoa = await hoistGenoa({
  rootPublicKey,
  storage: httpSource(origin),
  components: vue(components),
  grants: { passthrough }
})

if (cmsOrigin) genoa.preview({ origin: cmsOrigin })
