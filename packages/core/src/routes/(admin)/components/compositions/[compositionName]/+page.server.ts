import { redirect } from '@sveltejs/kit'

export const load = async ({ parent }) => {
  const { composition } = await parent()
  return redirect(307, `${composition.name}/${composition.contents.rootNodeUid}`)
}
