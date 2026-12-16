<script setup lang="ts">
import { ref } from 'vue'
import { Children, useGenoaNode } from '@genoacms/vue'
import type { ResolvedNode } from '@genoacms/sdk'
import { perViewOf, turnCarousel } from '@genoacms/demo-support/site'
import { slideBasisOf, ui } from '@genoacms/demo-support/ui'

defineProps<{ label: string, perView: number, items: readonly ResolvedNode[] }>()

const track = ref<HTMLDivElement | null>(null)
const editable = useGenoaNode()
</script>

<template>
  <div v-bind="editable" :class="ui.carousel" role="region" aria-roledescription="carousel" :aria-label="label">
    <div ref="track" :class="ui.carouselTrack" :style="{ '--slide-basis': slideBasisOf(perViewOf(perView)) }">
      <Children :nodes="items" />
    </div>
    <div :class="ui.carouselControls">
      <button :class="ui.carouselButton" type="button" aria-label="Previous" @click="turnCarousel(track, -1)">‹</button>
      <button :class="ui.carouselButton" type="button" aria-label="Next" @click="turnCarousel(track, 1)">›</button>
    </div>
  </div>
</template>
