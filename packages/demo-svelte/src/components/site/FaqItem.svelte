<script lang="ts">
  import { useGenoaNode } from '@genoacms/svelte'
  import { ui } from '@genoacms/demo-support/ui'

  const { question, answer }: { question: string, answer: string } = $props()
  const editable = useGenoaNode()
</script>

<details use:editable class={ui.faq}>
  <summary class={ui.faqQuestion}>{question}</summary>
  <p class={ui.faqAnswer}>{answer}</p>
</details>
