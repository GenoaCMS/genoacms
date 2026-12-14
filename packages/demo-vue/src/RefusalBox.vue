<script setup lang="ts">
import { ui } from '@genoacms/demo-support/ui'

defineProps<{ reason: string, detail?: string }>()
</script>

<template>
  <div :class="ui.refusal">
    <h2>{{ reason }}</h2>
    <pre v-if="detail !== undefined">{{ detail }}</pre>
  </div>
</template>
