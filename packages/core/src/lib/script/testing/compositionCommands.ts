import { PermissionDeniedError } from '#lib/script/authorization/enforce.js'
import type { AuthContext } from '#lib/script/authorization/context.js'
import { memory } from './memoryStorage'
import { node as nodeOf } from './components'
import { headerPath, storedComposition } from './componentStorage'
import { importModule, type ActionOutcome, type Parsed } from './requests'

/**
 * What a test of the composition editor's remote commands mounts in place of `$app/server`.
 *
 * `command` and `query` answer the function they wrap, and `getRequestEvent` answers the request the
 * test last set with `runCompositionAction`.
 */
const request = { locals: {} as Record<string, unknown> }

const appServerMock = {
  command: (_validation: unknown, run: object) => Object.assign(run, { __: { type: 'command' } }),
  query: (_validation: unknown, run: object) => Object.assign(run, { __: { type: 'query' } }),
  getRequestEvent: () => request
}

type Remote = Record<string, (argument: unknown) => Promise<Parsed>>

const remote = async (): Promise<Remote> =>
  await importModule('../../../routes/(admin)/components/compositions/[compositionName]/composition.remote')

const answerOf = (answer: Parsed, build = false): ActionOutcome => {
  if (!answer.ok) return { status: answer.status, data: { reason: answer.reason } }
  return build ? { status: 200, data: { webhooks: answer.webhooks } } : { status: 200 }
}

const slotUidsOf = (node: Parsed): string[] =>
  Object.values<Parsed>(node.data).filter(data => data.type === 'components').flatMap(data => data.value)

function reachable (contents: Parsed): Set<string> {
  const seen = new Set<string>()
  const visit = (uid: string): void => {
    if (seen.has(uid) || contents.nodes[uid] === undefined) return
    seen.add(uid)
    for (const child of slotUidsOf(contents.nodes[uid])) visit(child)
  }
  visit(contents.rootNodeUid)
  return seen
}

/** The stored contents with the values a sent node carries, and nothing that no slot reaches any more. */
function contentsWithSentNode (compositionName: string, sent: Parsed): Parsed {
  const contents = structuredClone(storedComposition(compositionName).contents)
  for (const [uid, data] of Object.entries<Parsed>(sent.data)) contents.nodes[sent.uid].data[uid].value = data.value
  const kept = reachable(contents)
  for (const uid of Object.keys(contents.nodes)) if (!kept.has(uid)) delete contents.nodes[uid]
  return contents
}

function contentsWithChild (compositionName: string, parent: string, slot: string, componentUID: string): Parsed {
  const contents = structuredClone(storedComposition(compositionName).contents)
  const stored = memory.text(headerPath(componentUID))
  const child = stored === undefined
    ? { uid: crypto.randomUUID(), entryReference: componentUID, data: {} }
    : nodeOf(crypto.randomUUID(), JSON.parse(stored))
  contents.nodes[child.uid] = child
  contents.nodes[parent].data[slot].value.push(child.uid)
  return contents
}

interface Options {
  auth: AuthContext
  params: { compositionName: string, nodeUid: string }
  path?: string
}

async function runNodeAction (commands: Remote, name: string, fields: Record<string, string>, { params }: Options): Promise<ActionOutcome> {
  const { compositionName, nodeUid } = params
  const { version } = fields
  if (name === 'undo' || name === 'redo') {
    if (version === undefined) return { status: 400, data: { reason: 'no-version' } }
    return answerOf(await commands[name === 'undo' ? 'undoComposition' : 'redoComposition']({ composition: compositionName, version }))
  }
  if (name === 'changePreviewURL') return answerOf(await commands.setPreviewURL({ composition: compositionName, version, value: fields.value }))
  if (name === 'changeWebhookURLs') {
    const urls = fields.urls === undefined ? undefined : (() => { try { return JSON.parse(fields.urls) } catch { return undefined } })()
    if (fields.urls !== undefined && urls === undefined) return { status: 400, data: { reason: 'compositions/invalid-webhook-urls' } }
    return answerOf(await commands.setWebhookURLs({ composition: compositionName, version, urls }))
  }
  if (name === 'addChildNode') {
    if (fields.componentUID === undefined) return { status: 400, data: { reason: 'no-component' } }
    if (fields.attributeUID === undefined) return { status: 400, data: { reason: 'no-target-attribute' } }
    if (version === undefined) return { status: 400, data: { reason: 'no-version' } }
    if (storedComposition(compositionName).contents.nodes[nodeUid] === undefined) return { status: 404, data: { reason: `compositions/no-such-node: ${nodeUid}` } }
    const contents = contentsWithChild(compositionName, nodeUid, fields.attributeUID, fields.componentUID)
    return answerOf(await commands.saveComposition({ composition: compositionName, version, contents }))
  }
  const contents = fields.componentNode === undefined ? undefined : contentsWithSentNode(compositionName, JSON.parse(fields.componentNode))
  const command = name === 'update' ? 'saveComposition' : 'buildComposition'
  return answerOf(await commands[command]({ composition: compositionName, version, contents }), name !== 'update')
}

/**
 * Runs what a screen's form action used to run, as the remote command that replaced it (COMPONENTS.COMPOSITION-19), and
 * answers in the shape the action answered in, so a test of the behavior keeps its assertions.
 */
async function runCompositionAction (name: string, fields: Record<string, string>, options: Options): Promise<ActionOutcome> {
  request.locals = { auth: options.auth }
  try {
    return await runNodeAction(await remote(), name, fields, options)
  } catch (error) {
    if (error instanceof PermissionDeniedError) return { status: 403, data: { reason: 'permission-denied' } }
    return { status: 500, thrown: error }
  }
}

export { appServerMock, request as compositionRequest, runCompositionAction }
