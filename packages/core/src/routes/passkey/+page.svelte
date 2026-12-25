<script lang="ts">
  import { onMount } from 'svelte'
  import { canCreatePasskey } from '#lib/script/auth/webauthn.js'
  import type { SetupPage } from '#lib/script/passkeys/setup.server.js'
  import { NEEDS_JAVASCRIPT, type SetupProblem } from '#lib/components/passkey/messages.js'
  import Problem from '#lib/components/passkey/Problem.svelte'
  import SignInCard from '#lib/components/signIn/SignInCard.svelte'
  import { openLink } from './openLink'
  import SetupForm from './SetupForm.svelte'

  type OpenPage = Extract<SetupPage, { kind: 'open' }>

  type View =
    | { kind: 'unstarted' }
    | { kind: 'loading' }
    | { kind: 'problem', problem: SetupProblem }
    | (OpenPage & { token: string })

  let view = $state.raw<View>({ kind: 'unstarted' })
  let current = ''

  // PASSKEYS.KEY-8
  function viewOf (opened: SetupPage, token: string): View {
    if (opened.kind !== 'open') return { kind: 'problem', problem: opened.kind }
    if (!canCreatePasskey()) return { kind: 'problem', problem: 'unsupported' }
    return { ...opened, token }
  }

  async function start () {
    const token = location.hash.slice(1)
    current = token
    view = { kind: 'loading' }
    const opened = await openLink(token)
    if (current === token) view = viewOf(opened, token)
  }

  function expire (token: string) {
    if (current === token) view = { kind: 'problem', problem: 'invalid-link' }
  }

  onMount(() => { start() })
</script>

<svelte:window onhashchange={start} />

<SignInCard title="Set up a passkey">
  <noscript><p>{NEEDS_JAVASCRIPT}</p></noscript>
  {#if view.kind === 'loading'}
    <p class="text-sm text-center text-surface-600-400" role="status">Checking the link…</p>
  {:else if view.kind === 'problem'}
    <Problem problem={view.problem} />
  {:else if view.kind === 'open'}
    {#key view.token}
      <SetupForm token={view.token} person={view.person} options={view.options} onexpired={expire} />
    {/key}
  {/if}
</SignInCard>
