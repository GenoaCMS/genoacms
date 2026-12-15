<script lang="ts">
    import type { Snippet } from 'svelte'
    import type { HTMLInputAttributes } from 'svelte/elements'

    interface Props extends HTMLInputAttributes {
      checked?: boolean
      class?: string
      children?: Snippet
    }

    let {
      checked = $bindable(false),
      class: className = '',
      children,
      ...rest
    }: Props = $props()
</script>

<label class="flex items-center cursor-pointer {className}">
    <div class="relative">
        <input type="checkbox" bind:checked class="absolute inset-0 z-10 m-0 h-full w-full cursor-pointer opacity-0" {...rest} />
        <div
            class="pointer-events-none block bg-surface-300-700 w-10 h-6 rounded-full transition-colors duration-200 ease-in-out {checked
              ? 'bg-primary-500'
              : ''}"
        ></div>
        <div
            class="dot pointer-events-none absolute left-1 top-1 bg-surface-50-950 w-4 h-4 rounded-full transition-transform duration-200 ease-in-out {checked
              ? 'transform translate-x-4'
              : ''}"
        ></div>
    </div>
    {#if children}
        <div class="ml-3 text-surface-950-50 font-medium">
            {@render children?.()}
        </div>
    {/if}
</label>
