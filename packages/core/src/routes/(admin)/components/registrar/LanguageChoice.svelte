<script lang="ts">
  import { Label } from '#lib/components/ui/index.js'

  // COMPONENTS.CODE-6, COMPONENTS.D-46
  let { languages, value = $bindable() }: { languages: readonly string[], value: string | undefined } = $props()
</script>

<fieldset class="space-y-2">
  <legend class="text-sm mb-1">Language</legend>
  {#each languages as language (language)}
    <Label class="flex gap-3 items-center p-3 rounded border border-surface-500/40 cursor-pointer hover:border-primary-500 transition-colors">
      <input
        type="radio"
        name="componentLanguage"
        value={language}
        required
        checked={value === language}
        onchange={() => { value = language }}
      />
      <span class="font-medium">{language}</span>
    </Label>
  {/each}
</fieldset>
