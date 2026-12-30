<script setup lang="ts">
import { onBeforeUnmount, onMounted, shallowRef } from 'vue'
import type { Refusal } from '@genoacms/demo-support/refusal'
import { genoa } from './genoa'
import RefusalBox from './RefusalBox.vue'

/** What the published composition was refused with, for as long as no draft is shown in its place. */
const props = defineProps<{ name: string, refusal: Refusal }>()

// SDK.D-15
const drafted = shallowRef(false)
let unfollow = (): void => {}
onMounted(() => {
  unfollow = genoa.ondraft(props.name, draft => { drafted.value = draft !== undefined })
})
onBeforeUnmount(() => { unfollow() })
</script>

<template>
  <RefusalBox v-if="!drafted" v-bind="refusal" />
</template>
