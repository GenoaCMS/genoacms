<script setup lang="ts">
import { Children, useGenoaNode } from '@genoacms/vue'
import type { ResolvedNode } from '@genoacms/sdk'
import { ui } from '@genoacms/demo-support/ui'

defineProps<{ anchor: string, eyebrow: string, heading: string, intro: string, content: readonly ResolvedNode[] }>()
const editable = useGenoaNode()
</script>

<template>
  <section v-bind="editable" :id="anchor === '' ? undefined : anchor" :class="ui.section">
    <div :class="ui.sectionInner">
      <p v-if="eyebrow !== ''" :class="ui.eyebrow">{{ eyebrow }}</p>
      <h2 :class="ui.heading">{{ heading }}</h2>
      <p v-if="intro !== ''" :class="ui.intro">{{ intro }}</p>
      <div :class="ui.content">
        <Children :nodes="content" />
      </div>
    </div>
  </section>
</template>
