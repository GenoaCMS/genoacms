<script lang="ts">
  import { page } from '$app/state'
  import TopPanel from '#lib/components/TopPanel.svelte'
  import CardLink from '#lib/components/CardLink.svelte'
  import HubGrid from '#lib/components/HubGrid.svelte'
  import PermissionGate from '#lib/components/PermissionGate.svelte'
  import type { PermissionDemand } from '#lib/script/authorization/gate.js'

  /**
   * The sections, each gated on the permission that makes it useful.
   *
   * They are governed by different permissions, so this is not one door: a key administrator holds
   * nothing over roles, and offering them a card that leads only to a refusal is exactly the
   * dishonesty these gates exist to remove.
   */
  const sections = [
    { href: '/configuration/iam', icon: 'person-badge', text: 'Roles and access', permission: { anyOf: ['config:roles:manage', 'config:users:manage'] } },
    { href: '/configuration/keys', icon: 'key', text: 'Signing keys', permission: 'config:keys:manage' },
    { href: '/configuration/security', icon: 'shield-lock', text: 'Security policy', permission: 'config:security:manage' },
    { href: '/configuration/webhooks', icon: 'broadcast', text: 'Webhooks', permission: 'config:webhooks:manage' }
  ] satisfies Array<{ href: string, icon: string, text: string, permission: PermissionDemand }>

  // PASSKEYS.KEY-12
  const hasOwnPasskeys = $derived(page.data.user?.provider === 'passkey')
</script>

<div class="h-full flex flex-col">
    <TopPanel>
        <h1 class="text-2xl">
            Configuration
        </h1>
    </TopPanel>

    <HubGrid>
        {#each sections as section (section.href)}
            <PermissionGate permission={section.permission}>
                <CardLink href={section.href} icon={section.icon} text={section.text} />
            </PermissionGate>
        {/each}
        {#if hasOwnPasskeys}
            <CardLink href="/configuration/passkeys" icon="fingerprint" text="My passkeys" />
        {/if}
    </HubGrid>

</div>
