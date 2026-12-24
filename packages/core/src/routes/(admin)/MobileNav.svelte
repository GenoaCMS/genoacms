<script lang="ts">
  import { page as appPage } from '$app/state'
  import { offeredPages } from './pages'
  import { Navigation } from '@skeletonlabs/skeleton-svelte'
  import MobileNavItem from './MobileNavItem.svelte'

  const offered = $derived(offeredPages(appPage.data.grants ?? [], appPage.data.user))
</script>

<Navigation layout="bar" data-mobile-nav class="shrink-0 md:hidden min-h-(--mobile-nav-height) px-1 border-t border-surface-200-800">
  <Navigation.Menu class="gap-0">
    {#each offered as page (page.route)}
      <MobileNavItem {...page} />
    {/each}
  </Navigation.Menu>
</Navigation>
