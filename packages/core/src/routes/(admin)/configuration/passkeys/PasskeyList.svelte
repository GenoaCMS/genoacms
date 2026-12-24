<script lang="ts">
  import { Card } from '#lib/components/ui/index.js'
  import RemovePasskey from './RemovePasskey.svelte'
  import type { OwnPasskeys } from '#lib/script/passkeys/own.server.js'

  interface Props {
    passkeys: OwnPasskeys['passkeys']
    removable: boolean
    busy: boolean
    /** The id of the passkey that is being removed. */
    removing: string | undefined
    onremoving: (id: string | undefined) => void
  }
  const { passkeys, removable, busy, removing, onremoving }: Props = $props()

  const listId = $props.id()

  const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10)
</script>

<ul class="space-y-3">
  {#each passkeys as passkey (passkey.id)}
    {@const nameId = `${listId}-${passkey.id}`}
    <li>
      <Card class="flex items-center justify-between gap-3">
        <div class="min-w-0">
          <p id={nameId} class="font-medium break-all">{passkey.name}</p>
          <p class="text-xs opacity-70">added {dayOf(passkey.addedAt)}</p>
        </div>
        {#if removable}
          <RemovePasskey
            id={passkey.id}
            name={passkey.name}
            describedBy={nameId}
            disabled={busy}
            removing={removing === passkey.id}
            {onremoving}
          />
        {/if}
      </Card>
    </li>
  {/each}
</ul>
