<script lang="ts">
  import TopPanel from '#lib/components/TopPanel.svelte'
  import PasskeyList from './PasskeyList.svelte'
  import AddPasskey from './AddPasskey.svelte'
  import SignInAgain from './SignInAgain.svelte'

  const { data } = $props()
</script>

<TopPanel>
  <h1 class="text-2xl">My passkeys</h1>
</TopPanel>

<div class="p-4 space-y-4 max-w-xl">
  {#if 'unavailable' in data}
    <p class="text-sm">Passkeys are unavailable right now. Try again later.</p>
  {:else}
    <PasskeyList passkeys={data.passkeys} removable={data.recent && data.passkeys.length > 1} />
    {#if data.recent}
      <AddPasskey />
    {:else}
      <SignInAgain />
    {/if}
  {/if}
</div>
