<script setup lang="ts">
import { Children, useGenoaNode } from '@genoacms/vue'
import type { ResolvedNode } from '@genoacms/sdk'
import { columnsOf } from '@genoacms/demo-support/site'
import { ui } from '@genoacms/demo-support/ui'

defineProps<{ columns: number, items: readonly ResolvedNode[] }>()
const editable = useGenoaNode()
</script>

<template>
  <div v-bind="editable" :class="ui.grid" :style="{ '--grid-columns': columnsOf(columns) }">
    <Children :nodes="items" />
  </div>
</template>
