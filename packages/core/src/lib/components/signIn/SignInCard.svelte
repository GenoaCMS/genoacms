<script lang="ts">
  import type { Snippet } from 'svelte'
  import Logo from '#lib/components/Logo.svelte'
  import Card from '#lib/components/ui/Card.svelte'

  interface Props {
    title: string
    children: Snippet
  }

  const { title, children }: Props = $props()
</script>

<main class="min-h-full flex justify-center items-center p-4">
  <Card class="w-full max-w-sm shadow-xl p-6 sm:p-8">
    <Logo class="w-56 mx-auto mb-6" />
    <h1 class="h4 text-center mb-6">{title}</h1>
    {@render children()}
  </Card>
</main>
