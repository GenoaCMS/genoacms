<script lang="ts">
  import type { ComponentNode } from '#lib/script/components/composition/entry/types.js'
  import type { AttributeValue } from '#lib/script/components/componentHeader/attribute/types.js'
  import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'
  import Attribute from './Attribute.svelte'
  import AttributeTypeIcon from '#lib/components/components/AttributeTypeIcon.svelte'
  import { Button, } from '#lib/components/ui/index.js'
  import { useEditorState } from '../../editorContext.js'

  interface Props {
    node: ComponentNode,
    onupdate: (uid: string, val: AttributeValue) => void
  }
  const { node, onupdate }: Props = $props()
  const editor = useEditorState()
  const componentHeader: ComponentHeader | undefined = $derived(editor.componentSchemas[node.entryReference])
  const componentHeaderURL = $derived(componentHeader?.type === 'dynamic' ? `/components/editor/${componentHeader.uid}` : `/components/registrar/${node.entryReference}`)
</script>

<div>
  <div class="flex flex-wrap gap-2 items-center py-3">
    <div class="me-3">
      <AttributeTypeIcon type="components" />
    </div>
    <h3 class="min-w-0 truncate text-2xl font-bold">
      {node.name}
    </h3>
    <span class="text-sm opacity-70">
      #{node.uid.substring(0, 5)}
    </span>
  <div class="ms-auto">
    <Button preset="outlined" class="cursor-pointer" href={componentHeaderURL} target="_blank">
      Go to component
    </Button>
  </div>
  </div>
  {#if componentHeader === undefined}
    <p class="p-3 text-warning-800-200" role="alert">The component {node.name} is not available to this editor.</p>
  {:else}
    <div>
      {#each componentHeader.attributeOrder as attributeUid (attributeUid)}
        {@const attribute = node.data[attributeUid]}
        {#if attribute !== undefined}
          <Attribute {attribute} {onupdate}/>
        {/if}
      {/each}
    </div>
  {/if}
</div>
