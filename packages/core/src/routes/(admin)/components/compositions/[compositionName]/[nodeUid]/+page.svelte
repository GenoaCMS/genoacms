<script lang="ts">
  import NodeEditor from './NodeEditor.svelte'
  import { useEditorState } from '../editorContext.js'

  const editor = useEditorState()
</script>

<!--
  Keyed on the active node and the editor's revision (COMPONENTS.COMPOSITION-19): undo, redo and a fresh snapshot
  replace the values the editors were mounted with, and typing never touches the revision, so
  focus survives it.
-->
{#key `${editor.activeNodeUid}:${editor.revision}`}
  <NodeEditor nodeUid={editor.activeNodeUid} />
{/key}
