<script setup lang="ts">
import { useGenoaNode } from '@genoacms/vue'
import { ui } from '@genoacms/demo-support/ui'

defineProps<{ question: string, answer: string }>()
const editable = useGenoaNode()
</script>

<template>
  <details v-bind="editable" :class="ui.faq">
    <summary :class="ui.faqQuestion">{{ question }}</summary>
    <p :class="ui.faqAnswer">{{ answer }}</p>
  </details>
</template>
