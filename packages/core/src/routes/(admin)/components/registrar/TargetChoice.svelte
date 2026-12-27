<script lang="ts">
  import { Label } from '#lib/components/ui/index.js'

  // COMPONENTS.CATALOG-6, COMPONENTS.CODE-7
  let { platforms, value = $bindable() }: { platforms: readonly string[], value: string[] } = $props()

  const toggle = (platform: string) => {
    value = value.includes(platform) ? value.filter(chosen => chosen !== platform) : [...value, platform]
  }
</script>

<fieldset class="space-y-2">
  <legend class="text-sm mb-1">Targets</legend>
  {#each platforms as platform (platform)}
    <Label class="flex gap-3 items-center p-3 rounded border border-surface-500/40 cursor-pointer hover:border-primary-500 transition-colors">
      <input
        type="checkbox"
        value={platform}
        required={value.length === 0}
        checked={value.includes(platform)}
        onchange={() => { toggle(platform) }}
      />
      <span class="font-medium">{platform}</span>
    </Label>
  {/each}
</fieldset>
