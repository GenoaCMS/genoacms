import type { PageLoad } from './$types'

export const load: PageLoad = async () => {
  const { genoa } = await import('#lib/genoa.js')
  const { pageName } = await import('#lib/env.js')
  return { page: await genoa.page(pageName) }
}
