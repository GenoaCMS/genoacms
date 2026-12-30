import { isGuardExhausted } from '@genoacms/internal/guards'
import { facadeFor, inertDocumentFrom, hostDocument, unavailable, type DomFacade } from './dom.js'
import { loadModule, entryFunction, type ModuleLoader } from './module.js'
import { missingComponents, missingRuntimes, runsElsewhere } from './resolve.js'
import { RunFailure } from './failure.js'
import {
  isRenderer, registeredRuntimes,
  type ComponentRenderer, type CompositionView, type RuntimeProps, type Viewed, type Unmount
} from './renderer.js'
import type { ResolvedNode, ResolvedPrebuiltNode, ResolvedDynamicNode } from './resolve.js'
import type { Fetch } from './grants.js'
import type { Composition } from '../composition.js'

// SDK.RENDER-1, SDK.RENDER-2, SDK.RENDER-3, SDK.D-2

/** A prebuilt component: given its props, keyed by prop name, it returns a node (SDK.RENDER-1). */
type ComponentFunction = (props: never) => unknown

// SDK.RENDER-2
type DynamicFunction = (...args: never[]) => unknown

/**
 * The consumer's own components, by name.
 *
 * Keyed by the name in the **publication**, which is the one bound to the pin and therefore stable:
 * a publication is immutable, so the name it was released under never changes. A node's `component`
 * carries whatever the component was called when the *composition* was built, and renaming a component
 * between publishing it and building a composition makes the two differ legitimately.
 */
type PrebuiltComponents = Record<string, ComponentFunction>

/**
 * How a build for another platform than `web-esmodule` becomes a DOM node: given the resolved node, everything
 * below it included (SDK.RENDER-4).
 */
type RuntimeFunction = (node: ResolvedDynamicNode, context: {
  document: Document
  passthrough: Record<string, unknown>
  onfailure: (failure: NodeFailure) => void
}) => Node | Promise<Node>

/** The options of `renderResolved`. */
interface RenderOptions {
  /** Prebuilt components this consumer supplies. See `PrebuiltComponents`. */
  components?: PrebuiltComponents
  /** How the builds of other platforms are shown, by platform. See `RuntimeFunction`. */
  runtimes?: Record<string, RuntimeFunction>
  /** How source text becomes a module. See `ModuleLoader`. */
  loader?: ModuleLoader
  /**
   * What this application makes available to every dynamic component it renders, by reference, as
   * their last argument. The components receiving it were compiled by the CMS and this application
   * has almost certainly never read them, so anything placed here is granted to code nobody here
   * reviewed. It is never signed and never part of a document.
   */
  passthrough?: Record<string, unknown>
  /**
   * The document dynamic components' nodes are made for, the page's own when absent. It is never
   * handed to a component written in the CMS, which receives a facade bound to an inert document
   * created from it. A runtime's function is given it.
   */
  document?: Document
  /**
   * What a component's data bridge actually calls, behind the origins the CMS signed into its
   * bundle. No network when absent.
   */
  fetch?: Fetch
}

/** A node that was resolved and verified, and whose code still would not run. */
interface NodeFailure {
  /** The component the node named, so the report says which one. */
  component: string
  reason: string
}

/** What one `render` or `view` call may change. */
interface RenderCallOptions {
  /** Shallow-merged over the hoisted `passthrough` for this call. */
  passthrough?: Record<string, unknown>
  onfailure?: (failure: NodeFailure) => void
}

/**
 * A rendered composition, and everything that went wrong inside it that did not stop it.
 *
 * `failures` is empty on an ordinary render and is **not** an error channel — a composition with one failing
 * component is still a composition, and what that is worth is the consumer's to decide. `unmount` removes
 * what a framework mounted.
 */
type Rendered =
  | { ok: true, value: Node, failures: NodeFailure[], unmount: Unmount }
  | { ok: false, reason: string }

interface RenderSettings {
  components: PrebuiltComponents | ComponentRenderer
  runtimes?: Record<string, RuntimeFunction>
  passthrough: Record<string, unknown>
  document?: Document
  fetch?: Fetch
  loader?: ModuleLoader
  onfailure?: (failure: NodeFailure) => void
}

// SDK.RENDER-1
type NodeRendered =
  | { ok: true, value: Node }
  | { ok: false, reason: string }

type Callable<Component> =
  | { ok: true, value: Component }
  | { ok: false, reason: string }

// SDK.RENDER-2
interface Session {
  settings: RenderSettings
  modules: Map<string, Promise<Callable<DynamicFunction>>>
}

// SDK.RENDER-3
class RenderScope {
  readonly failures: NodeFailure[] = []
  readonly #unmounts: Unmount[] = []
  #answered = false

  constructor (readonly parent?: RenderScope) {}

  own (unmount: Unmount): void {
    this.#unmounts.push(unmount)
    this.parent?.own(unmount)
  }

  record (failure: NodeFailure): void {
    if (!this.#answered) this.failures.push(failure)
    this.parent?.record(failure)
  }

  answer (): void {
    this.#answered = true
  }

  unmount (): void {
    for (const unmount of this.#unmounts.splice(0)) unmount()
  }
}

// SDK.RENDER-2
class Workshop {
  #inert: Document | undefined
  #facade: DomFacade | undefined

  constructor (readonly host: Document | undefined) {}

  facade (): DomFacade {
    this.#facade ??= this.#newFacade()
    return this.#facade
  }

  // SDK.RENDER-2, COMPONENTS.F-24
  given (children: Node[]): Node[] {
    this.facade()
    const inert = this.#inert
    if (inert === undefined) return children
    return children.map(child => child.ownerDocument === inert ? child : inert.adoptNode(child))
  }

  // SDK.RENDER-2
  placed (node: Node): Node {
    if (this.host === undefined || this.#inert === undefined) return node
    return node.ownerDocument === this.#inert ? this.host.adoptNode(node) : node
  }

  #newFacade (): DomFacade {
    if (this.host === undefined) return unavailable()
    this.#inert = inertDocumentFrom(this.host)
    return facadeFor(this.#inert)
  }
}

interface Rendering {
  session: Session
  scope: RenderScope
  workshop: Workshop
}

const contain = (reason: string): NodeRendered => ({ ok: false, reason })

/**
 * Whether a value is a DOM node, asked by shape rather than by `instanceof Node`.
 *
 * **Deliberate, and not laxity.** A consumer may execute components somewhere other than the
 * page's own realm — a worker, a sandboxed iframe — and a node built there is a perfectly good node
 * that `instanceof` answers `false` for, because the constructor it came from is a different object.
 * Refusing those would refuse exactly the placement the SDK was designed to allow.
 */
const isNode = (value: unknown): value is Node => {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as { nodeType?: unknown, nodeName?: unknown }
  return typeof candidate.nodeType === 'number' && typeof candidate.nodeName === 'string'
}

// SDK.RENDER-2, SDK.D-2
const dynamicComponent = async (code: string, loader?: ModuleLoader): Promise<Callable<DynamicFunction>> => {
  const loaded = await loadModule(code, loader)
  if (!loaded.ok) return { ok: false, reason: loaded.reason }

  const entry = entryFunction(loaded.value)
  if (!entry.ok) return { ok: false, reason: entry.reason }
  return { ok: true, value: entry.value }
}

// SDK.RENDER-1, SDK.RENDER-5, SDK.D-21
const reasonFor = (error: unknown): string => {
  if (error instanceof RunFailure) return error.message
  return isGuardExhausted(error)
    ? `guard-exhausted: ${error.guard} (limit ${error.limit})`
    : `component-threw: ${String(error)}`
}

const returnedNode = (result: unknown, node: ResolvedNode): NodeRendered =>
  isNode(result)
    ? { ok: true, value: result }
    : contain(`component-returned-not-a-node: '${node.component}' returned ${typeof result}`)

// SDK.RENDER-1, SDK.D-2
const invoke = (call: () => unknown, node: ResolvedNode): NodeRendered => {
  try {
    return returnedNode(call(), node)
  } catch (error) {
    return contain(reasonFor(error))
  }
}

// SDK.RENDER-4
const invokeAwaited = async (call: () => unknown, node: ResolvedNode): Promise<NodeRendered> => {
  try {
    return returnedNode(await call(), node)
  } catch (error) {
    return contain(reasonFor(error))
  }
}

const componentOf = (components: RenderSettings['components'], name: string): unknown =>
  isRenderer(components) ? components.components[name] : components[name]

const absentReason = (names: string[]): string | undefined => {
  if (names.length === 0) return undefined
  const listed = names.map(name => `'${name}'`).join(', ')
  return `component-not-supplied: this composition uses ${listed}, which this consumer did not supply`
}

const rendererRefusal = (root: ResolvedNode, { components }: ComponentRenderer): string | undefined => {
  const registered = Object.keys(components).filter(name => components[name] !== undefined)
  return absentReason(missingComponents(root, registered))
}

const recordRefusal = (root: ResolvedNode, components: PrebuiltComponents): string | undefined => {
  const callable = Object.keys(components).filter(name => typeof components[name] === 'function')
  const missing = missingComponents(root, callable)
  const uncallable = missing.filter(name => Object.hasOwn(components, name))
  if (uncallable.length === 0) return absentReason(missing)
  const described = uncallable.map(name => `'${name}' is ${typeof components[name]}`).join(', ')
  return `component-not-a-function: ${described}`
}

// SDK.RENDER-1, SDK.RESOLVE-2
const componentRefusal = (root: ResolvedNode, components: RenderSettings['components']): string | undefined =>
  isRenderer(components) ? rendererRefusal(root, components) : recordRefusal(root, components)

// SDK.RENDER-4
const runtimeRefusal = (root: ResolvedNode, { components, runtimes }: RenderSettings): string | undefined => {
  const [platform] = missingRuntimes(root, registeredRuntimes(components, runtimes))
  return platform === undefined ? undefined : `runtime-not-registered: ${platform}`
}

const compositionRefusal = (root: ResolvedNode, settings: RenderSettings): string | undefined =>
  componentRefusal(root, settings.components) ?? runtimeRefusal(root, settings)

const reportFailure = (session: Session, failure: NodeFailure, scope?: RenderScope): void => {
  scope?.record(failure)
  session.settings.onfailure?.(failure)
}

// SDK.RENDER-3
const viewOf = <C>(session: Session, scope?: RenderScope): CompositionView<C> => ({
  componentFor: node => componentOf(session.settings.components, node.name) as C,
  render: async node => await renderScoped(node, session, new RenderScope(scope)),
  report: failure => reportFailure(session, failure, scope)
})

// SDK.RENDER-1
const renderChildren = async (children: readonly ResolvedNode[], rendering: Rendering): Promise<Node[]> => {
  const rendered: Node[] = []
  for (const child of children) {
    const node = await renderNode(child, rendering)
    if (node.ok) rendered.push(node.value)
  }
  return rendered
}

const propsFor = async (node: ResolvedPrebuiltNode, rendering: Rendering): Promise<Record<string, unknown>> => {
  const props: Record<string, unknown> = {}
  for (const [prop, value] of Object.entries(node.values)) {
    props[prop] = node.slots.includes(prop)
      ? await renderChildren(value as readonly ResolvedNode[], rendering)
      : value
  }
  return props
}

const argumentsFor = async (node: ResolvedDynamicNode, rendering: Rendering): Promise<unknown[]> => {
  const values: unknown[] = []
  for (const [index, value] of node.values.entries()) {
    values.push(node.slots.includes(index)
      ? rendering.workshop.given(await renderChildren(value as readonly ResolvedNode[], rendering))
      : value)
  }
  return values
}

const moduleFor = async (node: ResolvedDynamicNode, session: Session): Promise<Callable<DynamicFunction>> => {
  const key = `${node.uid}/${node.publicationId}`
  const remembered = session.modules.get(key)
  if (remembered !== undefined) return await remembered

  const loading = dynamicComponent(node.executable.executableCode, session.settings.loader)
  session.modules.set(key, loading)
  return await loading
}

// SDK.RENDER-1, SDK.RENDER-2
const renderDynamic = async (node: ResolvedDynamicNode, rendering: Rendering): Promise<NodeRendered> => {
  const component = await moduleFor(node, rendering.session)
  if (!component.ok) return component

  const { fetch, passthrough } = rendering.session.settings
  const values = await argumentsFor(node, rendering)
  // SDK.RENDER-2, SDK.INIT-2
  const reserved = [fetch, undefined, rendering.workshop.facade(), passthrough]
  const call = component.value as (...args: unknown[]) => unknown
  return invoke(() => call(...values, ...reserved), node)
}

// SDK.RENDER-1
const renderCalled = async (node: ResolvedPrebuiltNode, rendering: Rendering): Promise<NodeRendered> => {
  const component = componentOf(rendering.session.settings.components, node.name)
  const props = await propsFor(node, rendering)
  const call = component as (props: Record<string, unknown>) => unknown
  return invoke(() => call(props), node)
}

// SDK.RENDER-3
const callerStackUnwound = async (): Promise<void> => { await Promise.resolve() }

const mountHost = (): Element | undefined => {
  const element = hostDocument()?.createElement('div')
  if (element !== undefined) element.style.display = 'contents'
  return element
}

const once = (unmount: Unmount): Unmount => {
  let called = false
  return () => {
    if (called) return
    called = true
    unmount()
  }
}

// SDK.RENDER-3
type Mounting = (host: Element, view: CompositionView<unknown>) => Unmount | void

const mountInto = (host: Element, mounting: Mounting, { session, scope }: Rendering): NodeRendered => {
  try {
    const unmount = mounting(host, viewOf(session, scope))
    if (typeof unmount === 'function') scope.own(once(unmount))
  } catch (error) {
    return contain(`component-threw: ${String(error)}`)
  }
  return { ok: true, value: host }
}

// SDK.RENDER-3
const mountedInHost = async (mounting: Mounting, needing: string, rendering: Rendering): Promise<NodeRendered> => {
  await callerStackUnwound()
  const host = mountHost()
  if (host === undefined) return contain(`no-document: ${needing} needs a document to mount in`)
  return mountInto(host, mounting, rendering)
}

const renderMounted = async (
  node: ResolvedPrebuiltNode, renderer: ComponentRenderer, rendering: Rendering
): Promise<NodeRendered> =>
  await mountedInHost(
    (host, view) => renderer.mount(renderer.components[node.name], node, host, view),
    'a prebuilt component',
    rendering
  )

const renderPrebuilt = async (node: ResolvedPrebuiltNode, rendering: Rendering): Promise<NodeRendered> => {
  const { components } = rendering.session.settings
  return isRenderer(components)
    ? await renderMounted(node, components, rendering)
    : await renderCalled(node, rendering)
}

// SDK.RENDER-4
const givenToRuntime = ({ session, scope }: Rendering): Pick<RuntimeProps, 'passthrough' | 'onfailure'> => ({
  passthrough: session.settings.passthrough,
  onfailure: failure => reportFailure(session, failure, scope)
})

// SDK.RENDER-4
const renderRuntimeCalled = async (node: ResolvedDynamicNode, rendering: Rendering): Promise<NodeRendered> => {
  const runtime = (rendering.session.settings.runtimes as Record<string, RuntimeFunction>)[node.executable.platform]
  const { host: document } = rendering.workshop
  if (document === undefined) return contain('no-document: a component of another platform needs a document')
  const context = { document, ...givenToRuntime(rendering) }
  return await invokeAwaited(() => runtime(node, context), node)
}

// SDK.RENDER-3, SDK.RENDER-4
const renderRuntimeMounted = async (
  node: ResolvedDynamicNode, renderer: ComponentRenderer, rendering: Rendering
): Promise<NodeRendered> => {
  const component = (renderer.runtimes as Record<string, unknown>)[node.executable.platform]
  const props = { node, ...givenToRuntime(rendering) }
  return await mountedInHost(
    (host, view) => renderer.mountRuntime?.(component, props, host, view),
    'a component of another platform',
    rendering
  )
}

// SDK.RENDER-4
const renderElsewhere = async (node: ResolvedDynamicNode, rendering: Rendering): Promise<NodeRendered> => {
  const { components } = rendering.session.settings
  return isRenderer(components)
    ? await renderRuntimeMounted(node, components, rendering)
    : await renderRuntimeCalled(node, rendering)
}

const renderByPlatform = async (node: ResolvedNode, rendering: Rendering): Promise<NodeRendered> => {
  if (node.type === 'prebuilt') return await renderPrebuilt(node, rendering)
  return runsElsewhere(node)
    ? await renderElsewhere(node, rendering)
    : await renderDynamic(node, rendering)
}

const isElement = (value: Node): value is Element => value.nodeType === 1

// SDK.RENDER-1, SDK.PREVIEW-5
const marked = (node: ResolvedNode, rendered: NodeRendered): NodeRendered => {
  if (node.nodeUid !== undefined && rendered.ok && isElement(rendered.value)) rendered.value.setAttribute('data-genoa-node', node.nodeUid)
  return rendered
}

// SDK.RENDER-1
const renderNode = async (node: ResolvedNode, rendering: Rendering): Promise<NodeRendered> => {
  const rendered = marked(node, await renderByPlatform(node, rendering))
  if (!rendered.ok) {
    reportFailure(rendering.session, { component: node.component, reason: rendered.reason }, rendering.scope)
  }
  return rendered
}

const answerWith = (value: Node, scope: RenderScope): Rendered =>
  ({ ok: true, value, failures: scope.failures, unmount: () => { scope.unmount() } })

// SDK.RENDER-3
const discarded = (scope: RenderScope, reason: string): Rendered => {
  scope.unmount()
  return { ok: false, reason }
}

const renderScoped = async (root: ResolvedNode, session: Session, scope: RenderScope): Promise<Rendered> => {
  const refusal = compositionRefusal(root, session.settings)
  if (refusal !== undefined) return { ok: false, reason: refusal }

  const workshop = new Workshop(hostDocument(session.settings.document))
  const rendered = await renderNode(root, { session, scope, workshop })
  scope.answer()
  // SDK.RENDER-1, SDK.D-2
  return rendered.ok ? answerWith(workshop.placed(rendered.value), scope) : discarded(scope, rendered.reason)
}

const sessionOf = (settings: RenderSettings): Session => ({ settings, modules: new Map() })

const renderCompositionNode = async (root: ResolvedNode, settings: RenderSettings): Promise<Rendered> =>
  await renderScoped(root, sessionOf(settings), new RenderScope())

// SDK.RENDER-3
const viewComposition = <C>(composition: Composition, settings: RenderSettings): Viewed<C> => {
  if (!composition.ok) return { ok: false, reason: composition.reason }
  const refusal = compositionRefusal(composition.root, settings)
  if (refusal !== undefined) return { ok: false, reason: refusal }
  return { ok: true, root: composition.root, view: viewOf<C>(sessionOf(settings)) }
}

/** Renders a resolved node outside a hoist, with a record of components and no grant but the given ones. */
const renderResolved = async (
  root: ResolvedNode,
  { components = {}, passthrough = {}, ...options }: RenderOptions = {}
): Promise<Rendered> => await renderCompositionNode(root, { ...options, components, passthrough })

export { renderResolved, renderCompositionNode, viewComposition, isNode }
export type {
  Rendered, RenderOptions, RenderSettings, RenderCallOptions, PrebuiltComponents, ComponentFunction,
  RuntimeFunction, NodeFailure
}
