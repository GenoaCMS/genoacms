<script lang="ts">
  import { untrack } from 'svelte'
  import { goto } from '$app/navigation'
  import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'
  import type { PageContents } from '#lib/script/components/page/entry/types.js'
  import { previewOrigin } from '#lib/script/components/page/preview/origin.js'
  import { openEditorChannel, type EditorChannel, type PreviewDraft, type PreviewStatus } from '#lib/script/components/page/preview/channel.js'
  import {
    buildClientReadableTree, createEphemeralPreviewSigner, unresolvedReferences, type DraftContext
  } from '#lib/script/components/page/preview/clientDraft.js'
  import { headersOf } from './schemaMaps.js'
  import { resourceKey } from '#lib/script/components/page/preview/clientReferences.js'
  import { issuePreviewGrant, resolvePreviewComponentPin, resolvePreviewLinkURL, resolvePreviewStorageURL } from './draft.remote'

  interface Props {
    page: string
    previewURL: string
    workingContents: PageContents
    componentSchemas: Record<string, ComponentHeader>
    activeNodeUid: string
  }
  const { page, previewURL, workingContents, componentSchemas, activeNodeUid }: Props = $props()

  const DEBOUNCE_MS = 80
  const REFRESH_MARGIN_MS = 60_000
  const MINIMUM_REFRESH_MS = 10_000
  const FRESH_GRANT_MS = 60_000
  const EXPIRED = 'preview-grant-expired'

  const PRESETS = [
    { name: 'Desktop', width: '100%' },
    { name: 'Tablet', width: '768px' },
    { name: 'Mobile', width: '375px' }
  ] as const

  interface Grant extends DraftContext {
    grant: PreviewDraft['grant']
    issuedAt: number
    expiresAt: number
  }

  const origin = $derived(previewOrigin(previewURL))
  const isFramed = $derived(origin !== undefined)

  let frame = $state<HTMLIFrameElement | null>(null)
  let status = $state<PreviewStatus>({ kind: 'quiet' })
  let width = $state<string>(PRESETS[0].width)
  let reloads = $state(0)
  let channel: EditorChannel | undefined
  const signer = createEphemeralPreviewSigner()
  let grant: Promise<Grant> | undefined
  let halted = false
  let lastSignedAt = 0
  let latestRequest = 0
  let refreshTimer: ReturnType<typeof setTimeout> | undefined

  const messageOf = (cause: unknown): string => {
    const body = (cause as { body?: { message?: unknown } } | null)?.body
    if (typeof body?.message === 'string') return body.message
    return cause instanceof Error ? cause.message : String(cause)
  }

  const requestGrant = async (): Promise<Grant> => await issuePreviewGrant({ page, publicKey: signer.publicKeyBase64 }) as Grant

  function scheduleRefresh (held: Grant): void {
    clearTimeout(refreshTimer)
    const wait = Math.max(MINIMUM_REFRESH_MS, held.expiresAt - REFRESH_MARGIN_MS - Date.now())
    refreshTimer = setTimeout(() => { renewGrant() }, wait)
  }

  function obtainGrant (): Promise<Grant> {
    grant ??= requestGrant().then(held => { scheduleRefresh(held); return held }, cause => { grant = undefined; throw cause })
    return grant
  }

  async function renewGrant (): Promise<void> {
    grant = undefined
    await produce(true)
  }

  const knownIn = (held: Grant, key: keyof DraftContext, name: string): boolean => Object.hasOwn(held[key], name)

  async function resolveMissing (held: Grant): Promise<void> {
    const missing = unresolvedReferences(workingContents, headersOf(componentSchemas), held)
    await Promise.all([
      ...missing.components.filter(uid => !knownIn(held, 'publications', uid)).map(async uid => { held.publications[uid] = await resolvePreviewComponentPin(uid) }),
      ...missing.pages.filter(name => !knownIn(held, 'pageURLs', name)).map(async name => { held.pageURLs[name] = await resolvePreviewLinkURL(name) }),
      ...missing.resources.map(async resource => { held.storageURLs[resourceKey(resource)] = await resolvePreviewStorageURL(resource) })
    ])
  }

  async function draftFor (held: Grant): Promise<PreviewDraft> {
    await resolveMissing(held)
    const tree = await buildClientReadableTree(workingContents, headersOf(componentSchemas), held)
    lastSignedAt = Math.max(Date.now(), lastSignedAt + 1)
    return { envelope: signer.signDraft(page, tree, lastSignedAt) as PreviewDraft['envelope'], grant: held.grant, signedAt: lastSignedAt, built: false }
  }

  async function produce (renewing = false): Promise<void> {
    if (halted || channel === undefined) return
    const request = ++latestRequest
    try {
      const draft = await draftFor(await obtainGrant())
      if (request !== latestRequest || halted) return
      if (renewing) channel?.opened(draft)
      else channel?.saved(draft)
    } catch (cause) {
      if (request === latestRequest) channel?.unavailable(messageOf(cause))
    }
  }

  async function onExpired (reason: string): Promise<void> {
    const held = await grant?.catch(() => undefined)
    const isFresh = held !== undefined && Date.now() - held.issuedAt < FRESH_GRANT_MS
    if (isFresh) {
      halted = true
      clearTimeout(refreshTimer)
      channel?.unavailable(reason)
      return
    }
    await renewGrant()
  }

  function onstatus (next: PreviewStatus): void {
    if (next.kind === 'refused' && next.reason === EXPIRED) {
      onExpired(next.reason)
      return
    }
    status = next
    if (next.kind === 'quiet') channel?.highlight(untrack(() => activeNodeUid))
  }

  function select (nodeUid: string): void {
    if (!Object.hasOwn(workingContents.nodes, nodeUid)) return
    goto(`/components/pages/${page}/${nodeUid}`, { shallow: true })
  }

  $effect(() => {
    const currentOrigin = origin
    if (currentOrigin === undefined || frame === null) return
    const target = frame
    status = { kind: 'quiet' }
    halted = false
    const opened = openEditorChannel({
      page,
      origin: currentOrigin,
      host: window,
      frame: () => target.contentWindow,
      onstatus,
      onselect: select
    })
    channel = opened
    untrack(() => { produce(true) })
    return () => {
      opened.close()
      channel = undefined
      clearTimeout(refreshTimer)
    }
  })

  let isFirstDraft = true
  const edits = $derived({ workingContents, componentSchemas })
  $effect(() => {
    if (!isFramed || edits === undefined) return
    if (isFirstDraft) {
      isFirstDraft = false
      return
    }
    const timer = setTimeout(() => { produce() }, DEBOUNCE_MS)
    return () => { clearTimeout(timer) }
  })

  $effect(() => {
    channel?.highlight(activeNodeUid)
  })
</script>

{#if previewURL === ''}
  <div class="text-2xl">
    No preview URL set
  </div>
{:else if origin === undefined}
  <div class="text-2xl">
    The preview URL must be an http: or https: URL without credentials
  </div>
{:else}
  <div class="w-full h-full flex flex-col gap-2">
    <div class="flex items-center gap-1" role="toolbar" aria-label="Preview size">
      {#each PRESETS as preset (preset.name)}
        <button type="button" class="btn btn-sm hover:preset-tonal" class:preset-tonal={width === preset.width} aria-pressed={width === preset.width}
          onclick={() => { width = preset.width }}>{preset.name}</button>
      {/each}
      <button type="button" class="btn-icon btn-icon-sm hover:preset-tonal ms-auto" aria-label="Reload" onclick={() => { reloads += 1 }}>
        <i class="bi bi-arrow-clockwise" aria-hidden="true"></i>
      </button>
    </div>
    <div class="flex-grow min-h-0 overflow-auto flex justify-center">
      <div class="h-full shrink-0" style:width>
        {#key reloads}
          <iframe bind:this={frame} src={previewURL} title="Preview" class="w-full h-full border border-surface-200-800 rounded"></iframe>
        {/key}
      </div>
    </div>
    {#if status.kind === 'unavailable'}
      <p>Preview unavailable: {status.reason}</p>
    {:else if status.kind === 'refused'}
      <p>Preview refused: {status.reason}</p>
    {/if}
  </div>
{/if}
