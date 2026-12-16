<script setup lang="ts">
import { Children, useGenoaNode } from '@genoacms/vue'
import type { ResolvedNode } from '@genoacms/sdk'
import { ui } from '@genoacms/demo-support/ui'

/** The page root: a slot and nothing else. An ordinary Vue component that knows no GenoaCMS. */
defineProps<{ body: readonly ResolvedNode[] }>()
const editable = useGenoaNode()
</script>

<template>
  <main v-bind="editable" :class="ui.demoPage"><Children :nodes="body" /></main>
</template>
