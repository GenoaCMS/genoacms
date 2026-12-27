import { requirePermission } from '#lib/script/authorization/enforce.js'
import type { AuthContext } from '#lib/script/authorization/context.js'
import { recordChange } from '#lib/script/activity/record.server.js'
import type { ComponentHeader, ComponentHeaderCreation, ComponentHeaderReference } from './component/types'
import { createComponentHeader } from './component.server'
import {
  listOrCreateComponentHeaderList,
  getComponentHeader,
  getComponentHeaderVersioned,
  deleteComponentHeader
} from './io.server'
import {
  saveComponentHeader,
  undoComponentHeader,
  redoComponentHeader,
  getComponentHeaderDepth
} from './editing.server'
import type { HistoryDepth } from './editing.server'
import { deleteComponentPublications } from '../publication/io.server'
import { NoSuchComponentError } from '../editor/errors'
import { listCompositionsPinning, requireNoPublishedDependents } from '../composition/tree/dependents.server'
import type { ComponentDependents } from '../composition/tree/dependents.server'

/**
 * Prebuilt component operations performed **by a user**.
 *
 * `io.server` is the primary service and stays unprivileged: `composition/entry/index.ts` reads component
 * headers while deserializing composition nodes, which happens during rendering rather than in response to
 * a user's action on the catalog.
 *
 * Content permissions are **instance-scoped** — the architecture defines no per-component grants —
 * so no resource is passed.
 *
 * ## Reading serves both kinds; writing serves prebuilt components only
 *
 * A dynamic component has a header too, so the storage these operations read holds both kinds. They
 * are **not** interchangeable here. Deleting a dynamic component means removing its definition, its
 * commits and every published executable, and it is gated on `components:register`; removing
 * only its header leaves all of that orphaned in the bucket, still signed and still verifying, while
 * the component disappears from the editor that would have fixed it.
 *
 * The catalog used to list both, so `components:register` could destroy a dynamic component
 * without holding `components:register` at all. Filtering the listing is not the fix — a
 * request naming a dynamic component directly would still be served. So every operation here reads
 * the **stored** type and refuses anything that is not prebuilt.
 *
 * The upload primitive is an upsert, but the two capabilities it serves are not the same: adding a
 * component to the catalog and altering one already in it are separate permissions. Rather than
 * probing storage to find out which is happening, this layer exposes the *intent* and lets the call
 * site declare it.
 */

/** Raised when an operation for prebuilt components is aimed at a dynamic one. */
class NotAPrebuiltComponentError extends Error {
  constructor (readonly reference: ComponentHeaderReference) {
    super(
      `components/not-prebuilt: ${reference} is a dynamic component. It is created, edited and ` +
      'deleted through the component editor, which removes its definition, its commits and every ' +
      'executable it published along with it.'
    )
    this.name = 'NotAPrebuiltComponentError'
  }
}

/**
 * Refuses a reference that does not name a prebuilt component.
 *
 * Reads the **stored** header rather than trusting a type the caller supplied: an update carries a
 * whole header, and a client is free to put `prebuilt` in it.
 */
const requirePrebuilt = async (reference: ComponentHeaderReference): Promise<ComponentHeader> => {
  const entry = await getComponentHeader(reference)
  if (entry === null) throw new NoSuchComponentError(reference, `components/no-such-component: ${reference} does not exist.`)
  if (entry.type !== 'prebuilt') throw new NotAPrebuiltComponentError(reference)
  return entry
}

/**
 * Adds a prebuilt component to the catalog.
 *
 * `register` rather than `modify`, and the same permission deletion demands: a principal who may
 * adjust an existing component's attributes is not thereby allowed to add components to the catalog
 * that compositions can then be built on.
 *
 * **Prebuilt only.** A dynamic component is registered through `registration.server.ts`, which
 * routes it to the editor's service so that its source definition is created too and
 * `components:register` is what decides it. Creating a dynamic component here would write a
 * header with no definition behind it — a component the editor cannot open and the catalog still
 * lists.
 */
const registerUserComponentHeader = async (
  ctx: AuthContext,
  creation: ComponentHeaderCreation
): Promise<ComponentHeader> => await recordChange(ctx, 'component.register', header => ({ component: header.uid, name: header.name }), { name: creation.name }, async () => {
  requirePermission(ctx, 'components:register')
  if (creation.type !== 'prebuilt') throw new NotAPrebuiltComponentError(creation.name)
  return await createComponentHeader(creation)
})

/**
 * Every component in the registrar, of either kind.
 *
 * **The listing is not filtered.** It was narrowed to prebuilt components when the catalog could
 * destroy a dynamic one through the wrong service; the answer to that is the refusal on each write
 * below, not a shorter list. Filtering hid components that exist, and it hid them from every reader
 * of this function — including the composition editor's component picker, where it meant **no composition could be
 * rooted in a component authored in the CMS at all**.
 *
 * Describing both kinds in one place is the point of the registrar: a component's kind decides what
 * the CMS stores for it, not whether it can be seen.
 */
const listUserComponentHeaders = async (ctx: AuthContext): Promise<ComponentHeader[]> => {
  requirePermission(ctx, 'components:read')
  return await listOrCreateComponentHeaderList()
}

/**
 * One component's header, of either kind.
 *
 * Reading is not refused for a dynamic component: the registrar shows its shape like any other, and
 * a reader that refused would leave the registrar listing something it cannot open. What a dynamic
 * component's header does not yet accept is an **edit** — see `updateUserComponentHeader`.
 */
const getUserComponentHeader = async (
  ctx: AuthContext,
  reference: ComponentHeaderReference
): Promise<ComponentHeader | null> => {
  requirePermission(ctx, 'components:read')
  return await getComponentHeader(reference)
}

/** COMPONENTS.HISTORY-2: one component's header with the version a later save must carry. */
const getUserComponentHeaderVersioned = async (
  ctx: AuthContext,
  reference: ComponentHeaderReference
): Promise<{ header: ComponentHeader, version?: string } | null> => {
  requirePermission(ctx, 'components:read')
  return await getComponentHeaderVersioned(reference)
}

/**
 * Rewrites a component's description, of either kind.
 *
 * **No longer prebuilt-only.** A dynamic component's attributes used to be re-derived from its
 * source on every publication, so an edit here would have been overwritten with nothing on screen
 * to say so — the refusal was honest while that was true. Publishing now builds from the shape this
 * writes, so describing a component and coding it are two halves of the same job rather than two
 * accounts of it that had to be kept from disagreeing.
 *
 * Changing a dynamic component's shape changes the signature its body is wrapped in, so the next
 * publication compiles against the new one. A body that referred to a parameter now gone stops
 * compiling — which is the author being told, at the moment they publish, what their edit cost.
 */
const updateUserComponentHeader = async (ctx: AuthContext, header: ComponentHeader, version: string) =>
  await recordChange(ctx, 'component.header.save', { component: header.uid }, { component: header.uid }, async () => {
    requirePermission(ctx, 'components:modify')
    return await saveComponentHeader(header, version)
  })

/**
 * How far a component can be undone and redone.
 *
 * Gated on `read`, not `modify`: knowing that an edit is reversible is part of seeing the component,
 * and the buttons it drives are already behind their own permission gate.
 */
const getUserComponentHeaderDepth = async (
  ctx: AuthContext,
  reference: ComponentHeaderReference
): Promise<HistoryDepth> => {
  requirePermission(ctx, 'components:read')
  return await getComponentHeaderDepth(reference)
}

/**
 * Moving through a component's editing history.
 *
 * Gated on `modify`, because both change what the component is. Undo is not a lesser action than an
 * edit — it *is* an edit, expressed as the reverse of one.
 */
const undoUserComponentHeader = async (ctx: AuthContext, reference: ComponentHeaderReference, version: string) =>
  await recordChange(ctx, 'component.undo', { component: reference, part: 'header' }, { component: reference, part: 'header' }, async () => {
    requirePermission(ctx, 'components:modify')
    return await undoComponentHeader(reference, version)
  })

const redoUserComponentHeader = async (ctx: AuthContext, reference: ComponentHeaderReference, version: string) =>
  await recordChange(ctx, 'component.redo', { component: reference, part: 'header' }, { component: reference, part: 'header' }, async () => {
    requirePermission(ctx, 'components:modify')
    return await redoComponentHeader(reference, version)
  })

/**
 * Removes a component from the catalog.
 *
 * Gated on `register` rather than `modify`: removal is the inverse of registration, so a principal
 * who may not add a component may not delete one either. Letting `modify` cover it would mean a role
 * meant to edit attributes could destroy a component that compositions depend on.
 */
/**
 * Removes a prebuilt component, and everything it published.
 *
 * The publications go with it for the same reason a dynamic component's do: each is written once,
 * signed and independently verifiable, so one left behind keeps verifying for a component that no
 * longer exists. A prebuilt component publishes a header and no executable, which changes what is
 * in the directory and not whether it should survive its component.
 */
/**
 * What a deletion would break, for the confirmation to name.
 *
 * **On `components:register`, the permission that deletes**, rather than on `compositions:read`. That is a
 * deliberate crossing of the two domains and worth the sentence: this is not a composition-reading feature
 * that happens to be useful here, it is part of the deletion act — the impact of a thing the
 * principal is about to do, computed from documents the CMS already holds.
 *
 * Gating it on `compositions:read` would have been the tidier line and would have made the warning useless:
 * a principal holding component permissions and not composition ones is exactly who deletes components, and
 * they would have been shown an empty list rather than told they could not be shown one. An empty
 * list that means "you may not see this" is indistinguishable from one that means "nothing depends
 * on it", and the two lead to opposite decisions.
 *
 * What it discloses is composition *names*, to someone who can already delete the components those compositions
 * are built from.
 */
const listUserCompositionsPinningComponent = async (
  ctx: AuthContext,
  reference: ComponentHeaderReference
): Promise<ComponentDependents> => {
  requirePermission(ctx, 'components:register')
  return await listCompositionsPinning(reference)
}

const deleteUserComponentHeader = async (ctx: AuthContext, name: string) =>
  await recordChange(ctx, 'component.delete', { component: name }, { component: name }, async () => await deleteHeader(ctx, name))

const deleteHeader = async (ctx: AuthContext, name: string): Promise<void> => {
  requirePermission(ctx, 'components:register')
  await requirePrebuilt(name)
  // Refused rather than warned about. The break was once accepted and using the CMS showed why that was
  // wrong: a warning belongs to a surface, and the bulk selection has none.
  await requireNoPublishedDependents(name)
  await Promise.all([
    deleteComponentHeader(name),
    deleteComponentPublications(name)
  ])
}

export {
  NotAPrebuiltComponentError,
  registerUserComponentHeader,
  listUserComponentHeaders,
  getUserComponentHeader,
  getUserComponentHeaderVersioned,
  updateUserComponentHeader,
  getUserComponentHeaderDepth,
  undoUserComponentHeader,
  redoUserComponentHeader,
  deleteUserComponentHeader,
  listUserCompositionsPinningComponent
}
