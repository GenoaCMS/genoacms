<script lang="ts">
  import { enhance } from '$app/forms'
  import { Button } from '#lib/components/ui/index.js'
  import { handleSignOut } from './signsOut'
</script>

<p class="text-sm">To change your passkeys, sign in again.</p>
<form method="POST" action="?/signInAgain" use:enhance={() => handleSignOut('Not signed out')}>
  <Button preset="filled" type="submit">Sign in again</Button>
</form>
