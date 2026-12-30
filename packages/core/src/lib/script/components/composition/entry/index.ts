import type {
  Attribute,
  AttributeType,
  ComponentHeader,
  ComponentsAttributeType,
  ComponentHeaderReference
} from '#lib/script/components/componentHeader/component/types.js'
import { getComponentHeader } from '#lib/script/components/componentHeader/io.server.js'
import { NoSuchComponentError } from '../../editor/errors'
import { getPublishedComponent } from '#lib/script/components/publication/io.server.js'
import { defaultValueOf, newNode, throwRefusal, CompositionEditError } from '../edits'
import { misfitOf } from '../fit'
import type { PublishedComponent } from '#lib/script/components/publication/types.js'
import type {
  AttributeData,
  AttributeReference,
  ComponentNode,
  ComponentNodeData,
  ComponentNodes,
  IsSerializable,
  CompositionContents,
  CompositionEntry
} from './types'
import { recordChange, undo, redo } from '#lib/script/undoRedo/index.js'
import type { UndoRedoAdjunct } from '#lib/script/undoRedo/types.js'
import { duplicateObject, readingOnceEach, settle, settledValue } from '#lib/script/utils.js'

type ComponentHeaderReader = (reference: ComponentHeaderReference) => Promise<ComponentHeader | null>

const generateAttributeData = async (attribute: Attribute): Promise<AttributeData> => {
  return {
    uid: attribute.uid,
    name: attribute.schema.title,
    type: attribute.type,
    schema: attribute.schema,
    value: defaultValueOf(attribute)
  }
}

const componentSchemaToNode = async (entry: ComponentHeader): Promise<ComponentNode> => {
  const dataPromises: Array<Promise<AttributeData>> = []
  const data: Record<AttributeReference, AttributeData> = {}
  for (const attribute of Object.values(entry.attributes)) {
    dataPromises.push(generateAttributeData(attribute))
  }
  for (const attributeData of await Promise.all(dataPromises)) {
    data[attributeData.uid] = attributeData
  }
  return {
    uid: crypto.randomUUID(),
    name: entry.name,
    entryReference: entry.uid,
    data
  }
}

// COMPONENTS.COMPOSITION-25
const requireRootToFit = (root: ComponentHeader, publication: PublishedComponent): void => {
  if (root.type !== 'dynamic') return
  const misfit = misfitOf([{ component: root }], new Map([[root.uid, publication]]))
  if (misfit !== undefined) throwRefusal(misfit)
}

/** COMPONENTS.COMPOSITION-2: the entry of a new composition, whose one root node is of a stored, published component. */
const createCompositionEntry = async (values: {
  name: string,
  componentUID: ComponentHeaderReference
}): Promise<CompositionEntry<IsSerializable>> => {
  const [component, publication] = await Promise.all([
    getComponentHeader(values.componentUID),
    settle(getPublishedComponent(values.componentUID))
  ])
  // COMPONENTS.D-14
  const published = component === null ? null : settledValue(publication)
  if (component === null || published === null) {
    throw new CompositionEditError('compositions/unpublished-component', `compositions/unpublished-component: ${values.componentUID}`)
  }
  requireRootToFit(component, published)
  const root = newNode(component)

  return {
    name: values.name,
    previewURL: '',
    contents: { nodes: { [root.uid]: root }, rootNodeUid: root.uid },
    history: [],
    future: [],
    lastModified: new Date().toISOString()
  }
}

/**
 * A composition's editing history, in the shape the generic operations work on.
 *
 * A `CompositionEntry` still stores its `history` and `future` inline, alongside fields that are not
 * versioned — its name, its preview URL, when it was last modified. So an adjunct is *presented*
 * from those fields and the result written back, rather than the composition being stored as one. Moving
 * compositions to a sidecar the way components are stored is a storage migration and is not this change.
 *
 * The write-back is not optional: `future` is cleared by reassignment, so relying on the operations
 * to edit the composition in place would silently miss it.
 */
const historyOf = (composition: CompositionEntry<boolean>): UndoRedoAdjunct<CompositionContents<boolean>> => ({
  history: composition.history,
  future: composition.future
})

const withHistory = (
  composition: CompositionEntry<boolean>,
  adjunct: UndoRedoAdjunct<CompositionContents<boolean>>
) => {
  composition.history = adjunct.history
  composition.future = adjunct.future
  return composition
}

const pushCompositionEntryState = (oldContents: CompositionContents<boolean>, composition: CompositionEntry<boolean>) =>
  withHistory(composition, recordChange(composition.contents, historyOf(composition), oldContents))

const undoCompositionEntryState = (composition: CompositionEntry<boolean>) =>
  withHistory(composition, undo(composition.contents, historyOf(composition)))

const redoCompositionEntryState = (composition: CompositionEntry<boolean>) =>
  withHistory(composition, redo(composition.contents, historyOf(composition)))

/** AGENT.TOOL-16: swaps in edited contents and records the one step from the contents it replaces. */
const recordCompositionEdit = (composition: CompositionEntry<boolean>, contents: CompositionContents<boolean>) => {
  const before: CompositionContents<boolean> = duplicateObject(composition.contents)
  composition.contents = contents
  return pushCompositionEntryState(before, composition)
}

const updateComponentNode = (composition: CompositionEntry<IsSerializable>, updaterComponent: ComponentNode<IsSerializable>) => {
  const node = composition.contents.nodes[updaterComponent.uid]
  if (!node) throw new Error('no-node')
  const oldContents: CompositionContents<IsSerializable> = duplicateObject(composition.contents)
  composition.contents.nodes[updaterComponent.uid] = updaterComponent
  composition = pushCompositionEntryState(oldContents, composition)
  return composition
}

const isAttributeDataComponentsType = (attribute: AttributeData<AttributeType, IsSerializable>):
  attribute is AttributeData<ComponentsAttributeType, IsSerializable> => attribute.type === 'components'

const addChildNodeToNodeInComposition = (composition: CompositionEntry<IsSerializable>, node: ComponentNode<IsSerializable>,
  attributeUID: AttributeReference, childNode: ComponentNode<IsSerializable>) => {
  const oldContents: CompositionContents<IsSerializable> = duplicateObject(composition.contents)
  composition.contents.nodes[childNode.uid] = childNode
  console.log(node) // TODO: when manipulating node, that had recent change in component entry, change its not reflected in composition
  // Reproduction: create composition with component A, add attribute to component A, add child to component A's new attribute
  const attribute = node.data[attributeUID]
  if (!isAttributeDataComponentsType(attribute)) throw new Error('invalid-attribute-type')
  attribute.value.push(childNode.uid)
  composition = pushCompositionEntryState(oldContents, composition)
  return composition
}

const serializeComponentNodeData = (nodeData: ComponentNodeData<boolean>): ComponentNodeData<IsSerializable> => {
  const serializableData: ComponentNodeData<IsSerializable> = {}
  for (const [uid, data] of Object.entries(nodeData)) {
    serializableData[uid] = {
      uid: data.uid,
      name: data.name,
      type: data.type,
      value: data.value
    }
  }
  return serializableData
}

const serializeComponentNode = (node: ComponentNode<boolean>): ComponentNode<IsSerializable> => {
  return {
    uid: node.uid,
    entryReference: node.entryReference,
    data: serializeComponentNodeData(node.data)
  }
}

const serializeCompositionContents = (contents: CompositionContents<boolean>): CompositionContents<IsSerializable> => {
  const serializableNodes: ComponentNodes<IsSerializable> = {}
  for (const [uid, node] of Object.entries(contents.nodes)) {
    serializableNodes[uid] = serializeComponentNode(node)
  }
  return {
    nodes: serializableNodes,
    rootNodeUid: contents.rootNodeUid
  }
}
const serializeCompositionEntry = (composition: CompositionEntry<boolean>): CompositionEntry<IsSerializable> => {
  return {
    ...composition,
    contents: serializeCompositionContents(composition.contents)
  }
}

const deserializeAttributeData = async (
  data: AttributeData<AttributeType, IsSerializable> | undefined,
  attribute: Attribute): Promise<AttributeData> => {
  if (!data) {
    return await generateAttributeData(attribute)
  }
  return {
    uid: data.uid,
    name: attribute.schema.title,
    type: data.type,
    schema: attribute.schema,
    value: data.value
  }
}

const deserializeComponentNodeData = async (nodeData: ComponentNodeData<IsSerializable>,
  componentHeader: ComponentHeader): Promise<ComponentNodeData> => {
  const deserializedDataPromises: Array<Promise<AttributeData>> = []
  const deserializedData: ComponentNodeData = {}
  for (const [uid, attribute] of Object.entries(componentHeader.attributes)) {
    deserializedDataPromises.push(deserializeAttributeData(nodeData[uid], attribute))
  }
  for (const attributeData of await Promise.all(deserializedDataPromises)) {
    deserializedData[attributeData.uid] = attributeData
  }
  return deserializedData
}

const deserializeComponentNode = async (
  node: ComponentNode<IsSerializable>,
  readHeader: ComponentHeaderReader = getComponentHeader
): Promise<ComponentNode> => {
  const componentHeader = await readHeader(node.entryReference)
  if (!componentHeader) throw new NoSuchComponentError(node.entryReference, `components/no-such-component: ${node.entryReference} does not exist.`) // COMPONENTS.COMPOSITION-3

  return {
    ...node,
    name: componentHeader.name,
    data: await deserializeComponentNodeData(node.data, componentHeader)
  }
}

const deserializeCompositionContents = async (
  contents: CompositionContents<IsSerializable>,
  readHeader: ComponentHeaderReader
): Promise<CompositionContents> => {
  const deserializedNodePromises: Array<Promise<ComponentNode>> = []
  const deserializedNodes: ComponentNodes = {}
  for (const node of Object.values(contents.nodes)) {
    deserializedNodePromises.push(deserializeComponentNode(node, readHeader))
  }
  for (const node of await Promise.all(deserializedNodePromises)) {
    deserializedNodes[node.uid] = node
  }
  return {
    nodes: deserializedNodes,
    rootNodeUid: contents.rootNodeUid
  }
}

const deserializeCompositionEntry = async (
  composition: CompositionEntry<IsSerializable>,
  readHeader: ComponentHeaderReader = readingOnceEach(getComponentHeader)
): Promise<CompositionEntry> => {
  return {
    ...composition,
    contents: await deserializeCompositionContents(composition.contents, readHeader)
  }
}

export type { ComponentHeaderReader }

export {
  componentSchemaToNode,
  createCompositionEntry,
  recordCompositionEdit,
  updateComponentNode,
  addChildNodeToNodeInComposition,
  undoCompositionEntryState,
  redoCompositionEntryState,
  serializeComponentNode,
  serializeCompositionEntry,
  deserializeComponentNode,
  deserializeCompositionEntry
}
