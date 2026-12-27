import type {
  Attribute,
  AttributeType,
  ComponentHeader
} from '#lib/script/components/componentHeader/component/types.js'
import type { AttributeValue, DocumentReferenceValue } from '#lib/script/components/componentHeader/attribute/types.js'
import type { ComponentNode, ComponentNodeData, IsSerializable, CompositionContents } from './entry/types'

type Contents = CompositionContents<boolean>
type Node = ComponentNode<boolean>
type Headers = Map<string, ComponentHeader>

type Refusal = { ok: false, code: string, message: string }
type EditResult = { ok: true, contents: Contents } | Refusal

/** A reference a save adds to a documentReference value, with the attribute that holds it. */
interface AddedReference { attributeUid: string, collection: string, id: string }
type ValueEditResult = { ok: true, contents: Contents, addedReferences: AddedReference[] } | Refusal
interface ReferenceEdit { problem?: string, added: AddedReference[] }

interface Schema {
  minimum?: number
  maximum?: number
  multipleOf?: number
  decimalPlaces?: number
  minLength?: number
  maxLength?: number
  pattern?: string
  minItems?: number
  maxItems?: number
  items?: { enum?: string[], properties?: { collection?: { enum?: string[] } } }
}

const refusal = (code: string, detail: string): Refusal => ({ ok: false, code, message: `${code}: ${detail}` })

/** A refusal that stops an edit, for the services that throw rather than return. */
class CompositionEditError extends Error {
  constructor (readonly code: string, message: string) {
    super(message)
    this.name = 'CompositionEditError'
  }
}

function throwRefusal (result: Refusal): never {
  throw new CompositionEditError(result.code, result.message)
}

const slotUids = (node: Node): string[] =>
  Object.values(node.data).filter(data => data.type === 'components').flatMap(data => data.value as string[])

function defaultValueOf (attribute: Attribute): AttributeValue {
  if ('default' in attribute.schema && attribute.schema.default) return attribute.schema.default as AttributeValue
  switch (attribute.type) {
    case 'boolean': return false
    case 'number': return 0
    case 'string': case 'text': case 'markdown': return ''
    case 'link': case 'storageResource': case 'documentReference': case 'components': return []
  }
}

/** COMPONENTS.COMPOSITION-2: a node of a stored header, with a value for every one of its attributes. */
function newNode (header: ComponentHeader): ComponentNode<IsSerializable> {
  const data: ComponentNodeData<IsSerializable> = {}
  for (const attribute of Object.values(header.attributes)) {
    data[attribute.uid] = { uid: attribute.uid, name: attribute.schema.title, type: attribute.type, schema: undefined, value: defaultValueOf(attribute) }
  }
  return { uid: crypto.randomUUID(), entryReference: header.uid, data }
}

function holderOf (contents: Contents, uid: string): { node: Node, slot: string } | undefined {
  for (const node of Object.values(contents.nodes)) {
    const slot = Object.values(node.data).find(data => data.type === 'components' && (data.value as string[]).includes(uid))
    if (slot !== undefined) return { node, slot: slot.uid }
  }
  return undefined
}

function subtreeOf (contents: Contents, uid: string): string[] {
  const node = contents.nodes[uid]
  if (node === undefined) return []
  return [uid, ...slotUids(node).flatMap(child => subtreeOf(contents, child))]
}

function withoutNodes (contents: Contents, uids: string[]): void {
  for (const uid of uids) delete contents.nodes[uid]
}

function slotOf (node: Node, slot: string): { value: string[] } | undefined {
  const data = node.data[slot]
  return data !== undefined && data.type === 'components' ? data as { value: string[] } : undefined
}

function slotSchemaOf (node: Node, slot: string, headers: Headers): Schema | undefined {
  return headers.get(node.entryReference)?.attributes[slot]?.schema as unknown as Schema | undefined
}

function acceptanceRefusal (parent: Node, slot: string, header: ComponentHeader, headers: Headers, occupied: number): Refusal | undefined {
  const schema = slotSchemaOf(parent, slot, headers)
  const accepted: string[] = schema?.items?.enum ?? []
  if (accepted.length > 0 && !accepted.includes(header.name)) return refusal('compositions/not-accepted', header.name)
  if (schema?.maxItems !== undefined && occupied >= schema.maxItems) return refusal('compositions/slot-full', slot)
  return undefined
}

function insertAt (list: string[], uid: string, position?: number): void {
  const index = position === undefined ? list.length : Math.max(0, Math.min(position, list.length))
  list.splice(index, 0, uid)
}

type Target = { ok: true, parent: Node, slot: { value: string[] } } | Refusal

function targetOf (contents: Contents, parent: string, slot: string): Target {
  const parentNode = contents.nodes[parent]
  if (parentNode === undefined) return refusal('compositions/no-such-node', parent)
  const target = slotOf(parentNode, slot)
  if (target === undefined) return refusal('compositions/not-a-slot', slot)
  return { ok: true, parent: parentNode, slot: target }
}

function detach (contents: Contents, node: string): void {
  const holder = holderOf(contents, node)
  const holding = holder === undefined ? undefined : slotOf(holder.node, holder.slot)
  holding?.value.splice(holding.value.indexOf(node), 1)
}

function addNode (
  contents: Contents, parent: string, slot: string, header: ComponentHeader, published: boolean,
  headers: Headers, position?: number
): EditResult & { node?: string } {
  const copy = structuredClone(contents)
  const target = targetOf(copy, parent, slot)
  if (!target.ok) return target
  const { parent: parentNode, slot: slotData } = target
  if (!published) return refusal('compositions/unpublished-component', header.uid)
  const refused = acceptanceRefusal(parentNode, slot, header, headers, slotData.value.length)
  if (refused !== undefined) return refused
  const created = newNode(header)
  copy.nodes[created.uid] = created
  insertAt(slotData.value, created.uid, position)
  return { ok: true, contents: copy, node: created.uid }
}

function moveRefusal (contents: Contents, node: string, parent: string): Refusal | undefined {
  if (contents.nodes[node] === undefined) return refusal('compositions/no-such-node', node)
  if (node === contents.rootNodeUid) return refusal('compositions/invalid-move', node)
  if (contents.nodes[parent] === undefined) return refusal('compositions/no-such-node', parent)
  if (subtreeOf(contents, node).includes(parent)) return refusal('compositions/invalid-move', node)
  return undefined
}

function moveNode (contents: Contents, node: string, parent: string, slot: string, headers: Headers, position?: number): EditResult {
  const copy = structuredClone(contents)
  const invalid = moveRefusal(copy, node, parent)
  if (invalid !== undefined) return invalid
  const target = targetOf(copy, parent, slot)
  if (!target.ok) return target
  const { parent: parentNode, slot: slotData } = target
  detach(copy, node)
  const moved = headers.get(copy.nodes[node].entryReference)
  const refused = moved === undefined ? undefined : acceptanceRefusal(parentNode, slot, moved, headers, slotData.value.length)
  if (refused !== undefined) return refused
  insertAt(slotData.value, node, position)
  return { ok: true, contents: copy }
}

function removeNode (contents: Contents, node: string): EditResult {
  if (contents.nodes[node] === undefined) return refusal('compositions/no-such-node', node)
  if (node === contents.rootNodeUid) return refusal('compositions/invalid-move', node)
  const copy = structuredClone(contents)
  detach(copy, node)
  withoutNodes(copy, subtreeOf(contents, node))
  return { ok: true, contents: copy }
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

function numberProblem (value: unknown, schema: Schema): string | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'must be a number'
  if (schema.minimum !== undefined && value < schema.minimum) return `must be at least ${schema.minimum}`
  if (schema.maximum !== undefined && value > schema.maximum) return `must be at most ${schema.maximum}`
  if (schema.multipleOf !== undefined && value % schema.multipleOf !== 0) return `must be a multiple of ${schema.multipleOf}`
  if (schema.decimalPlaces !== undefined && (String(value).split('.')[1]?.length ?? 0) > schema.decimalPlaces) return `must have at most ${schema.decimalPlaces} decimal places`
  return undefined
}

function stringProblem (value: unknown, schema: Schema): string | undefined {
  if (typeof value !== 'string') return 'must be a string'
  if (schema.minLength !== undefined && value.length < schema.minLength) return `must have at least ${schema.minLength} characters`
  if (schema.maxLength !== undefined && value.length > schema.maxLength) return `must have at most ${schema.maxLength} characters`
  if (schema.pattern !== undefined && !new RegExp(schema.pattern).test(value)) return `must match ${schema.pattern}`
  return undefined
}

function listProblem (value: unknown, schema: Schema, itemProblem: (item: unknown) => string | undefined): string | undefined {
  if (!Array.isArray(value)) return 'must be a list'
  if (schema.minItems !== undefined && value.length < schema.minItems) return `must have at least ${schema.minItems} items`
  if (schema.maxItems !== undefined && value.length > schema.maxItems) return `must have at most ${schema.maxItems} items`
  return value.map(itemProblem).find(problem => problem !== undefined)
}

function linkProblem (item: unknown): string | undefined {
  if (!isObject(item) || typeof item.isExternal !== 'boolean') return 'must be a link'
  if (item.isExternal) return typeof item.url === 'string' ? undefined : 'an external link needs a url'
  return typeof item.compositionName === 'string' ? undefined : 'an internal link needs a compositionName'
}

function storageResourceProblem (item: unknown): string | undefined {
  const complete = isObject(item) && typeof item.bucket === 'string' && typeof item.name === 'string'
  return complete ? undefined : 'must be a { bucket, name } object'
}

const isNonEmptyString = (value: unknown): boolean => typeof value === 'string' && value !== ''

function isReference (item: unknown): item is DocumentReferenceValue {
  return isObject(item) && Object.keys(item).length === 2 && isNonEmptyString(item.collection) && isNonEmptyString(item.id)
}

const referenceKey = ({ collection, id }: DocumentReferenceValue): string => JSON.stringify([collection, id])

function repetitionProblem (references: DocumentReferenceValue[]): string | undefined {
  const keys = references.map(referenceKey)
  const repeated = references.find((_, index) => keys.indexOf(keys[index]) !== index)
  return repeated === undefined ? undefined : `${repeated.collection}/${repeated.id} is referenced twice`
}

function shapeProblem (value: unknown): string | undefined {
  if (!Array.isArray(value)) return 'must be a list'
  if (!value.every(isReference)) return 'must be a { collection, id } object'
  return repetitionProblem(value)
}

function limitProblem (stored: number, sent: number, schema: Schema): string | undefined {
  if (sent < stored && schema.minItems !== undefined && sent < schema.minItems) return `must have at least ${schema.minItems} items`
  if (sent > stored && schema.maxItems !== undefined && sent > schema.maxItems) return `must have at most ${schema.maxItems} items`
  return undefined
}

function acceptanceProblem (added: DocumentReferenceValue[], schema: Schema): string | undefined {
  const accepted = schema.items?.properties?.collection?.enum
  const refused = accepted === undefined ? undefined : added.find(({ collection }) => !accepted.includes(collection))
  return refused === undefined ? undefined : `${refused.collection} is not accepted`
}

function newReferences (stored: unknown[], sent: DocumentReferenceValue[]): DocumentReferenceValue[] {
  const held = new Set(stored.filter(isObject).map(item => referenceKey(item as unknown as DocumentReferenceValue)))
  return sent.filter(reference => !held.has(referenceKey(reference)))
}

/** COMPONENTS.COMPOSITION-14: what is wrong with a changed documentReference value, or the references it adds. */
function referenceEdit (attributeUid: string, stored: unknown, sent: unknown, schema: Schema): ReferenceEdit {
  const malformed = shapeProblem(sent)
  if (malformed !== undefined) return { problem: malformed, added: [] }
  const references = sent as DocumentReferenceValue[]
  const held = Array.isArray(stored) ? stored : []
  const added = newReferences(held, references)
  const problem = limitProblem(held.length, references.length, schema) ?? acceptanceProblem(added, schema)
  if (problem !== undefined) return { problem, added: [] }
  return { added: added.map(({ collection, id }) => ({ attributeUid, collection, id })) }
}

/** AGENT.TOOL-11: what is wrong with a value for an attribute of a non-slot type, or `undefined`. */
function checkValue (attribute: Attribute, value: unknown): string | undefined {
  const schema = attribute.schema as unknown as Schema
  const type: AttributeType = attribute.type
  switch (type) {
    case 'boolean': return typeof value === 'boolean' ? undefined : 'must be true or false'
    case 'number': return numberProblem(value, schema)
    case 'string': case 'text': case 'markdown': return stringProblem(value, schema)
    case 'link': return listProblem(value, schema, linkProblem)
    case 'storageResource': return listProblem(value, schema, storageResourceProblem)
    case 'documentReference': return referenceEdit(attribute.uid, [], value, schema).problem
    case 'components': return 'is a slot'
  }
}

const sameValue = (left: unknown, right: unknown): boolean => JSON.stringify(left) === JSON.stringify(right)

// COMPONENTS.COMPOSITION-14
function changeOf (attribute: Attribute, stored: unknown, value: unknown): ReferenceEdit {
  if (attribute.type !== 'documentReference') return { problem: checkValue(attribute, value), added: [] }
  if (sameValue(stored, value)) return { added: [] }
  return referenceEdit(attribute.uid, stored, value, attribute.schema as unknown as Schema)
}

type ValueCheck = { ok: true, added: AddedReference[] } | Refusal

function checkedValue (header: ComponentHeader, node: Node, uid: string, value: unknown): ValueCheck {
  const attribute = header.attributes[uid]
  if (attribute === undefined || node.data[uid] === undefined) return refusal('compositions/invalid-value', `${uid}: is not an attribute of the node`)
  if (attribute.type === 'components') return refusal('compositions/slot-not-a-value', uid)
  const { problem, added } = changeOf(attribute, node.data[uid].value, value)
  return problem === undefined ? { ok: true, added } : refusal('compositions/invalid-value', `${uid}: ${problem}`)
}

function setValues (contents: Contents, node: string, values: Record<string, unknown>, headers: Headers): ValueEditResult {
  const copy = structuredClone(contents)
  const target = copy.nodes[node]
  if (target === undefined) return refusal('compositions/no-such-node', node)
  const header = headers.get(target.entryReference)
  if (header === undefined) return refusal('components/no-such-component', target.entryReference)
  const addedReferences: AddedReference[] = []
  for (const [uid, value] of Object.entries(values)) {
    const checked = checkedValue(header, target, uid, value)
    if (!checked.ok) return checked
    addedReferences.push(...checked.added)
    target.data[uid].value = value as AttributeValue
  }
  return { ok: true, contents: copy, addedReferences }
}

function reorderingOf (stored: string[], sent: unknown): string[] | undefined {
  if (!Array.isArray(sent) || sent.some(uid => typeof uid !== 'string')) return undefined
  const distinct = new Set(sent as string[])
  return distinct.size === sent.length && sent.every(uid => stored.includes(uid)) ? sent as string[] : undefined
}

interface NodeEditOutcome { content: boolean, structure: boolean, addedReferences: AddedReference[] }

function applySlotEdit (copy: Contents, node: Node, uid: string, sent: unknown, outcome: NodeEditOutcome): Refusal | undefined {
  const stored = node.data[uid].value as string[]
  const reordered = reorderingOf(stored, sent)
  if (reordered === undefined) return refusal('compositions/invalid-slot', uid)
  if (sameValue(stored, reordered)) return undefined
  outcome.structure = true
  withoutNodes(copy, stored.filter(child => !reordered.includes(child)).flatMap(child => subtreeOf(copy, child)))
  node.data[uid].value = reordered
  return undefined
}

function applyValueEdit (header: ComponentHeader, node: Node, uid: string, sent: unknown, outcome: NodeEditOutcome): Refusal | undefined {
  const checked = checkedValue(header, node, uid, sent)
  if (!checked.ok) return checked
  outcome.addedReferences.push(...checked.added)
  if (sameValue(node.data[uid].value, sent)) return undefined
  outcome.content = true
  node.data[uid].value = sent as AttributeValue
  return undefined
}

function sentValues (sent: unknown): { uid: string, values: Record<string, unknown> } | undefined {
  if (!isObject(sent) || typeof sent.uid !== 'string') return undefined
  const data = isObject(sent.data) ? sent.data : {}
  return { uid: sent.uid, values: Object.fromEntries(Object.entries(data).filter(([, item]) => isObject(item) && 'value' in item).map(([key, item]) => [key, (item as Record<string, unknown>).value])) }
}

/** COMPONENTS.COMPOSITION-4: only the values of the sent node are read; the result says whether content or structure changed. */
function applyNodeEdit (contents: Contents, sent: unknown, headers: Headers): EditResult & NodeEditOutcome {
  const outcome: NodeEditOutcome = { content: false, structure: false, addedReferences: [] }
  const read = sentValues(sent)
  const copy = structuredClone(contents)
  const node = read === undefined ? undefined : copy.nodes[read.uid]
  if (read === undefined || node === undefined) return { ...refusal('compositions/no-such-node', read?.uid ?? ''), ...outcome }
  const header = headers.get(node.entryReference)
  if (header === undefined) return { ...refusal('components/no-such-component', node.entryReference), ...outcome }
  for (const [uid, value] of Object.entries(read.values)) {
    if (node.data[uid] === undefined) continue
    const refused = node.data[uid].type === 'components'
      ? applySlotEdit(copy, node, uid, value, outcome)
      : applyValueEdit(header, node, uid, value, outcome)
    if (refused !== undefined) return { ...refused, ...outcome }
  }
  return { ok: true, contents: copy, ...outcome }
}

/** COMPONENTS.COMPOSITION-5: the node with a name and a schema from its header, and a value for each of its attributes. */
function hydrateNode (node: Node, header: ComponentHeader): Node {
  const data: Node['data'] = {}
  for (const attribute of Object.values(header.attributes)) {
    data[attribute.uid] = {
      uid: attribute.uid,
      name: attribute.schema.title,
      type: attribute.type,
      schema: attribute.schema,
      value: node.data[attribute.uid]?.value ?? defaultValueOf(attribute)
    } as Node['data'][string]
  }
  return { uid: node.uid, entryReference: node.entryReference, name: header.name, data } as Node
}

const MAX_ADDED_NODES_PER_SAVE = 200
const MAX_SUBTREE_NODES = 200
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const REFERENCE_PATTERN = /^[\w-]{1,128}$/

interface SubmittedNode {
  uid: string
  entryReference: string
  values: Record<string, unknown>
  slots: Record<string, string[]>
}

interface ContentsPrecheck {
  ok: true
  rootNodeUid: string
  addedComponentUids: string[]
  nodes: Record<string, SubmittedNode>
}

const isRefusal = (value: unknown): value is Refusal => typeof (value as Refusal | undefined)?.ok === 'boolean' && !(value as Refusal).ok

const invalidContents = (detail: string): Refusal => refusal('compositions/invalid-contents', detail)

const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string')

function submittedNodeOf (key: string, sent: unknown, stored: Node | undefined): SubmittedNode | Refusal {
  if (!isObject(sent) || sent.uid !== key) return invalidContents(`${key}: uid does not match its key`)
  if (typeof sent.entryReference !== 'string') return invalidContents(`${key}: has no component`)
  if (stored !== undefined && stored.entryReference !== sent.entryReference) return invalidContents(`${key}: component cannot change`)
  if (stored === undefined && !UUID_PATTERN.test(key)) return invalidContents(`${key}: a new node needs a uuid`)
  if (stored === undefined && !REFERENCE_PATTERN.test(sent.entryReference)) return invalidContents(`${key}: a new node needs a component identifier`)
  const data = isObject(sent.data) ? sent.data : {}
  const values: Record<string, unknown> = {}
  const slots: Record<string, string[]> = {}
  for (const [uid, item] of Object.entries(data)) {
    if (!isObject(item) || !('value' in item)) return invalidContents(`${key}: ${uid} is not an attribute`)
    const isSlot = (stored?.data[uid]?.type ?? item.type) === 'components'
    if (!isSlot) values[uid] = item.value
    else if (isStringList(item.value)) slots[uid] = item.value
    else return invalidContents(`${key}: ${uid} is not a list of nodes`)
  }
  return { uid: key, entryReference: sent.entryReference, values, slots }
}

function submittedNodesOf (storedNodes: Record<string, Node>, sent: Record<string, unknown>): Record<string, SubmittedNode> | Refusal {
  const nodes: Record<string, SubmittedNode> = {}
  for (const [key, item] of Object.entries(sent)) {
    const read = submittedNodeOf(key, item, Object.hasOwn(storedNodes, key) ? storedNodes[key] : undefined)
    if (isRefusal(read)) return read
    nodes[key] = read
  }
  return nodes
}

function treeProblem (rootNodeUid: string, nodes: Record<string, SubmittedNode>): string | undefined {
  const visited = new Set<string>()
  const pending = [rootNodeUid]
  while (pending.length > 0) {
    const uid = pending.pop() as string
    if (!Object.hasOwn(nodes, uid)) return `${uid}: is not a node`
    if (visited.has(uid)) return `${uid}: is held more than once`
    visited.add(uid)
    pending.push(...Object.values(nodes[uid].slots).flat())
  }
  return visited.size === Object.keys(nodes).length ? undefined : 'some nodes are not in the tree'
}

/** COMPONENTS.COMPOSITION-4: the shape of submitted contents, checked before any header is read. */
function precheckSubmittedContents (storedRootUid: string, storedNodes: Record<string, Node>, submitted: unknown): ContentsPrecheck | Refusal {
  if (!isObject(submitted) || !isObject(submitted.nodes)) return invalidContents('contents must hold nodes')
  if (submitted.rootNodeUid !== storedRootUid) return invalidContents('the root cannot change')
  const added = Object.keys(submitted.nodes).filter(uid => !Object.hasOwn(storedNodes, uid))
  if (added.length > MAX_ADDED_NODES_PER_SAVE) return invalidContents(`at most ${MAX_ADDED_NODES_PER_SAVE} nodes can be added at once`)
  const nodes = submittedNodesOf(storedNodes, submitted.nodes)
  if (isRefusal(nodes)) return nodes
  const problem = treeProblem(storedRootUid, nodes)
  if (problem !== undefined) return invalidContents(problem)
  const addedComponentUids = [...new Set(added.map(uid => nodes[uid].entryReference))]
  return { ok: true, rootNodeUid: storedRootUid, addedComponentUids, nodes }
}

interface ContentsEditOutcome extends NodeEditOutcome {
  changedNodeUids: string[]
}

type ContentsEditResult = EditResult & ContentsEditOutcome

const slotsOfNode = (node: Node): Record<string, string[]> =>
  Object.fromEntries(Object.values(node.data).filter(data => data.type === 'components').map(data => [data.uid, data.value as string[]]))

function newNodeOf (sent: SubmittedNode, header: ComponentHeader, outcome: NodeEditOutcome): Node | Refusal {
  const node = newNode(header) as unknown as Node
  node.uid = sent.uid
  const flagged = Object.keys(sent.slots).find(uid => header.attributes[uid]?.type !== 'components')
  if (flagged !== undefined) return refusal('compositions/invalid-contents', `${sent.uid}: ${flagged} is not a slot`)
  for (const attribute of Object.values(header.attributes)) {
    if (attribute.type === 'components') {
      node.data[attribute.uid].value = sent.slots[attribute.uid] ?? []
      continue
    }
    const value = sent.values[attribute.uid]
    if (value === undefined || sameValue(value, defaultValueOf(attribute))) continue
    const checked = checkedValue(header, node, attribute.uid, value)
    if (!checked.ok) return checked
    outcome.addedReferences.push(...checked.added)
    outcome.content = true
    node.data[attribute.uid].value = value as AttributeValue
  }
  return node
}

function existingNodeOf (stored: Node, sent: SubmittedNode, headers: Headers, outcome: NodeEditOutcome): Node | Refusal {
  const node = structuredClone(stored)
  const flagged = Object.keys(sent.slots).find(uid => node.data[uid]?.type !== 'components')
  if (flagged !== undefined) return refusal('compositions/invalid-contents', `${sent.uid}: ${flagged} is not a slot`)
  for (const uid of Object.keys(node.data)) {
    if (node.data[uid].type === 'components') {
      if (sent.slots[uid] !== undefined) node.data[uid].value = sent.slots[uid]
      continue
    }
    if (!(uid in sent.values) || sameValue(stored.data[uid].value, sent.values[uid])) continue
    const header = headers.get(node.entryReference)
    if (header === undefined) return refusal('components/no-such-component', node.entryReference)
    const refused = applyValueEdit(header, node, uid, sent.values[uid], outcome)
    if (refused !== undefined) return refused
  }
  return node
}

function nodesOfSubmission (stored: Contents, checked: ContentsPrecheck, headers: Headers, published: ReadonlySet<string>, outcome: NodeEditOutcome): Record<string, Node> | Refusal {
  const nodes: Record<string, Node> = {}
  for (const sent of Object.values(checked.nodes)) {
    const holds = Object.hasOwn(stored.nodes, sent.uid)
    if (!holds && !published.has(sent.entryReference)) return refusal('compositions/unpublished-component', sent.entryReference)
    const header = headers.get(sent.entryReference)
    if (!holds && header === undefined) return refusal('components/no-such-component', sent.entryReference)
    const built = holds ? existingNodeOf(stored.nodes[sent.uid], sent, headers, outcome) : newNodeOf(sent, header as ComponentHeader, outcome)
    if (isRefusal(built)) return built
    nodes[sent.uid] = built
  }
  return nodes
}

function gainedChildren (stored: Contents, node: Node, slot: string): string[] {
  const before = Object.hasOwn(stored.nodes, node.uid) ? slotsOfNode(stored.nodes[node.uid])[slot] ?? [] : []
  return (node.data[slot].value as string[]).filter(child => !before.includes(child))
}

function slotRefusal (nodes: Record<string, Node>, node: Node, slot: string, headers: Headers): Refusal | undefined {
  const schema = slotSchemaOf(node, slot, headers)
  const children = node.data[slot].value as string[]
  const accepted = schema?.items?.enum ?? []
  for (const child of children) {
    const name = headers.get(nodes[child].entryReference)?.name
    if (accepted.length > 0 && name !== undefined && !accepted.includes(name)) return refusal('compositions/not-accepted', name)
  }
  if (schema?.maxItems !== undefined && children.length > schema.maxItems) return refusal('compositions/slot-full', slot)
  return undefined
}

function gainedSlotRefusal (stored: Contents, nodes: Record<string, Node>, headers: Headers): Refusal | undefined {
  for (const node of Object.values(nodes)) {
    for (const slot of Object.keys(slotsOfNode(node))) {
      if (gainedChildren(stored, node, slot).length === 0) continue
      const refused = slotRefusal(nodes, node, slot, headers)
      if (refused !== undefined) return refused
    }
  }
  return undefined
}

const slotKeysOf = (nodes: Record<string, Node>): Map<string, string> => new Map(
  Object.values(nodes).flatMap(node => Object.entries(slotsOfNode(node)).flatMap(([slot, children]) => children.map((child): [string, string] => [child, JSON.stringify([node.uid, slot])])))
)

function sameStructure (stored: Contents, nodes: Record<string, Node>): boolean {
  const keys = Object.keys(nodes)
  if (keys.length !== Object.keys(stored.nodes).length) return false
  return keys.every(uid => Object.hasOwn(stored.nodes, uid) && sameValue(slotsOfNode(stored.nodes[uid]), slotsOfNode(nodes[uid])))
}

function changedUids (stored: Contents, nodes: Record<string, Node>): string[] {
  const before = slotKeysOf(stored.nodes)
  const after = slotKeysOf(nodes)
  const added = Object.keys(nodes).filter(uid => !Object.hasOwn(stored.nodes, uid))
  const removed = Object.keys(stored.nodes).filter(uid => !Object.hasOwn(nodes, uid))
  const kept = Object.keys(nodes).filter(uid => Object.hasOwn(stored.nodes, uid))
  const changed = kept.filter(uid => !sameValue(stored.nodes[uid].data, nodes[uid].data) || before.get(uid) !== after.get(uid))
  return [...new Set([...added, ...removed, ...changed])].sort()
}

function failure (refused: Refusal, outcome: NodeEditOutcome): ContentsEditResult {
  return { ...refused, ...outcome, changedNodeUids: [] }
}

/** COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-10, COMPONENTS.COMPOSITION-14: the whole-composition diff of prechecked contents against the stored contents. */
function applyCompositionContentsEdit (stored: Contents, checked: ContentsPrecheck, headers: Headers, published: ReadonlySet<string>): ContentsEditResult {
  const outcome: NodeEditOutcome = { content: false, structure: false, addedReferences: [] }
  const nodes = nodesOfSubmission(stored, checked, headers, published, outcome)
  if (isRefusal(nodes)) return failure(nodes, outcome)
  const refused = gainedSlotRefusal(stored, nodes, headers)
  if (refused !== undefined) return failure(refused, outcome)
  outcome.structure = !sameStructure(stored, nodes)
  const contents: Contents = { nodes, rootNodeUid: stored.rootNodeUid }
  return { ok: true, contents, ...outcome, changedNodeUids: changedUids(stored, nodes) }
}

interface SubtreeNodeSnapshot {
  uid: string
  entryReference: string
  data: Record<string, { value: AttributeValue }>
}

interface SubtreeSnapshot {
  version: 1
  rootUid: string
  nodes: Record<string, SubtreeNodeSnapshot>
}

const invalidSubtree = (detail: string): Refusal => refusal('compositions/invalid-subtree', detail)

function publishedHeader (reference: string, headers: Headers, published: ReadonlySet<string>): ComponentHeader | Refusal {
  const header = headers.get(reference)
  if (header === undefined) return refusal('components/no-such-component', reference)
  return published.has(reference) ? header : refusal('compositions/unpublished-component', reference)
}

const isHeader = (value: ComponentHeader | Refusal): value is ComponentHeader => !isRefusal(value)

function sentSlotOf (sent: SubtreeNodeSnapshot, header: ComponentHeader, slot: string): string[] | undefined {
  const value = sent.data?.[slot]?.value
  return header.attributes[slot].type === 'components' && isStringList(value) ? value : undefined
}

function snapshotShapeProblem (snapshot: unknown): string | undefined {
  if (!isObject(snapshot) || snapshot.version !== 1 || typeof snapshot.rootUid !== 'string' || !isObject(snapshot.nodes)) return 'is not a version 1 snapshot'
  if (Object.keys(snapshot.nodes).length > MAX_SUBTREE_NODES) return `holds more than ${MAX_SUBTREE_NODES} nodes`
  const broken = Object.entries(snapshot.nodes).find(([key, node]) => !isObject(node) || node.uid !== key || typeof node.entryReference !== 'string')
  return broken === undefined ? undefined : `${broken[0]}: is not a node`
}

interface ClonedSubtree { root: string, nodes: Record<string, Node> }

function cloneSnapshot (snapshot: SubtreeSnapshot, headers: Headers, published: ReadonlySet<string>): ClonedSubtree | Refusal {
  const fresh = new Map<string, string>()
  const visit = (uid: string): string | Refusal => {
    const sent = Object.hasOwn(snapshot.nodes, uid) ? snapshot.nodes[uid] : undefined
    if (sent === undefined) return invalidSubtree(`${uid}: is not in the snapshot`)
    if (fresh.has(uid)) return invalidSubtree(`${uid}: is held more than once`)
    fresh.set(uid, crypto.randomUUID())
    return fresh.get(uid) as string
  }
  const nodes: Record<string, Node> = {}
  const pending = [snapshot.rootUid]
  const root = visit(snapshot.rootUid)
  if (typeof root !== 'string') return root
  while (pending.length > 0) {
    const uid = pending.pop() as string
    const sent = snapshot.nodes[uid]
    const header = publishedHeader(sent.entryReference, headers, published)
    if (!isHeader(header)) return header
    const built = hydrateNode({ uid: fresh.get(uid) as string, entryReference: header.uid, data: Object.fromEntries(Object.entries(sent.data ?? {}).map(([key, item]) => [key, { value: item?.value }])) } as unknown as Node, header)
    for (const attribute of Object.values(header.attributes).filter(item => item.type === 'components')) {
      const children = sentSlotOf(sent, header, attribute.uid) ?? []
      const mapped: string[] = []
      for (const child of children) {
        const next = visit(child)
        if (typeof next !== 'string') return next
        mapped.push(next)
        pending.push(child)
      }
      built.data[attribute.uid].value = mapped
    }
    nodes[built.uid] = built
  }
  return Object.keys(nodes).length === Object.keys(snapshot.nodes).length ? { root, nodes } : invalidSubtree('some nodes are not in the tree')
}

function clonedSlotRefusal (cloned: ClonedSubtree, headers: Headers): Refusal | undefined {
  for (const node of Object.values(cloned.nodes)) {
    for (const slot of Object.keys(slotsOfNode(node))) {
      const refused = slotRefusal(cloned.nodes, node, slot, headers)
      if (refused !== undefined) return refused
    }
  }
  return undefined
}

function insertCloned (contents: Contents, cloned: ClonedSubtree, parent: string, slot: string, headers: Headers, position?: number): EditResult & { node?: string } {
  const copy = structuredClone(contents)
  const target = targetOf(copy, parent, slot)
  if (!target.ok) return target
  const rootHeader = headers.get(cloned.nodes[cloned.root].entryReference) as ComponentHeader
  const refused = acceptanceRefusal(target.parent, slot, rootHeader, headers, target.slot.value.length)
  if (refused !== undefined) return refused
  Object.assign(copy.nodes, cloned.nodes)
  insertAt(target.slot.value, cloned.root, position)
  return { ok: true, contents: copy, node: cloned.root }
}

/** COMPONENTS.COMPOSITION-21: a subtree pasted into a slot, with fresh UIDs, from a snapshot that is checked end to end. */
function pasteSubtree (
  contents: Contents, parent: string, slot: string, snapshot: unknown, headers: Headers, published: ReadonlySet<string>, position?: number
): EditResult & { node?: string } {
  const problem = snapshotShapeProblem(snapshot)
  if (problem !== undefined) return invalidSubtree(problem)
  const cloned = cloneSnapshot(snapshot as SubtreeSnapshot, headers, published)
  if (isRefusal(cloned)) return cloned
  const refused = clonedSlotRefusal(cloned, headers)
  if (refused !== undefined) return refused
  return insertCloned(contents, cloned, parent, slot, headers, position)
}

interface DuplicateTarget { parent: string, slot: string, position?: number }

function duplicateTargetOf (contents: Contents, node: string, target: Partial<DuplicateTarget> | undefined): DuplicateTarget | Refusal {
  if (target === undefined) {
    const holder = holderOf(contents, node)
    if (holder === undefined) return refusal('compositions/invalid-move', node)
    return { parent: holder.node.uid, slot: holder.slot, position: (slotOf(holder.node, holder.slot) as { value: string[] }).value.indexOf(node) + 1 }
  }
  if (target.parent === undefined || target.slot === undefined) return refusal('compositions/invalid-move', 'parent and slot go together')
  return { parent: target.parent, slot: target.slot, position: target.position }
}

function snapshotOfSubtree (contents: Contents, root: string): SubtreeSnapshot {
  const nodes: Record<string, SubtreeNodeSnapshot> = {}
  for (const uid of subtreeOf(contents, root)) {
    const { entryReference, data } = contents.nodes[uid]
    nodes[uid] = { uid, entryReference, data: Object.fromEntries(Object.entries(data).map(([key, item]) => [key, { value: structuredClone(item.value) }])) }
  }
  return { version: 1, rootUid: root, nodes }
}

/** COMPONENTS.COMPOSITION-21: a deep clone of a node, inserted by default right after it. */
function duplicateNode (
  contents: Contents, node: string, headers: Headers, published: ReadonlySet<string>, target?: Partial<DuplicateTarget>
): EditResult & { node?: string } {
  if (contents.nodes[node] === undefined) return refusal('compositions/no-such-node', node)
  if (node === contents.rootNodeUid) return refusal('compositions/invalid-move', node)
  const destination = duplicateTargetOf(contents, node, target)
  if (isRefusal(destination)) return destination
  const cloned = cloneSnapshot(snapshotOfSubtree(contents, node), headers, published)
  if (isRefusal(cloned)) return cloned
  return insertCloned(contents, cloned, destination.parent, destination.slot, headers, destination.position)
}

export {
  defaultValueOf, addNode, moveNode, removeNode, setValues, applyNodeEdit, sentValues, checkValue, referenceEdit, newNode,
  subtreeOf, CompositionEditError, throwRefusal, hydrateNode, precheckSubmittedContents, applyCompositionContentsEdit, duplicateNode,
  pasteSubtree, snapshotOfSubtree
}
export type { EditResult, ValueEditResult, Refusal, AddedReference, ContentsPrecheck, ContentsEditResult, SubtreeSnapshot, SubtreeNodeSnapshot }
