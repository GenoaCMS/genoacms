<script setup lang="ts">
import { Children, useGenoaNode } from '@genoacms/vue'
import type { ResolvedNode } from '@genoacms/sdk'
import { ui } from '@genoacms/demo-support/ui'

defineProps<{ stats: readonly ResolvedNode[] }>()
const editable = useGenoaNode()
</script>

<template>
  <section v-bind="editable" :class="ui.stats">
    <div :class="ui.statsInner">
      <Children :nodes="stats" />
    </div>
  </section>
</template>
