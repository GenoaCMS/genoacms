import { redirect } from '@sveltejs/kit'

// COMPONENTS.COMPOSITION-3: an unknown node falls back to the root; later node switches never reach the server.
export const load = async ({ params, parent }) => {
  const { page } = await parent()
  const { nodeUid } = params
  if (!Object.hasOwn(page.contents.nodes, nodeUid)) return redirect(307, page.contents.rootNodeUid)
  return { nodeUid }
}
