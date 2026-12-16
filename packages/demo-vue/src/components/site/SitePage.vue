<script setup lang="ts">
import { Children, useGenoaNode } from '@genoacms/vue'
import type { ResolvedNode } from '@genoacms/sdk'
import { ui } from '@genoacms/demo-support/ui'

defineProps<{ brand: string, tagline: string, ctaLabel: string, ctaLink: string, body: readonly ResolvedNode[], footer: string }>()
const editable = useGenoaNode()
</script>

<template>
  <a :class="ui.skipLink" href="#content">Skip to content</a>
  <header v-bind="editable" id="top" :class="ui.header">
    <div :class="ui.headerInner">
      <a :class="ui.brand" href="#top">
        <span :class="ui.brandName">{{ brand }}</span>
        <span :class="ui.brandTagline">{{ tagline }}</span>
      </a>
      <a :class="ui.headerCta" :href="ctaLink">{{ ctaLabel }}</a>
    </div>
  </header>
  <main id="content" :class="ui.main">
    <Children :nodes="body" />
  </main>
  <footer :class="ui.footer"><p :class="ui.footerText">{{ footer }}</p></footer>
</template>
