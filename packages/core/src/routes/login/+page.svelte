<script lang="ts">
  import type { LoginPage } from '#lib/script/auth/loginPage.server.js'
  import type { SignInFailure } from '#lib/script/auth/providers.server.js'
  import FirstScreen from './FirstScreen.svelte'
  import NextStep from './NextStep.svelte'
  import { MESSAGES, OTHER_WAYS } from './messages'

  interface Props {
    data: { page: LoginPage }
    form: { reason: SignInFailure, kept: Record<string, string> } | null
  }

  const { data, form }: Props = $props()

  const unavailable = $derived(data.page.kind === 'unavailable' || (data.page.kind === 'first-screen' && data.page.entries.length === 0))
  // AUTHN-15
  const failure = $derived(unavailable ? 'sign-in-unavailable' : form?.reason)
  const suggestsOthers = $derived(
    failure === 'invalid-credentials' && data.page.kind === 'first-screen' && data.page.entries.length > 1
  )
  const kept = $derived(form?.kept ?? {})
</script>

<div class="container mx-auto w-full h-full flex flex-col justify-center items-center">
  <div class="flex mt-0 justify-center px-5">
    <div class="m-auto w-auto max-w-[40rem]">
      <img src="/genoacms-narrow.png" alt="GenoaCMS logo" />
    </div>
  </div>
  <div class="w-full md:w-2/3 xl:w-1/3 p-5">
    {#if failure !== undefined}
      <div class="card preset-tonal-error p-3 mb-3" role="alert">
        <p>{MESSAGES[failure]}</p>
        {#if suggestsOthers}
          <p>{OTHER_WAYS}</p>
        {/if}
      </div>
    {/if}
    {#if !unavailable && data.page.kind === 'first-screen'}
      <FirstScreen entries={data.page.entries} named={data.page.named} {kept} />
    {:else if data.page.kind === 'next-step'}
      <NextStep options={data.page.options} open={data.page.open} pending={data.page.pending} {kept} />
    {/if}
  </div>
</div>
