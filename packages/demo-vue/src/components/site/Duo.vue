<script setup lang="ts">
import { Children, useGenoaNode } from '@genoacms/vue'
import type { ResolvedNode } from '@genoacms/sdk'
import { ui } from '@genoacms/demo-support/ui'

defineProps<{
  anchor: string
  startEyebrow: string, startHeading: string, startIntro: string, start: readonly ResolvedNode[]
  endEyebrow: string, endHeading: string, endIntro: string, end: readonly ResolvedNode[]
}>()
const editable = useGenoaNode()
</script>

<template>
  <section v-bind="editable" :id="anchor === '' ? undefined : anchor" :class="ui.section">
    <div :class="ui.duoGrid">
      <div
        v-for="(column, index) in [
          { eyebrow: startEyebrow, heading: startHeading, intro: startIntro, content: start },
          { eyebrow: endEyebrow, heading: endHeading, intro: endIntro, content: end }
        ]"
        :key="index"
        :class="ui.duoColumn"
      >
        <p v-if="column.eyebrow !== ''" :class="ui.eyebrow">{{ column.eyebrow }}</p>
        <h2 :class="ui.duoHeading">{{ column.heading }}</h2>
        <p v-if="column.intro !== ''" :class="ui.duoIntro">{{ column.intro }}</p>
        <div :class="ui.content">
          <Children :nodes="column.content" />
        </div>
      </div>
    </div>
  </section>
</template>
