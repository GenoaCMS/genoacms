import type { PublishedComponent } from '#lib/script/components/publication/types.js'
import { misfitOf, type Misfit, type Placement, type Publications } from './fit'

type PublicationReader = (uid: string) => Promise<PublishedComponent | null>

const componentUidsOf = (placements: readonly Placement[]): string[] =>
  [...new Set(placements.flatMap(({ component, above }) => above === undefined ? [component.uid] : [component.uid, above.uid]))]

async function publicationsAmong (uids: string[], readPublication: PublicationReader): Promise<Publications> {
  const read = await Promise.all(uids.map(async uid => [uid, await readPublication(uid)] as const))
  return new Map(read.flatMap(([uid, publication]) => publication === null ? [] : [[uid, publication] as const]))
}

// COMPONENTS.COMPOSITION-25
async function misfitAmong (placements: readonly Placement[], readPublication: PublicationReader): Promise<Misfit | undefined> {
  return misfitOf(placements, await publicationsAmong(componentUidsOf(placements), readPublication))
}

export { misfitAmong }
export type { PublicationReader }
