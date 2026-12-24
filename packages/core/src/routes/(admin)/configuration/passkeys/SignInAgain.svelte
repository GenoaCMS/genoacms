<script lang="ts">
  import { enhance } from '$app/forms'
  import { Button, Card } from '#lib/components/ui/index.js'
  import { handleSignOut } from './signsOut'
</script>

<Card class="flex flex-wrap items-center justify-between gap-3">
  <p class="text-sm">To change your passkeys, sign in again.</p>
  <form method="POST" action="?/signInAgain" use:enhance={() => handleSignOut('Not signed out')}>
    <Button preset="filled" type="submit">Sign in again</Button>
  </form>
</Card>
