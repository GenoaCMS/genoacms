<script setup lang="ts">
import { Children, useGenoaNode } from '@genoacms/vue'
import type { ResolvedNode } from '@genoacms/sdk'
import { ui } from '@genoacms/demo-support/ui'

/** A titled region holding other components — what makes the tree nest. */
defineProps<{ heading: string, content: readonly ResolvedNode[] }>()
const editable = useGenoaNode()
</script>

<template>
  <section v-bind="editable" :class="ui.demoSection">
    <h2 :class="ui.demoSectionHeading">{{ heading }}</h2>
    <Children :nodes="content" />
  </section>
</template>
