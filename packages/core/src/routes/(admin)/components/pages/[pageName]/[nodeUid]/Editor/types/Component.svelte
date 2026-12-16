<script lang="ts">
    import CardLink from '#lib/components/CardLink.svelte'
    import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'

    interface Props {
      schema: ComponentHeader
      onpick: (schema: ComponentHeader) => void
    }
    const { schema, onpick }: Props = $props()
</script>

<CardLink type="button" icon="box" text={schema.name} class="w-full" onclick={() => { onpick(schema) }}/>
