import { isPermitted } from '#lib/script/authorization/gate.js'
import type { Grant } from '#lib/script/authorization/grants.js'

const contextOf = (grants: Grant[]) => ({ subject: '', grants, fromDeclarationsOnly: false })

/** COMPONENTS.COMPOSITION-19: PermissionGate demands every permission of a list, and a composition edit needs only one of these two. */
function holdsEitherEdit (grants: Grant[] | undefined): boolean {
  const context = contextOf(grants ?? [])
  return isPermitted(context, 'compositions:content_edit') || isPermitted(context, 'compositions:structure_edit')
}

/** COMPONENTS.COMPOSITION-10 */
function holdsStructureEdit (grants: Grant[] | undefined): boolean {
  return isPermitted(contextOf(grants ?? []), 'compositions:structure_edit')
}

export { holdsEitherEdit, holdsStructureEdit }
