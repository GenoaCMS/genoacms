<script setup lang="ts">
import { Children } from '@genoacms/vue'
import type { ResolvedNode } from '@genoacms/sdk'
import { columnsOf } from '@genoacms/demo-support/site'
import { ui } from '@genoacms/demo-support/ui'

defineProps<{ columns: number, items: readonly ResolvedNode[] }>()
</script>

<template>
  <div :class="ui.grid" :style="{ '--grid-columns': columnsOf(columns) }">
    <Children :nodes="items" />
  </div>
</template>
