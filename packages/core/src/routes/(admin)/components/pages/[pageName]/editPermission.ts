import { isPermitted } from '#lib/script/authorization/gate.js'
import type { Grant } from '#lib/script/authorization/grants.js'

const contextOf = (grants: Grant[]) => ({ subject: '', grants, fromDeclarationsOnly: false })

/** COMPONENTS.COMPOSITION-19: PermissionGate demands every permission of a list, and a page edit needs only one of these two. */
function holdsEitherEdit (grants: Grant[] | undefined): boolean {
  const context = contextOf(grants ?? [])
  return isPermitted(context, 'pages:content_edit') || isPermitted(context, 'pages:structure_edit')
}

/** COMPONENTS.COMPOSITION-10 */
function holdsStructureEdit (grants: Grant[] | undefined): boolean {
  return isPermitted(contextOf(grants ?? []), 'pages:structure_edit')
}

export { holdsEitherEdit, holdsStructureEdit }
