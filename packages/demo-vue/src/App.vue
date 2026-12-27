<script setup lang="ts">
import { onMounted, shallowRef } from 'vue'
import { GenoaComposition, provideGenoa } from '@genoacms/vue'
import type { Composition } from '@genoacms/sdk'
import { compositionRefusal } from '@genoacms/demo-support/refusal'
import { compositionName } from './env'
import { genoa } from './genoa'
import Loading from './Loading.vue'
import RefusalUnlessDrafted from './RefusalUnlessDrafted.vue'

provideGenoa(genoa)

const composition = shallowRef<Composition>()
onMounted(async () => { composition.value = await genoa.composition(compositionName) })

const refused = shallowRef<string>()
const refuse = (reason: string): void => { refused.value = reason }
</script>

<template>
  <Loading v-if="composition === undefined" />
  <template v-else>
    <GenoaComposition :composition="composition" :onrefused="refuse" />
    <RefusalUnlessDrafted
      v-if="refused !== undefined"
      :name="composition.name"
      :refusal="compositionRefusal(composition, refused)"
    />
  </template>
</template>
