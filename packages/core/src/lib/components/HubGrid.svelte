<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { HTMLAttributes } from 'svelte/elements'

  interface Props extends HTMLAttributes<HTMLDivElement> {
    children?: Snippet
  }
  const { children, class: className = '', ...restProps }: Props = $props()
</script>

<div
  class="flex flex-wrap justify-center content-start md:content-center gap-4 md:gap-10 p-4 md:p-5 md:h-full [&>*]:h-auto! [&>*]:w-[calc(50%-0.5rem)] [&>*]:md:w-56 [&>*]:lg:w-64 {className}"
  {...restProps}
>
  {@render children?.()}
</div>
