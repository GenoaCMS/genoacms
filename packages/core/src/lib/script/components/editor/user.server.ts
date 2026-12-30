import { requirePermission } from '#lib/script/authorization/enforce.js'
import { requireNoPublishedDependents } from '../composition/tree/dependents.server'
import type { AuthContext } from '#lib/script/authorization/context.js'
import { recordChange } from '#lib/script/activity/record.server.js'
import type { Component, ComponentDefinition, ComponentReference } from './types'
import type { ComponentHeader } from '../componentHeader/component/types'
import type { SignaturePreview } from '@genoacms/internal/languageAdapter'
import { getComponentHeader } from '../componentHeader/io.server'
import { NoSuchComponentError } from './errors'
import { signatureFor } from './compilation'
import { addableTargets, chosenTargets, shownTarget, targetsInOrder } from './targets'
import { chosenLanguage } from './languageChoice'
import { host } from '#lib/script/host.server.js'
import {
  createComponent,
  listOrCreateComponentList,
  getComponent,
  getComponentDefiniton,
  deleteComponent
} from './index'
import { asComponent, asDynamicComponent } from './io'
import { settle, settledValue } from '#lib/script/utils.js'
import {
  saveComponentBody,
  saveComponentBodyAddingTarget,
  addTarget,
  removeTarget,
  undoComponentBody,
  redoComponentBody,
  getComponentDefinitionDepth,
  getComponentDefinitionVersioned,
  type HistoryDepth,
  type SourceSaved
} from './editing.server'

/**
 * Dynamic component operations performed **by a user**.
 *
 * The module beside this one is the primary service and stays unprivileged, matching the split used
 * by storage, database, prebuilt components and compositions: the CMS reads and writes its own component
 * state during bootstrap and compilation, before any principal exists.
 *
 * Every export here takes an `AuthContext` first and checks a permission before delegating, so
 * omitting the context is a *type error* and the check lives with the operation rather than at the
 * route. Each function is its primary counterpart with `User` in the name.
 *
 * ## Why this layer arrived late
 *
 * It did not exist at all until now: the editor's routes and remote functions called the primary
 * module directly, so **every operation here was unenforced** while the component permissions sat
 * in the taxonomy consumed by nothing — a permission that decides nothing looks like a control and
 * is not one.
 *
 * ## The two permissions, and why they are two
 *
 * - `components:register` — a component's **existence**: creating one, and deleting it. Deleting
 *   destroys the source and every publication outright, which no amount of authoring should imply,
 *   and creating brings a component into the catalog that compositions can then be built on. It is the same
 *   permission that registers a component whose code lives in the consuming application, because
 *   existence is the same act for both kinds.
 * - `components:code` — **everything a component's source is**: reading it, writing the draft, and
 *   stepping that draft backwards and forwards through its history. It is also the second permission
 *   publishing a *dynamic* component demands, on top of `components:modify` — see
 *   `publication/user.server.ts`, which owns that act now.
 *
 * Reading and writing used to be separate from publishing — `view_code`, `edit` and `commit` — which
 * allowed a reviewer who could not write. **That arrangement is no longer expressible**,
 * deliberately: one permission reaches source at all, and anything holding it holds both.
 *
 * The catalog of *names* is `components:read`, which the listing demands, and which is not implied
 * by holding the source permission: seeing what a component does and seeing that it exists are
 * different questions.
 */

/**
 * The coded components this instance has.
 *
 * Names and ids only, so it demands the catalog permission rather than the source one. A
 * principal who may see that a component exists is not thereby permitted to read what it does.
 */
const listUserComponents = async (ctx: AuthContext): Promise<Component[]> => {
  requirePermission(ctx, 'components:read')
  return await listOrCreateComponentList()
}

const getUserComponent = async (ctx: AuthContext, uid: string): Promise<Component> => {
  requirePermission(ctx, 'components:read')
  return await getComponent(uid)
}

const signatureOf = async (definition: ComponentDefinition, header: ComponentHeader, target: string): Promise<SignaturePreview> =>
  await signatureFor(definition.language, {
    attributes: header.attributes,
    attributeOrder: header.attributeOrder
  }, target)

interface ComponentSource extends HistoryDepth {
  component: Component
  componentDefinition: ComponentDefinition
  version: string
  /** COMPONENTS.CODE-7: the shown target, all of them in order, and those that can be added. */
  target: string
  targets: string[]
  addable: string[]
  signature: SignaturePreview
}

/**
 * COMPONENTS.CODE-2, COMPONENTS.CATALOG-11, COMPONENTS.D-14: everything the component editor opens with, read in one wave.
 *
 * Both permissions are checked before anything is read, and a missing or prebuilt component is
 * refused before a failure to read its source or history.
 */
const openUserComponentSource = async (
  ctx: AuthContext,
  reference: ComponentReference,
  requested: string | null = null
): Promise<ComponentSource> => {
  requirePermission(ctx, 'components:read')
  requirePermission(ctx, 'components:code')
  const [stored, definitionRead, depthRead] = await Promise.all([
    getComponentHeader(reference),
    settle(getComponentDefinitionVersioned(reference)),
    settle(getComponentDefinitionDepth(reference))
  ])
  const header = asDynamicComponent(stored, reference)
  const { definition, version } = settledValue(definitionRead)
  const depth = settledValue(depthRead)
  const platforms = host.platformsOf(definition.language)
  const targets = targetsInOrder(definition.targets, platforms)
  const target = shownTarget(requested, targets)
  return {
    component: asComponent(header),
    componentDefinition: definition,
    version: version ?? '',
    target,
    targets,
    addable: addableTargets(definition.targets, platforms),
    signature: await signatureOf(definition, header, target),
    ...depth
  }
}

interface TargetPreview {
  platform: string
  body: string
  signature: SignaturePreview
}

interface ComponentTargets {
  language: string
  targets: TargetPreview[]
  addable: string[]
  version: string | undefined
}

// AGENT.TOOL-31
const readUserComponentTargets = async (ctx: AuthContext, reference: ComponentReference): Promise<ComponentTargets> => {
  requirePermission(ctx, 'components:code')
  const [{ definition, version }, stored] = await Promise.all([
    getComponentDefinitionVersioned(reference),
    getComponentHeader(reference)
  ])
  const header = asDynamicComponent(stored, reference)
  const platforms = host.platformsOf(definition.language)
  const targets = await Promise.all(targetsInOrder(definition.targets, platforms).map(async platform => ({
    platform,
    body: definition.targets[platform].body,
    signature: await signatureOf(definition, header, platform)
  })))
  return { language: definition.language, targets, addable: addableTargets(definition.targets, platforms), version }
}

/** The signature of one target of a component. */
const getUserComponentSignature = async (
  ctx: AuthContext,
  reference: ComponentReference,
  target: string
): Promise<SignaturePreview> => {
  requirePermission(ctx, 'components:code')
  const [definition, header] = await Promise.all([
    getComponentDefiniton(reference),
    getComponentHeader(reference)
  ])
  if (header === null) throw new NoSuchComponentError(reference, `components/no-such-component: ${reference} does not exist.`)
  return await signatureOf(definition, header, target)
}

const getUserComponentDefinition = async (
  ctx: AuthContext,
  reference: ComponentReference
): Promise<ComponentDefinition> => {
  requirePermission(ctx, 'components:code')
  return await getComponentDefiniton(reference)
}

/** COMPONENTS.HISTORY-2: the definition with the version a later save must carry. */
const getUserComponentDefinitionVersioned = async (
  ctx: AuthContext,
  reference: ComponentReference
): Promise<{ definition: ComponentDefinition, version?: string }> => {
  requirePermission(ctx, 'components:code')
  return await getComponentDefinitionVersioned(reference)
}

/**
 * Brings a coded component into existence. Its name is a label a person reads, and is not
 * constrained.
 */
const createUserComponent = async (ctx: AuthContext, name: string, language?: string, targets?: readonly string[]): Promise<string> =>
  await recordChange(ctx, 'component.register', uid => ({ component: uid, name }), { name }, async () => {
    requirePermission(ctx, 'components:register')
    // COMPONENTS.CODE-6, COMPONENTS.CATALOG-6, COMPONENTS.CATALOG-11
    const chosen = chosenLanguage(language, host.languages)
    return await createComponent(name, chosen, chosenTargets(targets, host.platformsOf(chosen)))
  })

/**
 * Writes the draft of one target, and records a step that can be undone.
 *
 * Takes a **body** rather than an updater, so that the reachable set of writes is the intended one.
 */
const saveUserComponentBody = async (
  ctx: AuthContext,
  reference: ComponentReference,
  target: string,
  body: string,
  version: string
): Promise<SourceSaved> => await recordChange(ctx, 'component.source.save', { component: reference }, { component: reference }, async () => {
  requirePermission(ctx, 'components:code')
  return await saveComponentBody(reference, target, body, version)
})

// AGENT.TOOL-31
const saveUserComponentBodyAddingTarget = async (
  ctx: AuthContext,
  reference: ComponentReference,
  target: string,
  body: string,
  version: string
): Promise<SourceSaved> => await recordChange(ctx, 'component.source.save', { component: reference }, { component: reference }, async () => {
  requirePermission(ctx, 'components:code')
  return await saveComponentBodyAddingTarget(reference, target, body, version)
})

// COMPONENTS.CODE-4, ACTIVITY.RECORD-1
const addUserComponentTarget = async (
  ctx: AuthContext,
  reference: ComponentReference,
  target: string,
  version: string
): Promise<SourceSaved> => await recordChange(ctx, 'component.target.add', { component: reference, target }, { component: reference, target }, async () => {
  requirePermission(ctx, 'components:code')
  return await addTarget(reference, target, version)
})

// COMPONENTS.CODE-4, ACTIVITY.RECORD-1
const removeUserComponentTarget = async (
  ctx: AuthContext,
  reference: ComponentReference,
  target: string,
  version: string
): Promise<SourceSaved> => await recordChange(ctx, 'component.target.remove', { component: reference, target }, { component: reference, target }, async () => {
  requirePermission(ctx, 'components:code')
  return await removeTarget(reference, target, version)
})

/**
 * Steps the draft backwards or forwards.
 *
 * Gated with writing rather than with reading: both rewrite the stored body, and a principal
 * permitted only to read source must not be able to move it.
 */
const undoUserComponentBody = async (
  ctx: AuthContext,
  reference: ComponentReference,
  version: string
): Promise<ComponentDefinition> => await recordChange(ctx, 'component.undo', { component: reference, part: 'source' }, { component: reference, part: 'source' }, async () => {
  requirePermission(ctx, 'components:code')
  return await undoComponentBody(reference, version)
})

const redoUserComponentBody = async (
  ctx: AuthContext,
  reference: ComponentReference,
  version: string
): Promise<ComponentDefinition> => await recordChange(ctx, 'component.redo', { component: reference, part: 'source' }, { component: reference, part: 'source' }, async () => {
  requirePermission(ctx, 'components:code')
  return await redoComponentBody(reference, version)
})

/**
 * How far the history runs in each direction, which is what enables or disables the two controls.
 *
 * Gated with the source, because it is only ever shown beside the code: a principal who may not read
 * a component's body has no page for it to appear on.
 */
const getUserComponentDefinitionDepth = async (
  ctx: AuthContext,
  reference: ComponentReference
): Promise<HistoryDepth> => {
  requirePermission(ctx, 'components:code')
  return await getComponentDefinitionDepth(reference)
}

/**
 * Removes a dynamic component's source and everything it published.
 *
 * The dependants check is the same one a prebuilt component's deletion makes, and it is here rather
 * than in the route for the same reason the permission is: **four surfaces delete a component** —
 * this editor's dialog and its bulk selection, the registrar's dialog and its bulk selection — and a
 * rule enforced at one of them is a rule the other three do not have.
 */
const deleteUserComponent = async (ctx: AuthContext, component: Component): Promise<void> => {
  await recordChange(ctx, 'component.delete', { component: component.uid }, { component: component.uid }, async () => {
    requirePermission(ctx, 'components:register')
    await requireNoPublishedDependents(component.uid)
    await deleteComponent(component)
  })
}

export {
  listUserComponents,
  getUserComponent,
  getUserComponentDefinition,
  getUserComponentDefinitionVersioned,
  createUserComponent,
  getUserComponentSignature,
  openUserComponentSource,
  readUserComponentTargets,
  saveUserComponentBody,
  saveUserComponentBodyAddingTarget,
  addUserComponentTarget,
  removeUserComponentTarget,
  undoUserComponentBody,
  redoUserComponentBody,
  getUserComponentDefinitionDepth,
  deleteUserComponent
}
