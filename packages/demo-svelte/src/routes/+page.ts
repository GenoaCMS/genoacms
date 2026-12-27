import type { PageLoad } from './$types'

export const load: PageLoad = async () => {
  const { genoa } = await import('#lib/genoa.js')
  const { compositionName } = await import('#lib/env.js')
  return { composition: await genoa.composition(compositionName) }
}
