<script lang="ts">
  import TopPanel from '#lib/components/TopPanel.svelte'
  import Composition from './Composition.svelte'
  import Grid from '#lib/components/Grid.svelte'
  import CreateComposition from './CreateComposition.svelte'
  import PermissionGate from '#lib/components/PermissionGate.svelte'
  import SelectableCard from '#lib/components/selection/SelectableCard.svelte'
  import SelectionToggle from '#lib/components/selection/SelectionToggle.svelte'
  import DeleteSelected from '#lib/components/selection/DeleteSelected.svelte'
  import { NamedSelection } from '#lib/script/selection/NamedSelection.svelte.js'

  const { data } = $props()

  const selection = new NamedSelection()
  // A composition is addressed by its name, so id and name are the same value here.
  const entries = $derived(data.compositions.map((name: string) => ({ id: name, name })))
</script>

<TopPanel>
    <h1 class="text-2xl">
        Compositions
    </h1>
    {#snippet right()}
        <PermissionGate permission="compositions:delete">
            <DeleteSelected {selection} action="?/deleteSelected" noun="composition" />
        </PermissionGate>
        <SelectionToggle {selection} {entries} />
        <!-- Creating a composition writes its structure. -->
        <PermissionGate permission="compositions:structure_edit">
            <CreateComposition components={data.composableComponents}/>
        </PermissionGate>
    {/snippet}
</TopPanel>

<Grid>
    {#each data.compositions as name (name)}
        <SelectableCard {selection} entry={{ id: name, name }}>
            <Composition {name}/>
        </SelectableCard>
    {/each}
</Grid>
