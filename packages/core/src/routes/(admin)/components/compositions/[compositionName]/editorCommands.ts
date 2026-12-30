import type { CompositionContents } from '#lib/script/components/composition/entry/types.js'
import type { CompositionSnapshot } from '#lib/script/components/composition/snapshot.server.js'
import type { DeliveryOutcome } from '#lib/script/webhooks/delivery.server.js'
import { alertPending, toastError, toastSuccess, toastWarning } from '#lib/script/alert.svelte.js'
import type { CompositionEditorState } from './editorState.svelte.js'
import { buildComposition, redoComposition, saveComposition, setPreviewURL, setWebhookURLs, undoComposition } from './composition.remote.js'

const CONFLICT = 'Changed elsewhere. Reload to see the latest version.'

type Contents = CompositionContents<boolean>

interface Refused { ok: false, status: number, reason: string, saved?: CompositionSnapshot }
type Answer<Extra = object> = ({ ok: true } & CompositionSnapshot & Extra) | Refused

/** COMPONENTS.COMPOSITION-4: the contents without what only the server derives — names and schemas. */
function submittableContents (contents: Contents): unknown {
  const nodes = Object.fromEntries(Object.entries(contents.nodes).map(([uid, node]) => [uid, {
    uid: node.uid,
    entryReference: node.entryReference,
    data: Object.fromEntries(Object.entries(node.data).map(([key, item]) => [key, { uid: item.uid, type: item.type, value: item.value }]))
  }]))
  return { rootNodeUid: contents.rootNodeUid, nodes }
}

const failureMessage = (reason: string, fallback: string): string => {
  if (reason.startsWith('conflict/modified-since')) return CONFLICT
  return reason === '' ? fallback : `${fallback}: ${reason}`
}

async function pending<T> (editor: CompositionEditorState, label: string, run: () => Promise<T>): Promise<T> {
  const alert = alertPending(label)
  editor.isBusy = true
  try {
    return await run()
  } finally {
    alert.close()
    editor.isBusy = false
  }
}

const inputOf = (editor: CompositionEditorState, compositionName: string) => ({
  composition: compositionName,
  version: editor.version,
  contents: submittableContents(editor.workingContents)
})

// COMPONENTS.TREE-6
function webhookWarning (webhooks: DeliveryOutcome | undefined): string | undefined {
  if (webhooks === undefined || webhooks.failed.length === 0) return undefined
  const sent = webhooks.delivered.length + webhooks.failed.length
  const failures = webhooks.failed.map(({ url, reason }) => `${url} (${reason})`).join(', ')
  return `Built, but ${webhooks.failed.length} of ${sent} webhooks failed: ${failures}. ` +
    'An administrator can resend them on /configuration/webhooks.'
}

function refuse (editor: CompositionEditorState, answer: Refused, fallback: string): false {
  if (answer.saved !== undefined) editor.applySnapshot(answer.saved)
  toastError(failureMessage(answer.reason, fallback))
  return false
}

async function attempt<T extends { ok: true } | Refused> (editor: CompositionEditorState, fallback: string, run: () => Promise<T>): Promise<Exclude<T, Refused> | undefined> {
  try {
    const answer = await run()
    if (answer.ok) return answer as Exclude<T, Refused>
    refuse(editor, answer as Refused, fallback)
  } catch (cause) {
    toastError(failureMessage(cause instanceof Error ? cause.message : '', fallback))
  }
  return undefined
}

/** COMPONENTS.COMPOSITION-4, COMPONENTS.COMPOSITION-19 */
async function saveWorkingComposition (editor: CompositionEditorState, compositionName: string): Promise<boolean> {
  const answer = await pending(editor, 'Saving', async () => await attempt(editor, 'Error saving', async () => await saveComposition(inputOf(editor, compositionName)) as Answer))
  if (answer === undefined) return false
  editor.applySnapshot(answer as CompositionSnapshot)
  toastSuccess('Saved')
  return true
}

/** COMPONENTS.COMPOSITION-4, COMPONENTS.PREVIEW-5, COMPONENTS.TREE-6 */
async function buildWorkingComposition (editor: CompositionEditorState, compositionName: string): Promise<boolean> {
  const answer = await pending(editor, 'Building', async () => await attempt(editor, 'Error building', async () => await buildComposition(inputOf(editor, compositionName)) as Answer<{ webhooks?: DeliveryOutcome }>))
  if (answer === undefined) return false
  editor.applySnapshot(answer as CompositionSnapshot)
  const warning = webhookWarning((answer as { webhooks?: DeliveryOutcome }).webhooks)
  if (warning === undefined) toastSuccess('Built')
  else toastWarning(warning)
  return true
}

/** COMPONENTS.COMPOSITION-7, COMPONENTS.COMPOSITION-20 */
async function stepServerHistory (editor: CompositionEditorState, compositionName: string, direction: 'undo' | 'redo'): Promise<boolean> {
  const step = direction === 'undo' ? undoComposition : redoComposition
  const verb = direction === 'undo' ? 'Undo' : 'Redo'
  const answer = await pending(editor, direction === 'undo' ? 'Undoing' : 'Redoing', async () => await attempt(editor, `${verb} failed`, async () => await step({ composition: compositionName, version: editor.version }) as Answer))
  if (answer === undefined) return false
  editor.applySnapshot(answer as CompositionSnapshot)
  toastSuccess(direction === 'undo' ? 'Undid' : 'Redid')
  return true
}

/** COMPONENTS.COMPOSITION-20: unsaved steps first, then the saved history, which waits while there is anything unsaved. */
const canStep = (editor: CompositionEditorState, direction: 'undo' | 'redo'): boolean => {
  const local = direction === 'undo' ? editor.localHistory : editor.localFuture
  const server = direction === 'undo' ? editor.canUndo : editor.canRedo
  return !editor.isBusy && (local.length > 0 || (server && !editor.dirty))
}

async function step (editor: CompositionEditorState, compositionName: string, direction: 'undo' | 'redo'): Promise<boolean> {
  if (!canStep(editor, direction)) return false
  const local = direction === 'undo' ? editor.undoLocal() : editor.redoLocal()
  return local || await stepServerHistory(editor, compositionName, direction)
}

/** COMPONENTS.COMPOSITION-6 */
async function savePreviewURL (editor: CompositionEditorState, compositionName: string, value: string): Promise<boolean> {
  const answer = await pending(editor, 'Editing', async () => await attempt(editor, 'Edit failed', async () => await setPreviewURL({ composition: compositionName, version: editor.version, value })))
  if (answer === undefined) return false
  editor.applyPreviewURL(answer.version, answer.previewURL)
  toastSuccess('Edit successful')
  return true
}

/** COMPONENTS.COMPOSITION-18 */
async function saveWebhookURLs (editor: CompositionEditorState, compositionName: string, urls: string[]): Promise<boolean> {
  const answer = await pending(editor, 'Saving', async () => await attempt(editor, 'Webhook URLs not saved', async () => await setWebhookURLs({ composition: compositionName, version: editor.version, urls })))
  if (answer === undefined) return false
  editor.applyWebhookURLs(answer.version, answer.webhookURLs)
  toastSuccess('Webhook URLs saved')
  return true
}

export {
  canStep, step, submittableContents, saveWorkingComposition, buildWorkingComposition, stepServerHistory, savePreviewURL, saveWebhookURLs, webhookWarning
}
