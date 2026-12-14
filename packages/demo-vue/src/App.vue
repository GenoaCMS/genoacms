<script setup lang="ts">
import { onMounted, shallowRef } from 'vue'
import { GenoaPage, provideGenoa } from '@genoacms/vue'
import type { Page } from '@genoacms/sdk'
import { pageRefusal } from '@genoacms/demo-support/refusal'
import { pageName } from './env'
import { genoa } from './genoa'
import Loading from './Loading.vue'
import RefusalUnlessDrafted from './RefusalUnlessDrafted.vue'

provideGenoa(genoa)

const page = shallowRef<Page>()
onMounted(async () => { page.value = await genoa.page(pageName) })

const refused = shallowRef<string>()
const refuse = (reason: string): void => { refused.value = reason }
</script>

<template>
  <Loading v-if="page === undefined" />
  <template v-else>
    <GenoaPage :page="page" :onrefused="refuse" />
    <RefusalUnlessDrafted
      v-if="refused !== undefined"
      :name="page.name"
      :refusal="pageRefusal(page, refused)"
    />
  </template>
</template>
