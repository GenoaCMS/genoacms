<script setup lang="ts">
import { Children } from '@genoacms/vue'
import type { ResolvedNode } from '@genoacms/sdk'
import { ui } from '@genoacms/demo-support/ui'

defineProps<{ stats: readonly ResolvedNode[] }>()
</script>

<template>
  <section :class="ui.stats">
    <div :class="ui.statsInner">
      <Children :nodes="stats" />
    </div>
  </section>
</template>
