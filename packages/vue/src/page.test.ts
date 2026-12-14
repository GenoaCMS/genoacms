import { describe, it, expect, vi, afterEach } from 'vitest'
import { createApp, createSSRApp, defineComponent, h, inject, provide, shallowRef, nextTick, type App } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { hoistGenoa } from '@genoacms/sdk'
import {
  card, gallery, pageOf, prebuiltNode, dynamicNode, asideLoader, readingOrThrowingLoader, textsOf,
  placeholdersIn
} from '../test/pages.js'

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

/** An application that provides the hoist and a `theme`, and renders `GenoaPage`. */
const shownBy = async (genoa: unknown, page: { value: unknown }, props: Record<string, unknown> = {}) => {
  const { provideGenoa, GenoaPage } = await entry()
  return defineComponent({
    setup () {
      provideGenoa(genoa)
      provide('theme', 'dark')
      return () => h(GenoaPage, { page: page.value, ...props })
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

const show = async (genoa: unknown, page: unknown, props: Record<string, unknown> = {}) => {
  const current = shallowRef(page)
  const target = mountApp(createApp(await shownBy(genoa, current, props)))
  await nextTick()
  return { target, current }
}

const unregistered = () => pageOf(prebuiltNode('Missing'))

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

describe('GenoaPage in Vue', () => {
  it.fails('FWK-1, FWK-2, FJ1d: GenoaPage renders components with their props and slots', async () => {
    const { target } = await show(await hoisted(), gallery())

    expect(textsOf(target, PARTS)).toEqual(['Voyage', 'one', 'two', 'three'])
    expect(textsOf(target, '[data-start] article')).toEqual(['one', 'two'])
    expect(textsOf(target, '[data-end] article')).toEqual(['three'])
    expect([...target.querySelectorAll('section, article')].map(one => one.getAttribute('data-theme')))
      .toEqual(['dark', 'dark', 'dark', 'dark'])
  })

  it.fails('FWK-1: genoa.render mounts and unmounts a Vue component', async () => {
    const genoa = await hoisted()

    const rendered = await genoa.render(gallery())
    await nextTick()

    expect(rendered).toMatchObject({ ok: true, failures: [] })
    const host = rendered.value as Element
    expect(textsOf(host, PARTS)).toEqual(['Voyage', 'one', 'two', 'three'])

    rendered.unmount()
    await vi.waitFor(() => expect(host.querySelector('section, article')).toBeNull())
  })

  it.fails('FWK-1: a component that throws while rendering is reported', async () => {
    const Broken = defineComponent({ setup () { throw new Error('broken') } })
    const genoa = await hoisted({ Broken })
    const onfailure = vi.fn()

    const rendered = await genoa.render(pageOf(prebuiltNode('Broken')), { onfailure })

    expect(rendered).toMatchObject({ ok: true, failures: [{ component: 'Broken', reason: 'component-threw: Error: broken' }] })
    expect(onfailure).toHaveBeenCalledTimes(1)
    expect(onfailure).toHaveBeenCalledWith({ component: 'Broken', reason: 'component-threw: Error: broken' })
  })

  it.fails('FWK-1: a child that throws is reported under the mounted node', async () => {
    const { Children } = await entry()
    const Broken = defineComponent({ setup () { throw new Error('broken') } })
    const genoa = await hoisted({ ...componentsUsing(Children), Broken })
    const onfailure = vi.fn()

    const rendered = await genoa.render(gallery([prebuiltNode('Broken')], []), { onfailure })

    expect(rendered).toMatchObject({ ok: true, failures: [{ component: 'Gallery', reason: 'component-threw: Error: broken' }] })
    expect(onfailure).toHaveBeenCalledTimes(1)
    expect(onfailure).toHaveBeenCalledWith({ component: 'Gallery', reason: 'component-threw: Error: broken' })
  })

  it.fails('FWK-2: a prebuilt component\'s own error is the framework\'s', async () => {
    const Broken = defineComponent({ setup () { throw new Error('broken') } })
    const genoa = await hoisted({ Broken })
    const onfailure = vi.fn()
    const app = createApp(await shownBy(genoa, shallowRef(pageOf(prebuiltNode('Broken'))), { onfailure }))
    const errors = errorsOf(app)

    mountApp(app)

    expect(errors.map(error => error.message)).toContain('broken')
    expect(onfailure).not.toHaveBeenCalled()
  })

  it.fails('FWK-2: a dynamic node is placed as DOM nodes, and a prebuilt child of it mounts', async () => {
    const genoa = await hoisted(undefined, { loader: asideLoader })

    const { target } = await show(genoa, pageOf(dynamicNode('Panel', [[card('inside')]], [0])))

    await vi.waitFor(() => expect(textsOf(target, '[data-dynamic] article')).toEqual(['inside']))
    const placed = target.querySelector<HTMLElement>('[data-dynamic]')!
    expect(placed.parentElement?.style.display).toBe('contents')
  })

  it.fails('FWK-2: a refused page renders nothing and calls onrefused', async () => {
    const onrefused = vi.fn()

    const { target } = await show(await hoisted(), unregistered(), { onrefused })

    await vi.waitFor(() => expect(onrefused).toHaveBeenCalledWith(expect.stringMatching(/^component-not-supplied: /)))
    expect(target.textContent).toBe('')
    expect(target.querySelector('section, article')).toBeNull()
  })

  it.fails('FWK-2: a new page replaces the old', async () => {
    const { target, current } = await show(await hoisted(), gallery())

    current.value = pageOf(card('fresh'))
    await nextTick()

    await vi.waitFor(() => expect(textsOf(target, PARTS)).toEqual(['fresh']))
    expect(target.querySelector('section')).toBeNull()
  })

  it.fails('FWK-2: a server render has the prebuilt nodes and an empty element for a dynamic one', async () => {
    const genoa = await hoisted()
    const page = shallowRef(gallery([dynamicNode('Badge', ['x'])]))

    const markup = await renderToString(createSSRApp(await shownBy(genoa, page)))

    const rendered = new DOMParser().parseFromString(markup, 'text/html').body
    expect(textsOf(rendered, PARTS)).toEqual(['Voyage', 'three'])
    const start = rendered.querySelector('[data-start]')!
    expect(start.textContent).toBe('')
    expect(placeholdersIn(start)).toHaveLength(1)
  })

  it.fails('FWK-2: outside a provided hoist the component fails', async () => {
    const { GenoaPage } = await entry()
    const app = createApp(GenoaPage, { page: gallery() })
    const errors = errorsOf(app)

    mountApp(app)

    expect(errors.map(error => error.message))
      .toContain('genoa-not-provided: GenoaPage is outside a provided hoist')
  })

  it.fails('FWK-2: without onrefused a refusal reaches console.error', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})

    await show(await hoisted(), unregistered())

    await vi.waitFor(() => expect(error.mock.calls.flat().map(String).join(' '))
      .toContain('component-not-supplied: '))
  })

  it.fails('FWK-2: GenoaPage forwards passthrough and onfailure', async () => {
    const genoa = await hoisted(undefined, {
      grants: { passthrough: { locale: 'en', site: 'voyage' } },
      loader: readingOrThrowingLoader
    })
    const onfailure = vi.fn()
    const page = gallery([dynamicNode('Reader')], [dynamicNode('Thrower')])

    const { target } = await show(genoa, page, { passthrough: { locale: 'cs' }, onfailure })

    await vi.waitFor(() => expect(textsOf(target, 'b')).toEqual(['cs voyage']))
    await vi.waitFor(() => expect(onfailure)
      .toHaveBeenCalledWith({ component: 'Thrower', reason: 'component-threw: Error: dynamic broke' }))
  })

  it.fails('FWK-2: Children outside a GenoaPage fails', async () => {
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
      .toContain('genoa-not-provided: Children is outside a GenoaPage or a mounted component')
  })
})
