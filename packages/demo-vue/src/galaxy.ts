import * as THREE from 'three'
import { createGalaxyStage } from '@genoacms/demo-support/galaxy'

/** One galaxy per page: the galaxy section draws it, and dynamic components draw into it. */
const galaxy = createGalaxyStage()

/** What CMS-authored components are granted: nothing that reaches the network, storage or the page (SDK.INIT-2). */
const passthrough = { THREE, galaxy }

export { galaxy, passthrough }
