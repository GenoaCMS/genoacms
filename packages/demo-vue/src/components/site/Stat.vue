<script setup lang="ts">
import { useGenoaNode } from '@genoacms/vue'
import { ui } from '@genoacms/demo-support/ui'

defineProps<{ value: string, label: string }>()
const editable = useGenoaNode()
</script>

<template>
  <div v-bind="editable" :class="ui.stat">
    <span :class="ui.statValue">{{ value }}</span>
    <span :class="ui.statLabel">{{ label }}</span>
  </div>
</template>
