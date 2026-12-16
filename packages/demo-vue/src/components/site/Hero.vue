<script setup lang="ts">
import { computed } from 'vue'
import { Children, useGenoaNode } from '@genoacms/vue'
import type { ResolvedNode } from '@genoacms/sdk'
import { cssImageOf } from '@genoacms/demo-support/site'
import { ui } from '@genoacms/demo-support/ui'

const props = defineProps<{
  eyebrow: string, heading: string, lead: string,
  primaryLabel: string, primaryLink: string, secondaryLabel: string, secondaryLink: string,
  aside: readonly ResolvedNode[], background: string[]
}>()

const image = computed(() => cssImageOf(props.background))
const editable = useGenoaNode()
</script>

<template>
  <section v-bind="editable" :class="ui.hero" :style="image === '' ? undefined : { '--hero-image': image }">
    <div :class="ui.heroGrid">
      <div :class="ui.heroText">
        <span :class="ui.heroEyebrow">{{ eyebrow }}</span>
        <h1 :class="ui.heroHeading">{{ heading }}</h1>
        <p :class="ui.heroLead">{{ lead }}</p>
        <div :class="ui.heroActions">
          <a :class="ui.buttonPrimary" :href="primaryLink">{{ primaryLabel }}</a>
          <a v-if="secondaryLabel !== ''" :class="ui.buttonGhost" :href="secondaryLink">{{ secondaryLabel }}</a>
        </div>
      </div>
      <div :class="ui.heroAside">
        <Children :nodes="aside" />
      </div>
    </div>
  </section>
</template>
