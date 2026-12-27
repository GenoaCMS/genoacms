import { describe, it, expect, vi, afterEach } from 'vitest'
import { createApp, createSSRApp, defineComponent, h, inject, onUnmounted, provide, shallowRef, nextTick, type App } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { hoistGenoa } from '@genoacms/sdk'
import {
  card, gallery, compositionOf, prebuiltNode, dynamicNode, asideLoader, readingOrThrowingLoader, textsOf,
  placeholdersIn
} from '../test/compositions.js'

const ENTRY = './index.js'
const PARTS = 'h1, article'

const entry = async () => await import(/* @vite-ignore */ ENTRY) as any

const componentsUsing = (Children: any) => ({
  Gallery: defineComponent({
    props: ['title', 'start', 'end'],
    setup (props) {
      const theme = inject<string | undefined>('theme', undefined)
      return () => h('section', { 'data-theme': theme }, [
        h('h1', props.title),
        h('div', { 'data-start': '' }, [h(Children, { nodes: props.start })]),
        h('div', { 'data-end': '' }, [h(Children, { nodes: props.end })])
      ])
    }
  }),
  Card: defineComponent({
    props: ['label'],
    setup (props) {
      const theme = inject<string | undefined>('theme', undefined)
      return () => h('article', { 'data-theme': theme }, props.label)
    }
  })
})

const hoisted = async (supplied?: Record<string, unknown>, options: Record<string, unknown> = {}) => {
  const { vue, Children } = await entry()
  const components = vue(supplied ?? componentsUsing(Children))
  return await hoistGenoa({ components, ...options } as never) as any
}

/** An application that provides the hoist and a `theme`, and renders `GenoaComposition`. */
const shownBy = async (genoa: unknown, composition: { value: unknown }, props: Record<string, unknown> = {}) => {
  const { provideGenoa, GenoaComposition } = await entry()
  return defineComponent({
    setup () {
      provideGenoa(genoa)
      provide('theme', 'dark')
      return () => h(GenoaComposition, { composition: composition.value, ...props })
    }
  })
}

const apps: App[] = []
const newTarget = (): HTMLElement => document.body.appendChild(document.createElement('div'))

const mountApp = (app: App): HTMLElement => {
  const target = newTarget()
  app.mount(target)
  apps.push(app)
  return target
}

const show = async (genoa: unknown, composition: unknown, props: Record<string, unknown> = {}) => {
  const current = shallowRef(composition)
  const target = mountApp(createApp(await shownBy(genoa, current, props)))
  await nextTick()
  return { target, current }
}

const unregistered = () => compositionOf(prebuiltNode('Missing'))

/** A composition read by name that could not be shown (SDK.RESOLVE-4). */
const absent = () => ({ ok: false, name: 'home', kind: 'absent', reason: "composition-absent: nothing is published as 'home'" })

const compositionNamed = (name: string, root: unknown) => ({ ok: true, name, root })

interface Follow { name: string, show: (draft?: unknown) => void, unfollow: ReturnType<typeof vi.fn> }

/** The hoist with a spied `ondraft`, which keeps each listener so that a test can hand it drafts. */
const followingSpy = (genoa: Record<string, unknown>) => {
  const follows: Follow[] = []
  const ondraft = vi.fn((name: string, show: Follow['show']) => {
    const unfollow = vi.fn()
    follows.push({ name, show, unfollow })
    return unfollow
  })
  return { genoa: { ...genoa, ondraft }, ondraft, follows }
}

const drafted = () => compositionOf(card('drafted'))

/** A mounted `GenoaComposition` whose listener the test holds. */
const showDrafting = async (composition: unknown = gallery(), props: Record<string, unknown> = {}) => {
  const spy = followingSpy(await hoisted())
  const { target, current } = await show(spy.genoa, composition, props)
  const app = apps.at(-1)!
  await vi.waitFor(() => expect(spy.follows).toHaveLength(1))
  const hand = async (draft?: unknown): Promise<void> => {
    spy.follows.at(-1)!.show(draft)
    await nextTick()
  }
  const pass = async (next: unknown): Promise<void> => {
    current.value = next
    await nextTick()
  }
  return { target, app, ...spy, hand, pass }
}

/** The errors an application reports, instead of Vue logging them. */
const errorsOf = (app: App): Error[] => {
  const errors: Error[] = []
  app.config.errorHandler = error => { errors.push(error as Error) }
  app.config.warnHandler = () => {}
  return errors
}

afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('GenoaComposition in Vue', () => {
  it('SDK.FRAMEWORK-1, SDK.FRAMEWORK-2, SDK.J-1d: GenoaComposition renders components with their props and slots', async () => {
    const { target } = await show(await hoisted(), gallery())

    expect(textsOf(target, PARTS)).toEqual(['Voyage', 'one', 'two', 'three'])
    expect(textsOf(target, '[data-start] article')).toEqual(['one', 'two'])
    expect(textsOf(target, '[data-end] article')).toEqual(['three'])
    expect([...target.querySelectorAll('section, article')].map(one => one.getAttribute('data-theme')))
      .toEqual(['dark', 'dark', 'dark', 'dark'])
  })

  it('SDK.FRAMEWORK-1: genoa.render mounts and unmounts a Vue component', async () => {
    const genoa = await hoisted()

    const rendered = await genoa.render(gallery())
    await nextTick()

    expect(rendered).toMatchObject({ ok: true, failures: [] })
    const host = rendered.value as Element
    expect(textsOf(host, PARTS)).toEqual(['Voyage', 'one', 'two', 'three'])

    rendered.unmount()
    await vi.waitFor(() => expect(host.querySelector('section, article')).toBeNull())
  })

  it('SDK.FRAMEWORK-1: a component that throws while rendering is reported', async () => {
    const Broken = defineComponent({ setup () { throw new Error('broken') } })
    const genoa = await hoisted({ Broken })
    const onfailure = vi.fn()

    const rendered = await genoa.render(compositionOf(prebuiltNode('Broken')), { onfailure })

    expect(rendered).toMatchObject({ ok: true, failures: [{ component: 'Broken', reason: 'component-threw: Error: broken' }] })
    expect(onfailure).toHaveBeenCalledTimes(1)
    expect(onfailure).toHaveBeenCalledWith({ component: 'Broken', reason: 'component-threw: Error: broken' })
  })

  it('SDK.FRAMEWORK-1: a child that throws is reported under the mounted node', async () => {
    const { Children } = await entry()
    const Broken = defineComponent({ setup () { throw new Error('broken') } })
    const genoa = await hoisted({ ...componentsUsing(Children), Broken })
    const onfailure = vi.fn()

    const rendered = await genoa.render(gallery([prebuiltNode('Broken')], []), { onfailure })

    expect(rendered).toMatchObject({ ok: true, failures: [{ component: 'Gallery', reason: 'component-threw: Error: broken' }] })
    expect(onfailure).toHaveBeenCalledTimes(1)
    expect(onfailure).toHaveBeenCalledWith({ component: 'Gallery', reason: 'component-threw: Error: broken' })
  })

  it('SDK.FRAMEWORK-2: a prebuilt component\'s own error is the framework\'s', async () => {
    const Broken = defineComponent({ setup () { throw new Error('broken') } })
    const genoa = await hoisted({ Broken })
    const onfailure = vi.fn()
    const app = createApp(await shownBy(genoa, shallowRef(compositionOf(prebuiltNode('Broken'))), { onfailure }))
    const errors = errorsOf(app)

    mountApp(app)

    expect(errors.map(error => error.message)).toContain('broken')
    expect(onfailure).not.toHaveBeenCalled()
  })

  it('SDK.FRAMEWORK-2: a dynamic node is placed as DOM nodes, and a prebuilt child of it mounts', async () => {
    const genoa = await hoisted(undefined, { loader: asideLoader })

    const { target } = await show(genoa, compositionOf(dynamicNode('Panel', [[card('inside')]], [0])))

    await vi.waitFor(() => expect(textsOf(target, '[data-dynamic] article')).toEqual(['inside']))
    const placed = target.querySelector<HTMLElement>('[data-dynamic]')!
    expect(placed.parentElement?.style.display).toBe('contents')
  })

  it('SDK.FRAMEWORK-2: a refused composition renders nothing and calls onrefused', async () => {
    const onrefused = vi.fn()

    const { target } = await show(await hoisted(), unregistered(), { onrefused })

    await vi.waitFor(() => expect(onrefused).toHaveBeenCalledWith(expect.stringMatching(/^component-not-supplied: /)))
    expect(target.textContent).toBe('')
    expect(target.querySelector('section, article')).toBeNull()
  })

  it('SDK.FRAMEWORK-2: a new composition replaces the old', async () => {
    const { target, current } = await show(await hoisted(), gallery())

    current.value = compositionOf(card('fresh'))
    await nextTick()

    await vi.waitFor(() => expect(textsOf(target, PARTS)).toEqual(['fresh']))
    expect(target.querySelector('section')).toBeNull()
  })

  it('SDK.FRAMEWORK-2: a server render has the prebuilt nodes and an empty element for a dynamic one', async () => {
    const genoa = await hoisted()
    const composition = shallowRef(gallery([dynamicNode('Badge', ['x'])]))

    const markup = await renderToString(createSSRApp(await shownBy(genoa, composition)))

    const rendered = new DOMParser().parseFromString(markup, 'text/html').body
    expect(textsOf(rendered, PARTS)).toEqual(['Voyage', 'three'])
    const start = rendered.querySelector('[data-start]')!
    expect(start.textContent).toBe('')
    expect(placeholdersIn(start)).toHaveLength(1)
  })

  it('SDK.FRAMEWORK-2: outside a provided hoist the component fails', async () => {
    const { GenoaComposition } = await entry()
    const app = createApp(GenoaComposition, { composition: gallery() })
    const errors = errorsOf(app)

    mountApp(app)

    expect(errors.map(error => error.message))
      .toContain('genoa-not-provided: GenoaComposition is outside a provided hoist')
  })

  it('SDK.FRAMEWORK-2: without onrefused a refusal reaches console.error', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})

    await show(await hoisted(), unregistered())

    await vi.waitFor(() => expect(error.mock.calls.flat().map(String).join(' '))
      .toContain('component-not-supplied: '))
  })

  it('SDK.FRAMEWORK-2: GenoaComposition forwards passthrough and onfailure', async () => {
    const genoa = await hoisted(undefined, {
      grants: { passthrough: { locale: 'en', site: 'voyage' } },
      loader: readingOrThrowingLoader
    })
    const onfailure = vi.fn()
    const composition = gallery([dynamicNode('Reader')], [dynamicNode('Thrower')])

    const { target } = await show(genoa, composition, { passthrough: { locale: 'cs' }, onfailure })

    await vi.waitFor(() => expect(textsOf(target, 'b')).toEqual(['cs voyage']))
    await vi.waitFor(() => expect(onfailure)
      .toHaveBeenCalledWith({ component: 'Thrower', reason: 'component-threw: Error: dynamic broke' }))
  })

  it('SDK.FRAMEWORK-2: Children outside a GenoaComposition fails', async () => {
    const { provideGenoa, Children } = await entry()
    const genoa = await hoisted()
    const app = createApp(defineComponent({
      setup () {
        provideGenoa(genoa)
        return () => h(Children, { nodes: [card('one')] })
      }
    }))
    const errors = errorsOf(app)

    mountApp(app)

    expect(errors.map(error => error.message))
      .toContain('genoa-not-provided: Children is outside a GenoaComposition or a mounted component')
  })

  it('SDK.FRAMEWORK-2, SDK.J-2a: a draft of the shown composition replaces it', async () => {
    const { target, ondraft, hand } = await showDrafting()
    expect(ondraft).toHaveBeenCalledWith('home', expect.any(Function))

    await hand(drafted())

    await vi.waitFor(() => expect(textsOf(target, PARTS)).toEqual(['drafted']))
    expect(target.querySelector('section')).toBeNull()
  })

  it('SDK.FRAMEWORK-2: a discarded draft gives the composition back', async () => {
    const { target, hand } = await showDrafting()
    await hand(drafted())
    await vi.waitFor(() => expect(textsOf(target, PARTS)).toEqual(['drafted']))

    await hand(undefined)

    await vi.waitFor(() => expect(textsOf(target, PARTS)).toEqual(['Voyage', 'one', 'two', 'three']))
  })

  it('SDK.FRAMEWORK-2: a composition of the same name keeps the draft', async () => {
    const { target, follows, hand, pass } = await showDrafting()
    await hand(drafted())

    await pass(compositionOf(card('fresh')))

    await vi.waitFor(() => expect(textsOf(target, PARTS)).toEqual(['drafted']))
    expect(follows).toHaveLength(1)
    expect(follows[0].unfollow).not.toHaveBeenCalled()
    await hand(undefined)
    await vi.waitFor(() => expect(textsOf(target, PARTS)).toEqual(['fresh']))
  })

  it('SDK.FRAMEWORK-2: a composition of another name drops the draft', async () => {
    const { target, ondraft, follows, hand, pass } = await showDrafting()
    await hand(drafted())
    await vi.waitFor(() => expect(textsOf(target, PARTS)).toEqual(['drafted']))

    await pass(compositionNamed('about', card('elsewhere')))

    await vi.waitFor(() => expect(textsOf(target, PARTS)).toEqual(['elsewhere']))
    expect(follows[0].unfollow).toHaveBeenCalledTimes(1)
    expect(ondraft).toHaveBeenLastCalledWith('about', expect.any(Function))
    await pass(gallery())
    await vi.waitFor(() => expect(textsOf(target, PARTS)).toEqual(['Voyage', 'one', 'two', 'three']))
  })

  it('SDK.FRAMEWORK-2: a failed composition shows a draft of its name', async () => {
    const onrefused = vi.fn()
    const { target, ondraft, hand } = await showDrafting(absent(), { onrefused })
    expect(ondraft).toHaveBeenCalledWith('home', expect.any(Function))

    await hand(drafted())

    await vi.waitFor(() => expect(textsOf(target, PARTS)).toEqual(['drafted']))
  })

  it('SDK.FRAMEWORK-2: unmounting stops following', async () => {
    const shownComposition = await showDrafting()

    apps.splice(apps.indexOf(shownComposition.app), 1)
    shownComposition.app.unmount()
    await nextTick()

    expect(shownComposition.follows[0].unfollow).toHaveBeenCalledTimes(1)
  })

  it('SDK.FRAMEWORK-2: a server render follows nothing', async () => {
    const { genoa, ondraft } = followingSpy(await hoisted())

    const markup = await renderToString(createSSRApp(await shownBy(genoa, shallowRef(gallery()))))

    const rendered = new DOMParser().parseFromString(markup, 'text/html').body
    expect(textsOf(rendered, PARTS)).toEqual(['Voyage', 'one', 'two', 'three'])
    expect(ondraft).not.toHaveBeenCalled()
  })
})

describe('selecting a node in Vue', () => {
  const draftNode = (nodeUid?: string) => ({ ...prebuiltNode('Editable', { label: 'Hero' }), ...(nodeUid === undefined ? {} : { nodeUid }) })

  const editableComponents = async () => {
    const { useGenoaNode } = await entry()
    return {
      Editable: defineComponent({
        props: ['label'],
        setup (props) {
          const attributes = useGenoaNode()
          return () => h('section', attributes.value, props.label)
        }
      })
    }
  }

  it('SDK.FRAMEWORK-1, SDK.FRAMEWORK-2, SDK.PREVIEW-5: Vue useGenoaNode sets data-genoa-node only in preview with zero wrapper divs', async () => {
    const genoa = await hoisted(await editableComponents())

    const published = await show(genoa, compositionOf(draftNode()))
    expect(published.target.querySelectorAll('[data-genoa-node]')).toHaveLength(0)
    expect(published.target.querySelectorAll('section')).toHaveLength(1)

    const drafted = await show(genoa, compositionOf(draftNode('hero-1')))
    expect(drafted.target.children).toHaveLength(1)
    expect(drafted.target.firstElementChild?.tagName).toBe('SECTION')
    expect(drafted.target.firstElementChild?.getAttribute('data-genoa-node')).toBe('hero-1')
    expect(drafted.target.querySelectorAll('div')).toHaveLength(0)
  })
})

describe('a runtime component in Vue', () => {
  const moduleNode = () => {
    const node = dynamicNode('Pixels')
    return { ...node, executable: { ...node.executable, platform: 'wasm' } }
  }

  const PixelCanvas = defineComponent({
    props: ['node', 'passthrough', 'onfailure'],
    setup (props) {
      onUnmounted(() => props.passthrough.gone?.())
      return () => h('canvas', {
        'data-component': props.node.component,
        'data-locale': props.passthrough.locale,
        'data-onfailure': typeof props.onfailure
      })
    }
  })

  const hoistedWith = async (runtime: unknown) => {
    const { vue, Children } = await entry()
    const components = vue(componentsUsing(Children), { runtimes: { wasm: runtime } })
    return await hoistGenoa({ components } as never) as any
  }

  const holdingModule = () => gallery([moduleNode()], [card('three')])

  it.fails('SDK.FRAMEWORK-1, SDK.RENDER-4: a component is the runtime of a platform', async () => {
    const genoa = await hoistedWith(PixelCanvas)

    const { target } = await show(genoa, holdingModule(), { passthrough: { locale: 'cs' } })

    await vi.waitFor(() => expect(target.querySelector('[data-start] canvas')).not.toBeNull())
    const canvas = target.querySelector('[data-start] canvas')!
    expect(canvas.getAttribute('data-component')).toBe('Pixels')
    expect(canvas.getAttribute('data-locale')).toBe('cs')
    expect(canvas.getAttribute('data-onfailure')).toBe('function')
  })

  it.fails('SDK.FRAMEWORK-1: a runtime component that throws is reported', async () => {
    const genoa = await hoistedWith(defineComponent({ setup () { throw new Error('broken') } }))
    const onfailure = vi.fn()

    const { target } = await show(genoa, holdingModule(), { onfailure })

    await vi.waitFor(() => expect(onfailure)
      .toHaveBeenCalledWith({ component: 'Pixels', reason: 'component-threw: Error: broken' }))
    expect(textsOf(target, PARTS)).toEqual(['Voyage', 'three'])
  })

  it.fails('SDK.FRAMEWORK-1: a runtime component goes with its composition', async () => {
    const genoa = await hoistedWith(PixelCanvas)
    const gone = vi.fn()
    const { target, current } = await show(genoa, holdingModule(), { passthrough: { gone } })
    await vi.waitFor(() => expect(target.querySelector('canvas')).not.toBeNull())

    current.value = compositionOf(card('fresh'))
    await nextTick()

    await vi.waitFor(() => expect(gone).toHaveBeenCalledTimes(1))
    expect(target.querySelector('canvas')).toBeNull()
  })
})
