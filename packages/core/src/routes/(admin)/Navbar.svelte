<script lang="ts">
  import { page as appPage } from '$app/state'
  import { Navigation } from '@skeletonlabs/skeleton-svelte'
  import Logout from '#lib/components/Logout.svelte'
  import NavbarItem from './NavbarItem.svelte'
  import { DarkMode } from '#lib/components/ui/index.js'
  import { offeredPages } from './pages'

  const offered = $derived(offeredPages(appPage.data.grants ?? [], appPage.data.user))
</script>

<Navigation layout="rail" class="h-full">
  <Navigation.Content>
    <Navigation.Menu>
      {#each offered as page (page.route)}
        <NavbarItem {...page} />
      {/each}
    </Navigation.Menu>
  </Navigation.Content>
  <Navigation.Footer class="flex flex-col items-center gap-3 pt-3 border-t border-surface-200-800">
    <DarkMode />
    <Logout />
  </Navigation.Footer>
</Navigation>
