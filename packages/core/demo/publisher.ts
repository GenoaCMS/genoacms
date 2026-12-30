import { readFileSync } from 'node:fs'

type AttributeType = 'string' | 'text' | 'number' | 'boolean' | 'storageResource' | 'components'

interface AttributeSpec { name: string, type: AttributeType }

interface ComponentSpec {
  name: string
  type: 'prebuilt' | 'dynamic'
  attributes: readonly AttributeSpec[]
  body?: string
  targets?: readonly string[]
}

interface NodeSpec {
  component: string
  values?: Record<string, unknown>
  slots?: Record<string, readonly NodeSpec[]>
}

interface Content {
  components: readonly ComponentSpec[]
  composition: string
  root: NodeSpec
  bodies: URL
  note: string
}

const ORIGIN = process.env.GENOACMS_DEMO_ORIGIN ?? 'http://localhost:5173'
const NOTHING_CHANGED = 'Nothing has changed since the last publication'
const FIRST_TARGET = 'web-esmodule'

interface ToolResult { isError?: boolean, content?: Array<{ text?: string }>, structuredContent?: unknown }
interface ComponentView { uid: string, name: string, attributes: Array<{ uid: string, type: string, schema: { title: string } }>, version: string }
interface CompositionView { root: string, nodes: Array<{ uid: string }>, version: string }

function required (name: string): string {
  const value = process.env[name]
  if (value === undefined || value === '') throw new Error(`demo/missing-variable: set ${name}`)
  return value
}

const token = (): string => readFileSync(required('GENOACMS_AGENT_TOKEN_FILE'), 'utf8').trim()

let nextId = 1

async function rpc (method: string, params: unknown): Promise<unknown> {
  const response = await fetch(new URL('/mcp', ORIGIN), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${token()}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params })
  })
  if (!response.ok) throw new Error(`demo/mcp-http: ${response.status} ${await response.text()}`)
  const message = await response.json() as { result?: unknown, error?: { message: string } }
  if (message.error !== undefined) throw new Error(`demo/mcp-rpc: ${message.error.message}`)
  return message.result
}

async function tool<T> (name: string, args: Record<string, unknown>): Promise<T> {
  const result = await rpc('tools/call', { name, arguments: args }) as ToolResult
  if (result.isError === true) throw new Error(`${name}: ${result.content?.[0]?.text ?? 'failed'}`)
  return result.structuredContent as T
}

const OBJECT_REFERENCE = { type: 'object', properties: { bucket: { type: 'string' }, name: { type: 'string' } }, required: ['bucket', 'name'] }

const schemaOf = (spec: AttributeSpec): Record<string, unknown> => {
  const common = { title: spec.name, description: '', required: false }
  switch (spec.type) {
    case 'components': return { ...common, type: 'array', items: { type: 'string' } }
    case 'number': return { ...common, type: 'number' }
    case 'boolean': return { ...common, type: 'boolean' }
    case 'storageResource': return { ...common, type: 'array', items: OBJECT_REFERENCE }
    default: return { ...common, type: 'string' }
  }
}

// COMPONENTS.CODE-6
const creationOf = ({ name, type, targets }: ComponentSpec): Record<string, unknown> =>
  type === 'dynamic' ? { name, type, language: 'typescript', ...(targets === undefined ? {} : { targets }) } : { name, type }

async function componentUid (spec: ComponentSpec): Promise<string> {
  const catalog = await tool<Array<{ uid: string, name: string }>>('list_components', {})
  const existing = catalog.find(entry => entry.name === spec.name)
  if (existing !== undefined) return existing.uid
  return (await tool<{ uid: string }>('create_component', creationOf(spec))).uid
}

async function describe (uid: string, spec: ComponentSpec): Promise<void> {
  const current = await tool<ComponentView>('get_component', { uid })
  const kept = new Map(current.attributes.map(each => [each.schema.title, each]))
  const attributes = spec.attributes.map(each => ({
    ...(kept.get(each.name)?.type === each.type ? { uid: kept.get(each.name)?.uid } : {}),
    name: each.name,
    type: each.type,
    schema: schemaOf(each)
  }))
  await tool('update_component', { uid, version: current.version, name: spec.name, attributes })
}

async function writeSource (uid: string, spec: ComponentSpec, bodies: URL): Promise<void> {
  if (spec.body === undefined) return
  const body = readFileSync(new URL(`./${spec.body}.body`, bodies), 'utf8')
  const { version } = await tool<{ version: string }>('get_component_source', { uid })
  await tool('save_component_source', { uid, version, target: spec.targets?.[0] ?? FIRST_TARGET, body })
}

async function publishComponent (uid: string, spec: ComponentSpec, note: string): Promise<void> {
  try {
    const { warnings } = await tool<{ warnings: Array<{ message: string }> }>('publish_component', { uid, note })
    for (const warning of warnings) console.warn(`${spec.name}: ${warning.message}`)
  } catch (error) {
    if (!(error as Error).message.includes(NOTHING_CHANGED)) throw error
  }
}

async function publishComponents ({ components, bodies, note }: Content): Promise<Map<string, ComponentView>> {
  const views = new Map<string, ComponentView>()
  for (const spec of components) {
    const uid = await componentUid(spec)
    await describe(uid, spec)
    await writeSource(uid, spec, bodies)
    await publishComponent(uid, spec, note)
    views.set(spec.name, await tool<ComponentView>('get_component', { uid }))
    console.log(`published ${spec.name}`)
  }
  return views
}

async function hasComposition (name: string): Promise<boolean> {
  const compositions = await tool<Array<{ name: string }>>('list_compositions', {})
  return compositions.some(composition => composition.name === name)
}

class CompositionWriter {
  version = ''
  readonly name: string
  readonly components: Map<string, ComponentView>

  constructor (name: string, components: Map<string, ComponentView>) {
    this.name = name
    this.components = components
  }

  private view (name: string): ComponentView {
    const view = this.components.get(name)
    if (view === undefined) throw new Error(`demo/unknown-component: ${name}`)
    return view
  }

  private attributeUid (component: string, attribute: string): string {
    const found = this.view(component).attributes.find(each => each.schema.title === attribute)
    if (found === undefined) throw new Error(`demo/unknown-attribute: ${component}.${attribute}`)
    return found.uid
  }

  async create (root: NodeSpec): Promise<string> {
    if (await hasComposition(this.name)) await tool('delete_composition', { composition: this.name })
    await tool('create_composition', { name: this.name, component: this.view(root.component).uid })
    const composition = await tool<CompositionView>('get_composition', { name: this.name })
    this.version = composition.version
    return composition.root
  }

  async fill (uid: string, spec: NodeSpec): Promise<void> {
    const values = Object.fromEntries(Object.entries(spec.values ?? {})
      .map(([name, value]) => [this.attributeUid(spec.component, name), value]))
    if (Object.keys(values).length > 0) {
      this.version = (await tool<{ version: string }>('set_values', { composition: this.name, version: this.version, node: uid, values })).version
    }
    for (const [slot, children] of Object.entries(spec.slots ?? {})) {
      for (const child of children) await this.add(uid, this.attributeUid(spec.component, slot), child)
    }
  }

  private async add (parent: string, slot: string, spec: NodeSpec): Promise<void> {
    const added = await tool<{ node: string, version: string }>('add_node', {
      composition: this.name, version: this.version, parent, slot, component: this.view(spec.component).uid
    })
    this.version = added.version
    await this.fill(added.node, spec)
  }
}

async function publish (content: Content): Promise<void> {
  const writer = new CompositionWriter(content.composition, await publishComponents(content))
  await writer.fill(await writer.create(content.root), content.root)
  await tool('build_composition', { composition: content.composition })
  console.log(`Composition built: ${content.composition}`)
}

async function clean ({ composition, components }: Content): Promise<void> {
  if (await hasComposition(composition)) await tool('delete_composition', { composition })
  const catalog = await tool<Array<{ uid: string, name: string }>>('list_components', {})
  for (const spec of components) {
    const entry = catalog.find(each => each.name === spec.name)
    if (entry !== undefined) await tool('delete_component', { uid: entry.uid })
  }
}

export { publish, clean }
export type { Content, ComponentSpec, AttributeSpec, AttributeType, NodeSpec }
