import type { Diff } from 'deep-diff'
import type { Attribute, AttributeReference, AttributeType, ComponentHeaderReference } from '#lib/script/components/componentHeader/component/types.js'
import type { AttributeValue, ComponentNodeReference } from '#lib/script/components/componentHeader/attribute/types.js'

type IsSerializable = true

type AttributeSchemas = { [A in Attribute as A['type']]: A['schema'] }

type AttributeData<T extends AttributeType = AttributeType,
  isSerializable extends boolean = false,
  V extends AttributeValue<T> = AttributeValue<T>> = {
    uid: AttributeReference,
    name: string,
    type: T,
    value: V
  } & (isSerializable extends true ? { schema?: undefined } : { schema: AttributeSchemas[T] })

type ComponentNodeData<isSerializable extends boolean = false> =
  Record<AttributeReference, AttributeData<AttributeType, isSerializable>>
interface NonSerializedComponentNode {
  uid: ComponentNodeReference,
  /**
   * Which component this node is.
   *
   * Still named `entryReference` while its type is `ComponentHeaderReference`, and deliberately so:
   * this key is **written into stored composition contents**, so renaming it is a migration of every saved
   * composition rather than part of a rename. It moves when the storage it lives in does.
   */
  entryReference: ComponentHeaderReference,
  name: string,
  data: ComponentNodeData
}
interface SerializedComponentNode {
  uid: ComponentNodeReference,
  entryReference: ComponentHeaderReference,
  data: ComponentNodeData<IsSerializable>
}
type ComponentNode<isSerializable extends boolean = false> = isSerializable extends true ? SerializedComponentNode : NonSerializedComponentNode
type ComponentNodes<isSerializable extends boolean = false> = Record<ComponentNodeReference, ComponentNode<isSerializable>>

interface CompositionContents<isSerializable extends boolean = false> {
  nodes: Record<ComponentNodeReference, ComponentNode<isSerializable>>,
  rootNodeUid: ComponentNodeReference
}

type ContentsChange = Array<Diff<CompositionContents<IsSerializable>>>

interface CompositionEntry<isSerializable extends boolean = false> {
  name: string,
  previewURL: string,
  webhookURLs?: string[],
  contents: CompositionContents<isSerializable>,
  history: Array<ContentsChange>,
  future: Array<ContentsChange>,
  lastModified: string
}

export type {
  IsSerializable,
  AttributeReference,
  AttributeData,
  ComponentNodeData,
  ComponentNode,
  ComponentNodes,
  CompositionContents,
  CompositionEntry
}
