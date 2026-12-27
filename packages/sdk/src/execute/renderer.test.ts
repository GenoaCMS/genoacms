import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { JSDOM } from 'jsdom'
import { hoistGenoa, defineRenderer } from '../index.js'
import { prebuiltNode, dynamicNode, builtFor, compositionOf } from '../../test/compositions.js'

/** SDK.RENDER-3: the renderer contract, with a `mount` that builds plain DOM in place of a framework. */

interface Node_ { name: string, values: unknown, slots: unknown[] }
interface View {
  render: (node: unknown) => Promise<{ ok: boolean, value?: Node }>
  report: (failure: { component: string, reason: string }) => void
}
type Mount = (component: string, node: Node_, host: Element, view: View) => (() => void) | void

let host: Document

beforeEach(() => {
  host = new JSDOM('<!doctype html><body></body>').window.document
  vi.stubGlobal('document', host)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const rendererOf = (mount: Mount, names: string[]) => defineRenderer({
  components: Object.fromEntries(names.map(name => [name, name])),
  mount: mount as never
})

const appended = (parent: Element, tag: string): Element => {
  const child = parent.ownerDocument.createElement(tag)
  parent.appendChild(child)
  return child
}

/** A dynamic component that holds its first slot in a `section`. */
const sectionLoader = async () => ({
  default: (children: Node[], _net: unknown, _bridge: unknown, dom: { element: (tag: string) => Element }) => {
    const section = dom.element('section')
    section.append(...children)
    return section
  }
})

describe('the renderer contract', () => {
  it('SDK.RENDER-3: each prebuilt node is mounted into a contents element', async () => {
    const mounted: Array<{ component: string, node: Node_, host: Element, view: View }> = []
    const components = rendererOf((component, node, element, view) => {
      mounted.push({ component, node, host: element, view })
    }, ['Hero', 'Card'])
    const root = prebuiltNode('Hero', { body: [prebuiltNode('Card')] }, ['body'])
    const genoa = await hoistGenoa({ components } as never)

    const rendered = await (genoa as any).render(compositionOf(root))

    expect(rendered).toMatchObject({ ok: true })
    expect(mounted).toHaveLength(1)
    expect(mounted[0].component).toBe('Hero')
    expect(mounted[0].node).toEqual(root)
    expect(mounted[0].host.tagName).toBe('DIV')
    expect((mounted[0].host as HTMLElement).style.display).toBe('contents')
    expect(mounted[0].host.ownerDocument).toBe(host)
  })

  it('SDK.RENDER-3: prebuilt and dynamic nodes nest to any depth', async () => {
    const pending: Array<Promise<unknown>> = []
    const components = rendererOf((component, node, element, view) => {
      if (component === 'Leaf') { appended(element, 'em'); return }
      const main = appended(element, 'main')
      const [child] = (node.values as { body: unknown[] }).body
      pending.push(view.render(child).then(result => { main.appendChild(result.value!) }))
    }, ['Root', 'Leaf'])
    const middle = dynamicNode('Middle', [[prebuiltNode('Leaf')]], [0])
    const root = prebuiltNode('Root', { body: [middle] }, ['body'])
    const genoa = await hoistGenoa({ components, loader: sectionLoader } as never)

    const rendered = await (genoa as any).render(compositionOf(root))
    await Promise.all(pending)

    expect(rendered).toMatchObject({ ok: true })
    expect((rendered.value as Element).querySelector('main section em')).not.toBeNull()
  })

  it('SDK.RENDER-3: a mount that throws leaves the node out', async () => {
    const components = rendererOf((component, _node, element) => {
      if (component === 'Bad') throw new Error('broken mount')
      appended(element, 'em')
    }, ['Good', 'Bad'])
    const root = dynamicNode('Root', [[prebuiltNode('Bad'), prebuiltNode('Good')]], [0])
    const genoa = await hoistGenoa({ components, loader: sectionLoader } as never)

    const rendered = await (genoa as any).render(compositionOf(root))

    expect(rendered).toMatchObject({
      ok: true,
      failures: [{ component: 'Bad', reason: 'component-threw: Error: broken mount' }]
    })
    expect((rendered.value as Element).querySelectorAll('div')).toHaveLength(1)
    expect((rendered.value as Element).querySelector('em')).not.toBeNull()
  })

  it('SDK.RENDER-3: a fault reported later reaches onfailure', async () => {
    const failure = { component: 'Hero', reason: 'component-threw: Error: late' }
    const components = rendererOf((_component, _node, _element, view) => {
      setTimeout(() => { view.report(failure) }, 0)
    }, ['Hero'])
    const onfailure = vi.fn()
    const genoa = await hoistGenoa({ components } as never)

    const rendered = await (genoa as any).render(compositionOf(prebuiltNode('Hero')), { onfailure })
    await new Promise(resolve => setTimeout(resolve, 5))

    expect(rendered).toMatchObject({ ok: true })
    expect(onfailure).toHaveBeenCalledWith(failure)
  })

  it('SDK.RENDER-3: unmount calls every Unmount once', async () => {
    const unmounts: Array<ReturnType<typeof vi.fn>> = []
    const components = rendererOf(() => {
      const unmount = vi.fn()
      unmounts.push(unmount)
      return unmount
    }, ['First', 'Second'])
    const root = dynamicNode('Root', [[prebuiltNode('First'), prebuiltNode('Second')]], [0])
    const genoa = await hoistGenoa({ components, loader: sectionLoader } as never)

    const rendered = await (genoa as any).render(compositionOf(root))
    rendered.unmount()
    rendered.unmount()

    expect(unmounts).toHaveLength(2)
    for (const unmount of unmounts) expect(unmount).toHaveBeenCalledTimes(1)
  })

  it('SDK.RENDER-3: unmount reaches the mounts made through view.render', async () => {
    const unmounts: Array<ReturnType<typeof vi.fn>> = []
    const pending: Array<Promise<unknown>> = []
    const components = rendererOf((component, node, element, view) => {
      const unmount = vi.fn()
      unmounts.push(unmount)
      if (component === 'Root') {
        const [child] = (node.values as { body: unknown[] }).body
        pending.push(view.render(child).then(result => { element.appendChild(result.value!) }))
      }
      return unmount
    }, ['Root', 'Leaf'])
    const root = prebuiltNode('Root', { body: [prebuiltNode('Leaf')] }, ['body'])
    const genoa = await hoistGenoa({ components } as never)

    const rendered = await (genoa as any).render(compositionOf(root))
    await Promise.all(pending)
    rendered.unmount()
    rendered.unmount()

    expect(unmounts).toHaveLength(2)
    for (const unmount of unmounts) expect(unmount).toHaveBeenCalledTimes(1)
  })

  it('SDK.RENDER-3: a fault reported during mount is in failures', async () => {
    const failure = { component: 'Hero', reason: 'component-threw: Error: early' }
    const components = rendererOf((_component, _node, _element, view) => {
      view.report(failure)
    }, ['Hero'])
    const onfailure = vi.fn()
    const genoa = await hoistGenoa({ components } as never)

    const rendered = await (genoa as any).render(compositionOf(prebuiltNode('Hero')), { onfailure })

    expect(rendered).toMatchObject({ ok: true })
    expect(rendered.failures).toEqual([failure])
    expect(onfailure).toHaveBeenCalledTimes(1)
    expect(onfailure).toHaveBeenCalledWith(failure)
  })

  it('SDK.RENDER-3, SDK.INIT-2: a mount host is not made in the granted document', async () => {
    const documentOf = (): Document => new JSDOM('<!doctype html><body></body>').window.document
    const granted = documentOf()
    const target = documentOf()
    const hosts: Element[] = []
    const components = rendererOf((_component, _node, element) => { hosts.push(element) }, ['Hero'])
    const genoa = await hoistGenoa({ components, grants: { document: granted } } as never)

    const rendered = await (genoa as any).render(compositionOf(prebuiltNode('Hero')))

    expect(hosts[0].ownerDocument).toBe(host)
    target.body.append(rendered.value as Node)
    expect(hosts[0].ownerDocument).toBe(target)
  })

  it('SDK.RENDER-3: a plain record with a mount key is not a renderer', async () => {
    const built = { nodeType: 1, nodeName: 'DIV' } as unknown as Node
    const mount = vi.fn((_props: unknown) => built)
    const genoa = await hoistGenoa({ components: { mount } } as never)

    const rendered = await (genoa as any).render(compositionOf(prebuiltNode('mount')))

    expect(mount).toHaveBeenCalledTimes(1)
    expect(mount).toHaveBeenCalledWith({})
    expect(rendered).toMatchObject({ ok: true })
    expect(rendered.value).toBe(built)
  })

  it('SDK.RENDER-3: view refuses an unregistered component', async () => {
    const components = rendererOf(() => {}, ['Hero'])
    const root = prebuiltNode('Hero', { body: [prebuiltNode('Card')] }, ['body'])
    const genoa = await hoistGenoa({ components } as never)

    const viewed = (genoa as any).view(compositionOf(root))

    expect(viewed.ok).toBe(false)
    expect(viewed.reason).toMatch(/^component-not-supplied: .*'Card'/)
  })

  it('SDK.RENDER-3: view refuses a failed composition with its reason', async () => {
    const reason = "composition-absent: nothing is published as 'home'"
    const genoa = await hoistGenoa({ components: rendererOf(() => {}, []) } as never)

    const viewed = (genoa as any).view({ ok: false, name: 'home', kind: 'absent', reason })

    expect(viewed).toEqual({ ok: false, reason })
  })

  it('SDK.RENDER-3, SDK.RENDER-1: without a document a prebuilt node fails', async () => {
    vi.unstubAllGlobals()
    const genoa = await hoistGenoa({ components: rendererOf(() => {}, ['Hero']) } as never)

    const rendered = await (genoa as any).render(compositionOf(prebuiltNode('Hero')))

    expect(rendered.ok).toBe(false)
    expect(rendered.reason).toMatch(/^no-document: /)
  })
})

describe('a renderer\'s runtimes', () => {
  const module = () => builtFor(dynamicNode('Wasm'), 'wasm')

  const runtimeRenderer = (mountRuntime: unknown, components: Record<string, string> = {}) => defineRenderer({
    components,
    mount: ((_component: string, _node: unknown, element: Element) => { appended(element, 'em') }) as never,
    runtimes: { wasm: 'PixelCanvas' },
    mountRuntime
  } as never)

  it.fails('SDK.RENDER-3: a renderer mounts a runtime', async () => {
    const unmount = vi.fn()
    const mountRuntime = vi.fn((_component: string, _props: Record<string, unknown>, _host: Element, _view: View) => unmount)
    const genoa = await hoistGenoa({ components: runtimeRenderer(mountRuntime) } as never) as any

    const rendered = await genoa.render(compositionOf(module()), { passthrough: { locale: 'cs' } })
    expect(rendered.ok).toBe(true)
    rendered.unmount()
    rendered.unmount()

    expect(mountRuntime).toHaveBeenCalledTimes(1)
    const [component, props, element, view] = mountRuntime.mock.calls[0]
    expect(component).toBe('PixelCanvas')
    expect(props.node).toEqual(module())
    expect(props.passthrough).toEqual({ locale: 'cs' })
    expect(typeof props.onfailure).toBe('function')
    expect(element.tagName).toBe('DIV')
    expect((element as HTMLElement).style.display).toBe('contents')
    expect(typeof view.render).toBe('function')
    expect(unmount).toHaveBeenCalledTimes(1)
  })

  it.fails('SDK.RENDER-3: runtimes need mountRuntime', () => {
    const define = (): unknown => defineRenderer({ components: {}, mount: () => {}, runtimes: { wasm: 'PixelCanvas' } } as never)

    expect(define).toThrow(TypeError)
    expect(define).toThrow(/^runtimes need mountRuntime$/)
  })

  it.fails('SDK.RENDER-3: a mountRuntime that throws leaves the node out', async () => {
    const mountRuntime = (): never => { throw new Error('broken mount') }
    const components = runtimeRenderer(mountRuntime, { Good: 'Good' })
    const genoa = await hoistGenoa({ components, loader: sectionLoader } as never) as any
    const root = dynamicNode('Root', [[module(), prebuiltNode('Good')]], [0])

    const rendered = await genoa.render(compositionOf(root))

    expect(rendered.ok).toBe(true)
    expect(rendered.failures).toEqual([{ component: 'Wasm', reason: 'component-threw: Error: broken mount' }])
    expect((rendered.value as Element).querySelectorAll('em')).toHaveLength(1)
  })
})
