import { hoistGenoa } from '@genoacms/sdk'
import { svelte } from '@genoacms/svelte'
import { storage } from '#storage'
import { components } from '../components'
import { passthrough } from '../galaxy'
import { cmsOrigin, rootPublicKey } from './env'

export const genoa = await hoistGenoa({
  rootPublicKey,
  storage,
  components: svelte(components),
  grants: { passthrough }
})

if (cmsOrigin) genoa.preview({ origin: cmsOrigin })
