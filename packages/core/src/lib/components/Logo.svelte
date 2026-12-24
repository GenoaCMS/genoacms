<script lang="ts">
  interface Props {
    class?: string
  }

  const { class: className = '' }: Props = $props()
</script>

<img src="/genoacms-narrow.png" alt="GenoaCMS logo" class="dark:invert {className}" />
