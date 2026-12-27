<script lang="ts">
  import type { AttributeValue } from '#lib/script/components/componentHeader/attribute/types.js'
  import ComponentNode from './Editor/ComponentNode.svelte'
  import { useEditorState } from '../editorContext.js'
  import { provideStoredReferences } from '../storedReferences.js'
  import { nodeReferencedDocuments } from '../composition.remote.js'

  /**
   * Editing one node of a composition's working copy (COMPONENTS.COMPOSITION-19).
   *
   * Holds no state of its own: every edit is a new immutable working copy handed to the editor
   * state, which keeps the unsaved history. The route keys this component on the node and the
   * state's revision, so undo, redo and a fresh snapshot remount it with the values they restored.
   */
  const { nodeUid }: { nodeUid: string } = $props()

  const editor = useEditorState()
  const node = $derived(editor.workingContents.nodes[nodeUid])

  provideStoredReferences(async () => await nodeReferencedDocuments({
    composition: editor.savedComposition.name,
    nodeUid,
    version: editor.version
  }))

  function updateAttribute (attributeUid: string, value: AttributeValue) {
    const current = editor.workingContents
    const holder = current.nodes[nodeUid]
    const next = {
      ...current,
      nodes: {
        ...current.nodes,
        [nodeUid]: {
          ...holder,
          data: { ...holder.data, [attributeUid]: { ...holder.data[attributeUid], value: $state.snapshot(value) } }
        }
      }
    }
    editor.mutateWorking(next as typeof current, `${nodeUid}:${attributeUid}`)
  }
</script>

<div class="h-full flex flex-col p-4">
  <div class="flex-grow">
    {#if node !== undefined}
      <ComponentNode {node} onupdate={updateAttribute}/>
    {/if}
  </div>
</div>
