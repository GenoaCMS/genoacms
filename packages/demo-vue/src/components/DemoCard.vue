<script setup lang="ts">
import { useGenoaNode } from '@genoacms/vue'
import { ui } from '@genoacms/demo-support/ui'
/** Two text values, so a wrapper putting them in the wrong props is visible on screen. */
defineProps<{ title: string, body: string }>()
const editable = useGenoaNode()
</script>

<template>
  <article v-bind="editable" :class="ui.demoCard">
    <h3 :class="ui.demoCardTitle">{{ title }}</h3>
    <p :class="ui.demoCardBody">{{ body }}</p>
  </article>
</template>
