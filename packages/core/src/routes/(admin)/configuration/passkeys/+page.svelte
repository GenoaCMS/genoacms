<script lang="ts">
  import TopPanel from '#lib/components/TopPanel.svelte'
  import PasskeyList from './PasskeyList.svelte'
  import AddPasskey from './AddPasskey.svelte'
  import SignInAgain from './SignInAgain.svelte'

  const { data } = $props()

  // PASSKEYS.KEY-12
  let adding = $state(false)
  let removing = $state<string | undefined>()
  const busy = $derived(adding || removing !== undefined)
</script>

<TopPanel>
  <h1 class="text-2xl">My passkeys</h1>
</TopPanel>

<div class="p-4 space-y-4 max-w-2xl">
  {#if 'unavailable' in data}
    <p class="text-sm">Passkeys are unavailable right now. Try again later.</p>
  {:else}
    <PasskeyList
      passkeys={data.passkeys}
      removable={data.recent && data.passkeys.length > 1}
      {busy}
      {removing}
      onremoving={(id) => { removing = id }}
    />
    {#if data.recent && data.options}
      <AddPasskey options={data.options} disabled={busy} onbusy={(next) => { adding = next }} />
    {:else}
      <SignInAgain />
    {/if}
  {/if}
</div>
