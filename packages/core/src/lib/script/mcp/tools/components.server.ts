import { validator } from '@exodus/schemasafe'
import type { AuthContext } from '#lib/script/authorization/context.js'
import { requirePermission } from '#lib/script/authorization/enforce.js'
import { componentHeaderSchema, isHeaderConsistent } from '#lib/script/components/componentHeader/component/schemas.js'
import type { Attribute, ComponentHeader, ComponentHeaderCreation } from '#lib/script/components/componentHeader/component/types.js'
import { getComponentHeaderVersioned } from '#lib/script/components/componentHeader/io.server.js'
import {
  getUserComponentHeaderVersioned,
  listUserComponentHeaders,
  updateUserComponentHeader
} from '#lib/script/components/componentHeader/user.server.js'
import { getComponent } from '#lib/script/components/editor/index.js'
import { NoSuchComponentError } from '#lib/script/components/editor/errors.js'
import {
  getUserComponentSignature,
  readUserComponentTargets,
  removeUserComponentTarget,
  saveUserComponentBodyAddingTarget
} from '#lib/script/components/editor/user.server.js'
import { getUserPublishedComponent, publishUserComponent } from '#lib/script/components/publication/user.server.js'
import { deleteUserComponentByReference, registerUserComponent } from '#lib/script/components/registration.server.js'
import { ToolRefusal } from '../refusals'

type Args = Record<string, unknown>

interface AttributeInput {
  uid?: string
  name: string
  type: Attribute['type']
  schema: Attribute['schema']
}

const matchesHeaderSchema = validator(componentHeaderSchema, { includeErrors: true })

// COMPONENTS.CATALOG-4
const isValidHeader = (header: ComponentHeader): boolean =>
  matchesHeaderSchema(header as never) && isHeaderConsistent(header)

const absent = (uid: string): NoSuchComponentError =>
  new NoSuchComponentError(uid, `components/no-such-component: ${uid} does not exist.`)

const publicationOf = async (ctx: AuthContext, uid: string) => {
  const pointer = await getUserPublishedComponent(ctx, uid)
  return pointer === null ? null : { publicationId: pointer.publicationId, publishedAt: pointer.publishedAt }
}

/** AGENT.TOOL-2 */
async function listComponents (ctx: AuthContext) {
  const headers = await listUserComponentHeaders(ctx)
  return await Promise.all(headers.map(async header => ({
    uid: header.uid,
    name: header.name,
    type: header.type,
    publication: await publicationOf(ctx, header.uid)
  })))
}

// AGENT.TOOL-2, AGENT.TOOL-4
const attributeInputOf = ({ uid, name, type, schema }: Attribute): AttributeInput => ({ uid, name, type, schema })

/** AGENT.TOOL-2 */
async function getComponentTool (ctx: AuthContext, { uid }: Args) {
  const read = await getUserComponentHeaderVersioned(ctx, uid as string)
  if (read === null) throw absent(uid as string)
  const { header, version } = read
  return {
    uid: header.uid,
    name: header.name,
    type: header.type,
    attributes: header.attributeOrder.map(key => attributeInputOf(header.attributes[key])),
    publication: await publicationOf(ctx, header.uid),
    version
  }
}

const refusedForPrebuilt = (member: string): ToolRefusal =>
  new ToolRefusal('tools/invalid-arguments', `tools/invalid-arguments: a prebuilt component has no ${member}`)

// AGENT.TOOL-3, COMPONENTS.CODE-6, COMPONENTS.CATALOG-6
function creationOf ({ name, type, language, targets }: Args): ComponentHeaderCreation {
  if (type === 'dynamic') return { name: name as string, type, language: language as string | undefined, targets: targets as string[] | undefined }
  if (language !== undefined) throw refusedForPrebuilt('language')
  if (targets !== undefined) throw refusedForPrebuilt('targets')
  return { name: name as string, type: 'prebuilt' }
}

/** AGENT.TOOL-3 */
async function createComponent (ctx: AuthContext, args: Args) {
  const uid = await registerUserComponent(ctx, creationOf(args))
  return { uid, version: (await getComponentHeaderVersioned(uid))?.version }
}

function attributeOf (input: AttributeInput, existing: ComponentHeader, taken: Set<string>): Attribute {
  const uid = input.uid ?? crypto.randomUUID()
  const unknown = input.uid !== undefined && (!Object.hasOwn(existing.attributes, uid) || taken.has(uid))
  if (unknown) throw new ToolRefusal('components/unknown-attribute', `components/unknown-attribute: ${uid}`)
  taken.add(uid)
  return { uid, name: input.name, type: input.type, schema: input.schema } as Attribute
}

function headerWith (existing: ComponentHeader, name: string, inputs: AttributeInput[]): ComponentHeader {
  const taken = new Set<string>()
  const attributes = inputs.map(input => attributeOf(input, existing, taken))
  return {
    ...existing,
    name,
    attributes: Object.fromEntries(attributes.map(attribute => [attribute.uid, attribute])),
    attributeOrder: attributes.map(attribute => attribute.uid)
  }
}

/** AGENT.TOOL-4 */
async function updateComponent (ctx: AuthContext, { uid, version, name, attributes }: Args) {
  requirePermission(ctx, 'components:modify')
  const existing = (await getComponentHeaderVersioned(uid as string))?.header
  if (existing === undefined) throw absent(uid as string)
  const header = headerWith(existing, name as string, attributes as AttributeInput[])
  if (!isValidHeader(header)) {
    throw new ToolRefusal('components/invalid-header', `components/invalid-header: ${JSON.stringify(matchesHeaderSchema.errors ?? [])}`)
  }
  const saved = await updateUserComponentHeader(ctx, header, version as string)
  return { version: saved.version }
}

/** AGENT.TOOL-5, AGENT.TOOL-31 */
async function getComponentSource (ctx: AuthContext, { uid }: Args) {
  requirePermission(ctx, 'components:code')
  await getComponent(uid as string)
  const { language, targets, addable, version } = await readUserComponentTargets(ctx, uid as string)
  return { language, targets, platforms: addable, version }
}

/** AGENT.TOOL-5, AGENT.TOOL-31 */
async function saveComponentSource (ctx: AuthContext, { uid, version, target, body }: Args) {
  requirePermission(ctx, 'components:code')
  await getComponent(uid as string)
  const saved = await saveUserComponentBodyAddingTarget(ctx, uid as string, target as string, body as string, version as string)
  return { version: saved.version, signature: await getUserComponentSignature(ctx, uid as string, target as string) }
}

/** AGENT.TOOL-31 */
async function removeComponentTarget (ctx: AuthContext, { uid, version, target }: Args) {
  requirePermission(ctx, 'components:code')
  await getComponent(uid as string)
  const removed = await removeUserComponentTarget(ctx, uid as string, target as string, version as string)
  return { version: removed.version }
}

/** AGENT.TOOL-6 */
async function publishComponent (ctx: AuthContext, { uid, note }: Args) {
  const { record, warnings } = await publishUserComponent(ctx, { componentId: uid as string, note: note as string })
  return { publicationId: record.publicationId, publishedAt: record.publishedAt, warnings }
}

/** AGENT.TOOL-7 */
async function deleteComponent (ctx: AuthContext, { uid }: Args) {
  requirePermission(ctx, 'components:register')
  await deleteUserComponentByReference(ctx, uid as string)
  return { deleted: uid }
}

export {
  listComponents,
  getComponentTool as getComponent,
  createComponent,
  updateComponent,
  getComponentSource,
  saveComponentSource,
  removeComponentTarget,
  publishComponent,
  deleteComponent
}
