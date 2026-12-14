import { isGuardExhausted } from '@genoacms/internal/guards'
import { facadeFor, inertDocumentFrom, hostDocument, unavailable, type DomFacade } from './dom.js'
import { loadModule, entryFunction, type ModuleLoader } from './module.js'
import { missingComponents } from './resolve.js'
import { isRenderer, type ComponentRenderer, type PageView, type Viewed, type Unmount } from './renderer.js'
import type { ResolvedNode, ResolvedPrebuiltNode, ResolvedDynamicNode } from './resolve.js'
import type { Fetch } from './grants.js'
import type { Page } from '../page.js'

/**
 * Rendering a resolved page into DOM.
 *
 * ## One of several renderers, and the one every consumer needs some of
 *
 * Resolution does everything that is not framework-specific: verifying each node's publication,
 * checking it against the pin, and binding the page's values to what the component takes.
 * This file is what turns that into a document — and it is not the only thing that can. A framework
 * renders the same resolved tree with its own components, through a `ComponentRenderer`.
 *
 * Every framework still needs **this**, though, for two reasons. A **dynamic** component is compiled to
 * a function that returns a DOM node and takes its slot as `Node[]`, so a framework meeting one hands
 * the whole subtree here and places what comes back. And a consumer with no framework at all has
 * nothing else.
 *
 * ## A rendered child is a `Node`
 *
 * A component is a function returning a DOM node — a prebuilt one takes one props object, a dynamic
 * one takes its values positionally (RND-1); a slot arrives as `readonly Node[]`, already rendered. That is deliberately the smallest thing every browser
 * framework can accept without the SDK adopting one.
 *
 * ## What can fail here, and what cannot
 *
 * Only one kind of thing: **a verified artifact whose code will not run.** A bundle that throws while
 * evaluating, one with no default export, a component that raises, a component that returns something
 * that is not a node. All of them are an author's mistake rather than a fact about the documents, so
 * each fails **its own node only** — the node contributes nothing to its parent's slot and is
 * reported in `failures`. Nothing is invented in its place, because a stand-in would put content on
 * the page that no component produced.
 *
 * A component stopped by its own **runtime guard** is contained the same way and reported apart. The
 * two are different events: one is a bug, the other is a bound doing what it was compiled to do, and
 * a consumer deciding whether a page is worth showing wants to know which it met.
 *
 * Everything that fails the *page* was already decided by resolution. The one exception is a
 * component this consumer has not supplied — that is a fact about the consumer, not the documents,
 * and it is checked up front so the page is refused rather than rendered with a hole.
 *
 * The root is where the two rules meet: if the root's own code will not run there is no page, so it
 * is reported as a page-level failure carrying the reason the node gave.
 */

/** A prebuilt component: given its props, keyed by prop name, it returns a node (RND-1). */
type ComponentFunction = (props: never) => unknown

/** A dynamic component's entry: given its values in parameter order, it returns a node (RND-2). */
type DynamicFunction = (...args: never[]) => unknown

/**
 * The consumer's own components, by name.
 *
 * Keyed by the name in the **publication**, which is the one bound to the pin and therefore stable:
 * a publication is immutable, so the name it was released under never changes. A node's `component`
 * carries whatever the component was called when the *page* was built, and renaming a component
 * between publishing it and building a page makes the two differ legitimately.
 */
type PrebuiltComponents = Record<string, ComponentFunction>

/** The options of `renderResolved`. */
interface RenderOptions {
  /** Prebuilt components this consumer supplies. See `PrebuiltComponents`. */
  components?: PrebuiltComponents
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
   * handed to a component, which receives a facade bound to an inert document created from it.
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
 * A rendered page, and everything that went wrong inside it that did not stop it.
 *
 * `failures` is empty on an ordinary render and is **not** an error channel — a page with one failing
 * component is still a page, and what that is worth is the consumer's to decide. `unmount` removes
 * what a framework mounted.
 */
type Rendered =
  | { ok: true, value: Node, failures: NodeFailure[], unmount: Unmount }
  | { ok: false, reason: string }

/** Everything one render is made with. */
interface RenderSettings {
  components: PrebuiltComponents | ComponentRenderer
  passthrough: Record<string, unknown>
  document?: Document
  fetch?: Fetch
  loader?: ModuleLoader
  onfailure?: (failure: NodeFailure) => void
}

/** A single node's answer: rendered, or the reason its code would not run. */
type NodeRendered =
  | { ok: true, value: Node }
  | { ok: false, reason: string }

/** A component this renderer can call, or why it cannot be reached. */
type Callable<Component> =
  | { ok: true, value: Component }
  | { ok: false, reason: string }

/** What the renders made for one call share. One module per publication (RND-2). */
interface Session {
  settings: RenderSettings
  modules: Map<string, Promise<Callable<DynamicFunction>>>
}

/** RND-3: the mounts and faults of one render, which its parents own too. */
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

/** RND-2: the inert document one render builds dynamic nodes in, made on first use. */
class Workshop {
  #inert: Document | undefined
  #facade: DomFacade | undefined

  constructor (readonly host: Document | undefined) {}

  facade (): DomFacade {
    this.#facade ??= this.#newFacade()
    return this.#facade
  }

  /**
   * Children moved into the document a dynamic component's own nodes live in: one built from the
   * page's document would lead its parent to `window`.
   */
  given (children: Node[]): Node[] {
    this.facade()
    const inert = this.#inert
    if (inert === undefined) return children
    return children.map(child => child.ownerDocument === inert ? child : inert.adoptNode(child))
  }

  /** A finished tree, moved out of the inert document when it was built there. */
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

/**
 * The entry function of a published bundle.
 *
 * Evaluating a module and reaching its default export are both ways a **verified** artifact turns out
 * to be unrunnable, so both are contained to the node.
 */
const dynamicComponent = async (code: string, loader?: ModuleLoader): Promise<Callable<DynamicFunction>> => {
  const loaded = await loadModule(code, loader)
  if (!loaded.ok) return { ok: false, reason: loaded.reason }

  const entry = entryFunction(loaded.value)
  if (!entry.ok) return { ok: false, reason: entry.reason }
  return { ok: true, value: entry.value }
}

/**
 * Why a component stopped.
 *
 * A guard trip is recognized by the error's shape rather than by `instanceof`: a consumer may run
 * components in a worker or a sandboxed iframe, where `Error` is a different constructor and the
 * check would answer `false` for a genuine trip.
 */
const reasonFor = (error: unknown): string =>
  isGuardExhausted(error)
    ? `guard-exhausted: ${error.guard} (limit ${error.limit})`
    : `component-threw: ${String(error)}`

/** Calls a component, containing whatever it does wrong to the node that named it. */
const invoke = (call: () => unknown, node: ResolvedNode): NodeRendered => {
  let result: unknown
  try {
    result = call()
  } catch (error) {
    return contain(reasonFor(error))
  }
  if (!isNode(result)) {
    return contain(`component-returned-not-a-node: '${node.component}' returned ${typeof result}`)
  }
  return { ok: true, value: result }
}

const componentOf = (components: RenderSettings['components'], name: string): unknown =>
  isRenderer(components) ? components.components[name] : components[name]

const absentReason = (names: string[]): string | undefined => {
  if (names.length === 0) return undefined
  const listed = names.map(name => `'${name}'`).join(', ')
  return `component-not-supplied: this page uses ${listed}, which this consumer did not supply`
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

/**
 * Why a page cannot be rendered with what the consumer supplied. Asked before anything renders: every
 * node of a missing component would fail identically, and containment is for an author's bug.
 */
const pageRefusal = (root: ResolvedNode, components: RenderSettings['components']): string | undefined =>
  isRenderer(components) ? rendererRefusal(root, components) : recordRefusal(root, components)

const reportFailure = (session: Session, failure: NodeFailure, scope?: RenderScope): void => {
  scope?.record(failure)
  session.settings.onfailure?.(failure)
}

// RND-3
const viewOf = <C>(session: Session, scope?: RenderScope): PageView<C> => ({
  componentFor: node => componentOf(session.settings.components, node.name) as C,
  render: async node => await renderScoped(node, session, new RenderScope(scope)),
  report: failure => reportFailure(session, failure, scope)
})

/** A slot's children, in order, with any whose code would not run left out. */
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

// RND-1, RND-2
const renderDynamic = async (node: ResolvedDynamicNode, rendering: Rendering): Promise<NodeRendered> => {
  const component = await moduleFor(node, rendering.session)
  if (!component.ok) return component

  const { fetch, passthrough } = rendering.session.settings
  const values = await argumentsFor(node, rendering)
  // The reserved parameters, in the order the compiler emits them. The bridge is left undefined, so
  // the artifact's own default runs, which holds the signed allowlist.
  const reserved = [fetch, undefined, rendering.workshop.facade(), passthrough]
  const call = component.value as (...args: unknown[]) => unknown
  return invoke(() => call(...values, ...reserved), node)
}

// RND-1
const renderCalled = async (node: ResolvedPrebuiltNode, rendering: Rendering): Promise<NodeRendered> => {
  const component = componentOf(rendering.session.settings.components, node.name)
  const props = await propsFor(node, rendering)
  const call = component as (props: Record<string, unknown>) => unknown
  return invoke(() => call(props), node)
}

/** A framework cannot mount at once while the caller of `render` is itself rendering. */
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

const mountInto = (
  host: Element, node: ResolvedPrebuiltNode, renderer: ComponentRenderer, { session, scope }: Rendering
): NodeRendered => {
  try {
    const unmount = renderer.mount(renderer.components[node.name], node, host, viewOf(session, scope))
    if (typeof unmount === 'function') scope.own(once(unmount))
  } catch (error) {
    return contain(`component-threw: ${String(error)}`)
  }
  return { ok: true, value: host }
}

// RND-3
const renderMounted = async (
  node: ResolvedPrebuiltNode, renderer: ComponentRenderer, rendering: Rendering
): Promise<NodeRendered> => {
  await callerStackUnwound()
  const host = mountHost()
  if (host === undefined) return contain('no-document: a prebuilt component needs a document to mount in')
  return mountInto(host, node, renderer, rendering)
}

const renderPrebuilt = async (node: ResolvedPrebuiltNode, rendering: Rendering): Promise<NodeRendered> => {
  const { components } = rendering.session.settings
  return isRenderer(components)
    ? await renderMounted(node, components, rendering)
    : await renderCalled(node, rendering)
}

/** One node, with its children rendered first: a component is handed its slot already rendered. */
const renderNode = async (node: ResolvedNode, rendering: Rendering): Promise<NodeRendered> => {
  const rendered = node.type === 'prebuilt'
    ? await renderPrebuilt(node, rendering)
    : await renderDynamic(node, rendering)
  if (!rendered.ok) {
    reportFailure(rendering.session, { component: node.component, reason: rendered.reason }, rendering.scope)
  }
  return rendered
}

const answerWith = (value: Node, scope: RenderScope): Rendered =>
  ({ ok: true, value, failures: scope.failures, unmount: () => { scope.unmount() } })

/** A failed render hands out no `unmount`, so what it mounted is removed here. */
const discarded = (scope: RenderScope, reason: string): Rendered => {
  scope.unmount()
  return { ok: false, reason }
}

const renderScoped = async (root: ResolvedNode, session: Session, scope: RenderScope): Promise<Rendered> => {
  const refusal = pageRefusal(root, session.settings.components)
  if (refusal !== undefined) return { ok: false, reason: refusal }

  const workshop = new Workshop(hostDocument(session.settings.document))
  const rendered = await renderNode(root, { session, scope, workshop })
  scope.answer()
  // A component that will not run fails only its own node, and when that node is the root there is
  // no page left to return.
  return rendered.ok ? answerWith(workshop.placed(rendered.value), scope) : discarded(scope, rendered.reason)
}

const sessionOf = (settings: RenderSettings): Session => ({ settings, modules: new Map() })

const renderPageNode = async (root: ResolvedNode, settings: RenderSettings): Promise<Rendered> =>
  await renderScoped(root, sessionOf(settings), new RenderScope())

// RND-3
const viewPage = <C>(page: Page, settings: RenderSettings): Viewed<C> => {
  if (!page.ok) return { ok: false, reason: page.reason }
  const refusal = pageRefusal(page.root, settings.components)
  if (refusal !== undefined) return { ok: false, reason: refusal }
  return { ok: true, root: page.root, view: viewOf<C>(sessionOf(settings)) }
}

/** Renders a resolved node outside a hoist, with a record of components and no grant but the given ones. */
const renderResolved = async (
  root: ResolvedNode,
  { components = {}, passthrough = {}, ...options }: RenderOptions = {}
): Promise<Rendered> => await renderPageNode(root, { ...options, components, passthrough })

export { renderResolved, renderPageNode, viewPage, isNode }
export type {
  Rendered, RenderOptions, RenderSettings, RenderCallOptions, PrebuiltComponents, ComponentFunction,
  NodeFailure
}
