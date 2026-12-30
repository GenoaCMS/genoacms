<script lang="ts">
  import TopPanel from '#lib/components/TopPanel.svelte'
  import CardLink from '#lib/components/CardLink.svelte'
  import HubGrid from '#lib/components/HubGrid.svelte'
</script>

<div class="h-full flex flex-col">
    <TopPanel>
        <h1 class="text-2xl">
            Components
        </h1>
    </TopPanel>

    <!-- In the order the work is done: a component is registered, then coded, then built into
         a composition. -->
    <HubGrid>
        <CardLink href="/components/registrar" icon="boxes" text="Component registrar" />
        <CardLink href="/components/editor" icon="code-square" text="Component editor" />
        <CardLink href="/components/compositions" icon="grid-1x2" text="Build compositions" />
    </HubGrid>

</div>
