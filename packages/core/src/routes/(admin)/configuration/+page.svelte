<script lang="ts">
  import TopPanel from '#lib/components/TopPanel.svelte'
  import CardLink from '#lib/components/CardLink.svelte'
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
    { href: '/configuration/iam', icon: 'person-badge', text: 'Roles and access', permission: { anyOf: ['config:roles:manage', 'config:users:manage'] }, align: 'md:m-0 md:ms-auto' },
    { href: '/configuration/keys', icon: 'key', text: 'Signing keys', permission: 'config:keys:manage', align: '' },
    { href: '/configuration/security', icon: 'shield-lock', text: 'Security policy', permission: 'config:security:manage', align: 'md:m-0 md:me-auto' },
    { href: '/configuration/webhooks', icon: 'broadcast', text: 'Webhooks', permission: 'config:webhooks:manage', align: '' }
  ] satisfies Array<{ href: string, icon: string, text: string, permission: PermissionDemand, align: string }>
</script>

<div class="h-full flex flex-col">
    <TopPanel>
        <h1 class="text-2xl">
            Configuration
        </h1>
    </TopPanel>

    <div class="grid grid-cols-2 md:grid-cols-3 gap-4 md:gap-10 p-4 md:p-5 md:h-full content-start md:content-center">
        {#each sections as section (section.href)}
            <PermissionGate permission={section.permission}>
                <div class="aspect-square m-auto {section.align} w-full 2xl:w-1/2">
                    <CardLink href={section.href} icon={section.icon} text={section.text} />
                </div>
            </PermissionGate>
        {/each}
    </div>

</div>
