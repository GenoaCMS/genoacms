<script lang="ts">
  import type { LoginPage } from '#lib/script/auth/loginPage.server.js'
  import type { SignInFailure } from '#lib/script/auth/providers.server.js'
  import SignInCard from '#lib/components/signIn/SignInCard.svelte'
  import FirstScreen from './FirstScreen.svelte'
  import NextStep from './NextStep.svelte'
  import { MESSAGES, OTHER_WAYS } from './messages'

  interface Props {
    data: { page: LoginPage }
    form: { reason: SignInFailure, kept: Record<string, string> } | null
  }

  const { data, form }: Props = $props()

  const unavailable = $derived(data.page.kind === 'unavailable' || (data.page.kind === 'first-screen' && data.page.entries.length === 0))
  // CONTRACT.SIGNIN-15
  const failure = $derived(unavailable ? 'sign-in-unavailable' : form?.reason)
  const suggestsOthers = $derived(
    failure === 'invalid-credentials' && data.page.kind === 'first-screen' && data.page.entries.length > 1
  )
  const kept = $derived(form?.kept ?? {})
</script>

{#snippet notice()}
  {#if failure !== undefined}
    <div class="card preset-tonal-error text-sm p-3 mb-6 last:mb-0" role="alert">
      <p>{MESSAGES[failure]}</p>
      {#if suggestsOthers}
        <p>{OTHER_WAYS}</p>
      {/if}
    </div>
  {/if}
{/snippet}

<SignInCard title="Sign in">
  {#if !unavailable && data.page.kind === 'first-screen'}
    <FirstScreen entries={data.page.entries} named={data.page.named} {kept} {notice} />
  {:else}
    {@render notice()}
  {/if}
  {#if data.page.kind === 'next-step'}
    <NextStep options={data.page.options} open={data.page.open} pending={data.page.pending} {kept} />
  {/if}
</SignInCard>
