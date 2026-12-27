import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'
import type { CompositionContents, CompositionEntry } from '#lib/script/components/composition/entry/types.js'
import type { CompositionSnapshot } from '#lib/script/components/composition/snapshot.server.js'
import {
  addNode, duplicateNode, hydrateNode, moveNode, pasteSubtree, removeNode, type EditResult
} from '#lib/script/components/composition/edits.js'
import { fitting, publicationsOfListed, type Publications } from '#lib/script/components/composition/fit.js'
import type { ComposableComponent } from '#lib/script/components/publication/types.js'
import { headersOf, publishedUidsOf } from './schemaMaps.js'
import { toastError } from '#lib/script/alert.svelte.js'

const MAX_LOCAL_HISTORY = 50
const TYPING_COALESCE_MS = 1000

type Contents = CompositionContents
type Entry = CompositionEntry

const canonical = (contents: Contents): string => JSON.stringify(contents)

const schemasByUid = (headers: readonly ComponentHeader[]): Record<string, ComponentHeader> =>
  Object.fromEntries(headers.map(header => [header.uid, header]))

const cappedHistory = (history: Contents[]): Contents[] => history.slice(-MAX_LOCAL_HISTORY)

/** COMPONENTS.COMPOSITION-19, COMPONENTS.COMPOSITION-20, COMPONENTS.COMPOSITION-21: the composition being edited, its unsaved working copy, and the local history between them. */
class CompositionEditorState {
  savedComposition = $state.raw<Entry>(undefined as never)
  workingContents = $state.raw<Contents>(undefined as never)
  componentSchemas = $state.raw<Record<string, ComponentHeader>>({})
  publications = $state.raw<Publications | undefined>(undefined)
  version = $state<string>('')
  canUndo = $state<boolean>(false)
  canRedo = $state<boolean>(false)
  built = $state<boolean>(false)
  isBusy = $state<boolean>(false)
  revision = $state<number>(0)
  localHistory = $state.raw<Contents[]>([])
  localFuture = $state.raw<Contents[]>([])
  nodeUidSource: () => string | undefined = () => undefined

  readonly dirty = $derived(
    this.workingContents !== this.savedComposition.contents && canonical(this.workingContents) !== canonical(this.savedComposition.contents)
  )

  #coalesceKey: string | undefined
  #coalescedAt = 0

  constructor (snapshot: CompositionSnapshot) {
    this.applySnapshot(snapshot)
  }

  get activeNodeUid (): string {
    const requested = this.nodeUidSource()
    return requested !== undefined && Object.hasOwn(this.workingContents.nodes, requested) ? requested : this.workingContents.rootNodeUid
  }

  get headers (): Map<string, ComponentHeader> {
    return headersOf(this.componentSchemas)
  }

  get publishedUids (): ReadonlySet<string> {
    return publishedUidsOf(this.componentSchemas)
  }

  mutateWorking (next: Contents, coalesceKey?: string): void {
    if (!this.#coalescesWithPrevious(coalesceKey)) this.#remember(this.workingContents)
    this.workingContents = next
    this.localFuture = []
  }

  addChild (parentUid: string, slotUid: string, header: ComponentHeader, position?: number): string | undefined {
    this.mergeSchemas([header])
    const added = this.#fitting(addNode(this.workingContents, parentUid, slotUid, header, true, this.headers, position))
    if (!added.ok || added.node === undefined) return this.#refused(added)
    const contents = structuredClone(added.contents) as Contents
    contents.nodes[added.node] = hydrateNode(contents.nodes[added.node], header) as Contents['nodes'][string]
    this.mutateWorking(contents)
    return added.node
  }

  removeNode (uid: string): void {
    this.#commit(removeNode(this.workingContents, uid))
  }

  moveNode (uid: string, parentUid: string, slotUid: string, position?: number): boolean {
    return this.#commit(moveNode(this.workingContents, uid, parentUid, slotUid, this.headers, position))
  }

  duplicateNode (uid: string): string | undefined {
    const duplicated = duplicateNode(this.workingContents, uid, this.headers, this.publishedUids)
    return this.#commit(duplicated) ? duplicated.node : undefined
  }

  pasteSubtree (parentUid: string, slotUid: string, snapshot: unknown, position?: number): string | undefined {
    const pasted = pasteSubtree(this.workingContents, parentUid, slotUid, snapshot, this.headers, this.publishedUids, position)
    return this.#commit(pasted) ? pasted.node : undefined
  }

  undoLocal (): boolean {
    const previous = this.localHistory.at(-1)
    if (previous === undefined) return false
    this.localFuture = [...this.localFuture, this.workingContents]
    this.localHistory = this.localHistory.slice(0, -1)
    this.#replaceWorking(previous)
    return true
  }

  redoLocal (): boolean {
    const next = this.localFuture.at(-1)
    if (next === undefined) return false
    this.localHistory = cappedHistory([...this.localHistory, this.workingContents])
    this.localFuture = this.localFuture.slice(0, -1)
    this.#replaceWorking(next)
    return true
  }

  applySnapshot (snapshot: CompositionSnapshot): void {
    this.savedComposition = snapshot.composition as Entry
    this.workingContents = snapshot.composition.contents as Contents
    this.mergeSchemas(snapshot.componentSchemas)
    this.version = snapshot.version
    this.canUndo = snapshot.canUndo
    this.canRedo = snapshot.canRedo
    this.built = snapshot.built
    this.localHistory = []
    this.localFuture = []
    this.#coalesceKey = undefined
    this.revision += 1
  }

  applyPreviewURL (version: string, previewURL: string): void {
    this.savedComposition = { ...this.savedComposition, previewURL }
    this.version = version
  }

  applyWebhookURLs (version: string, webhookURLs: string[]): void {
    this.savedComposition = { ...this.savedComposition, webhookURLs }
    this.version = version
  }

  // COMPONENTS.COMPOSITION-25
  mergeComposable (components: readonly ComposableComponent[]): void {
    this.publications = publicationsOfListed(components)
    this.mergeSchemas(components)
  }

  mergeSchemas (headers: readonly ComponentHeader[]): void {
    this.componentSchemas = { ...this.componentSchemas, ...schemasByUid(headers) }
  }

  #coalescesWithPrevious (key: string | undefined): boolean {
    const now = Date.now()
    const coalesces = key !== undefined && key === this.#coalesceKey && now - this.#coalescedAt < TYPING_COALESCE_MS
    this.#coalesceKey = key
    this.#coalescedAt = now
    return coalesces
  }

  #remember (contents: Contents): void {
    this.localHistory = cappedHistory([...this.localHistory, contents])
  }

  #replaceWorking (contents: Contents): void {
    this.workingContents = contents
    this.#coalesceKey = undefined
    this.revision += 1
  }

  #fitting<R extends EditResult> (result: R) {
    return fitting(this.workingContents, result, this.headers, this.publications)
  }

  #commit (result: EditResult): boolean {
    const judged = this.#fitting(result)
    if (!judged.ok) {
      this.#refused(judged)
      return false
    }
    this.mutateWorking(judged.contents as Contents)
    this.revision += 1
    return true
  }

  #refused (result: EditResult): undefined {
    if (!result.ok) toastError(result.message)
    return undefined
  }
}

export { CompositionEditorState, MAX_LOCAL_HISTORY, TYPING_COALESCE_MS }
