<script setup lang="ts">
import { useGenoaNode } from '@genoacms/vue'
import { ui } from '@genoacms/demo-support/ui'

defineProps<{ text: string }>()
const editable = useGenoaNode()
</script>

<template>
  <div v-bind="editable" :class="ui.marquee" role="img" :aria-label="text">
    <div :class="ui.marqueeTrack" aria-hidden="true">
      <span v-for="i in 8" :key="i" :class="ui.marqueeItem">{{ text }}</span>
    </div>
  </div>
</template>
