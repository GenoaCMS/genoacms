<script setup lang="ts">
import { useGenoaNode } from '@genoacms/vue'
import { ui } from '@genoacms/demo-support/ui'

defineProps<{ tag: string, title: string, body: string }>()
const editable = useGenoaNode()
</script>

<template>
  <article v-bind="editable" :class="ui.feature">
    <span v-if="tag !== ''" :class="ui.featureTag">{{ tag }}</span>
    <h3 :class="ui.featureTitle">{{ title }}</h3>
    <p :class="ui.featureBody">{{ body }}</p>
  </article>
</template>
