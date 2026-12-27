import { stringify as stringifyFlatted } from 'flatted'
import { memory } from './memoryStorage'
import { publicationIdOf, storeComponent, pointerPath } from './componentStorage'
import { BUILDS, FIT_COMPONENTS, never, type Build } from './fitComponents'

/** Stores a publication pointer (COMPONENTS.PUBLICATION-5) with the builds of COMPONENTS.PUBLICATION-8, or without them. */
function storePointer (uid: string, builds?: Build[], publicationId = publicationIdOf(uid)): void {
  const pointer = { uid, publicationId, publisherId: 'subject-1', publishedAt: 1_000, note: '', headerDigest: 'digest' }
  memory.set(pointerPath(uid), stringifyFlatted(builds === undefined ? pointer : { ...pointer, builds }))
}

/** Every component of `fitComponents`, each but `never` published with its builds. */
function storeFitComponents (): void {
  for (const component of FIT_COMPONENTS) {
    storeComponent(component)
    if (component !== never) storePointer(component.uid, BUILDS.get(component.uid))
  }
}

/** A pointer that parses but does not validate, which reading refuses. */
const damagePointer = (uid: string): void => { memory.set(pointerPath(uid), '[{}]') }

export { storePointer, storeFitComponents, damagePointer }
