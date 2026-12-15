<script lang="ts">
  import { page } from '$app/state'
  import RefusalBox from '../components/RefusalBox.svelte'
</script>

<RefusalBox reason={page.error?.message ?? ''} detail={page.error?.detail} />
