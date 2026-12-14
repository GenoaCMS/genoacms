<script setup lang="ts">
import { ui } from '@genoacms/demo-support/ui'
</script>

<template>
  <div :class="ui.status" role="status">
    <div :class="ui.spinner" aria-hidden="true" />
    <p>Fetching and verifying…</p>
  </div>
</template>
