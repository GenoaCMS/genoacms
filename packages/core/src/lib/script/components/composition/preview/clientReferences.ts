import type { ComponentNode } from '#lib/script/components/composition/entry/types.js'
import type { LinkAttributeValue } from '#lib/script/components/componentHeader/attribute/types.js'

const resourceKey = ({ bucket, name }: { bucket: string, name: string }): string => JSON.stringify([bucket, name])

/** COMPONENTS.PREVIEW-1: the internal compositions a node's links name. */
function compositionsLinkedBy (node: ComponentNode<boolean>): string[] {
  return Object.values(node.data)
    .filter(data => data.type === 'link')
    .flatMap(data => data.value as LinkAttributeValue[])
    .flatMap(link => !link.isExternal && link.compositionName ? [link.compositionName] : [])
}

export { resourceKey, compositionsLinkedBy }
