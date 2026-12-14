<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { Children } from '@genoacms/vue'
import type { ResolvedNode } from '@genoacms/sdk'
import { ui } from '@genoacms/demo-support/ui'
import { galaxy } from '../../galaxy'

defineProps<{ anchor: string, eyebrow: string, heading: string, intro: string, content: readonly ResolvedNode[] }>()

const canvas = ref<HTMLCanvasElement | null>(null)
let unmount: (() => void) | undefined
onMounted(() => { if (canvas.value !== null) unmount = galaxy.mount(canvas.value) })
onBeforeUnmount(() => unmount?.())
</script>

<template>
  <section :id="anchor === '' ? undefined : anchor" :class="ui.galaxy">
    <div :class="ui.galaxyHead">
      <p v-if="eyebrow !== ''" :class="ui.eyebrow">{{ eyebrow }}</p>
      <h2 :class="ui.heading">{{ heading }}</h2>
      <p v-if="intro !== ''" :class="ui.intro">{{ intro }}</p>
    </div>
    <div :class="ui.galaxyStage">
      <canvas ref="canvas" :class="ui.galaxyCanvas" />
      <div :class="ui.galaxyOverlay">
        <Children :nodes="content" />
      </div>
    </div>
  </section>
</template>
