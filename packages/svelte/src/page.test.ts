import { describe, it, expect, vi, afterEach } from 'vitest'
import { join } from 'node:path'
import { mount, unmount, flushSync } from 'svelte'
import { svelte as sveltePlugin } from '@sveltejs/vite-plugin-svelte'
import { createServer } from 'vite'
import { hoistGenoa } from '@genoacms/sdk'
import {
  card, gallery, pageOf, prebuiltNode, dynamicNode, asideLoader, readingOrThrowingLoader, textsOf,
  placeholdersIn
} from '../test/pages.js'

const PACKAGE_ROOT = join(__dirname, '..')
const ENTRY = './index.js'
const PARTS = 'h1, article'

const entry = async () => await import(/* @vite-ignore */ ENTRY) as any

const components = async () => ({
  Gallery: (await import('../test/fixtures/Gallery.svelte')).default,
  Card: (await import('../test/fixtures/Card.svelte')).default
})

const hoisted = async (supplied: Record<string, unknown>, options: Record<string, unknown> = {}) => {
  const { svelte } = await entry()
  return await hoistGenoa({ components: svelte(supplied), ...options } as never) as any
}

const mounted: Array<Record<string, unknown>> = []
const newTarget = (): HTMLElement => document.body.appendChild(document.createElement('div'))

/** Shows a page under a provided hoist and a `theme` context. */
const show = async (genoa: unknown, page: unknown, props: Record<string, unknown> = {}) => {
  const Shown = (await import('../test/fixtures/Shown.svelte')).default
  const target = newTarget()
  const app = mount(Shown as never, { target, props: { genoa, page, ...props } }) as Record<string, any>
  mounted.push(app)
  flushSync()
  return { target, app }
}

const unregistered = () => pageOf(prebuiltNode('Missing'))

afterEach(async () => {
  for (const app of mounted.splice(0)) await unmount(app)
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('GenoaPage in Svelte', () => {
  it.fails('FWK-1, FWK-2, FJ1d: GenoaPage renders components with their props and slots', async () => {
    const { target } = await show(await hoisted(await components()), gallery())

    expect(textsOf(target, PARTS)).toEqual(['Voyage', 'one', 'two', 'three'])
    expect(textsOf(target, '[data-start] article')).toEqual(['one', 'two'])
    expect(textsOf(target, '[data-end] article')).toEqual(['three'])
    expect([...target.querySelectorAll('section, article')].map(one => one.getAttribute('data-theme')))
      .toEqual(['dark', 'dark', 'dark', 'dark'])
  })

  it.fails('FWK-1: genoa.render mounts and unmounts a Svelte component', async () => {
    const genoa = await hoisted(await components())

    const rendered = await genoa.render(gallery())
    flushSync()

    expect(rendered).toMatchObject({ ok: true, failures: [] })
    const host = rendered.value as Element
    expect(textsOf(host, PARTS)).toEqual(['Voyage', 'one', 'two', 'three'])

    rendered.unmount()
    await vi.waitFor(() => expect(host.querySelector('section, article')).toBeNull())
  })

  it.fails('FWK-1: a component that throws while mounting is reported', async () => {
    const Broken = (await import('../test/fixtures/Broken.svelte')).default
    const genoa = await hoisted({ Broken })
    const onfailure = vi.fn()

    const rendered = await genoa.render(pageOf(prebuiltNode('Broken')), { onfailure })

    expect(rendered).toMatchObject({ ok: true, failures: [{ component: 'Broken', reason: 'component-threw: Error: broken' }] })
    expect(onfailure).toHaveBeenCalledTimes(1)
    expect(onfailure).toHaveBeenCalledWith({ component: 'Broken', reason: 'component-threw: Error: broken' })
  })

  it.fails('FWK-1: a child that throws is reported under the mounted node', async () => {
    const Broken = (await import('../test/fixtures/Broken.svelte')).default
    const genoa = await hoisted({ ...await components(), Broken })
    const onfailure = vi.fn()

    const rendered = await genoa.render(gallery([prebuiltNode('Broken')], []), { onfailure })

    expect(rendered).toMatchObject({ ok: true, failures: [{ component: 'Gallery', reason: 'component-threw: Error: broken' }] })
    expect(onfailure).toHaveBeenCalledTimes(1)
    expect(onfailure).toHaveBeenCalledWith({ component: 'Gallery', reason: 'component-threw: Error: broken' })
  })

  it.fails('FWK-2: a prebuilt component\'s own error is the framework\'s', async () => {
    const Broken = (await import('../test/fixtures/Broken.svelte')).default
    const genoa = await hoisted({ Broken })
    const onfailure = vi.fn()

    await expect(show(genoa, pageOf(prebuiltNode('Broken')), { onfailure })).rejects.toThrow('broken')

    expect(onfailure).not.toHaveBeenCalled()
  })

  it.fails('FWK-2: a dynamic node is placed as DOM nodes, and a prebuilt child of it mounts', async () => {
    const genoa = await hoisted(await components(), { loader: asideLoader })

    const { target } = await show(genoa, pageOf(dynamicNode('Panel', [[card('inside')]], [0])))

    await vi.waitFor(() => expect(textsOf(target, '[data-dynamic] article')).toEqual(['inside']))
    const placed = target.querySelector<HTMLElement>('[data-dynamic]')!
    expect(placed.parentElement?.style.display).toBe('contents')
  })

  it.fails('FWK-2: a refused page renders nothing and calls onrefused', async () => {
    const onrefused = vi.fn()

    const { target } = await show(await hoisted(await components()), unregistered(), { onrefused })

    await vi.waitFor(() => expect(onrefused).toHaveBeenCalledWith(expect.stringMatching(/^component-not-supplied: /)))
    expect(target.textContent).toBe('')
    expect(target.querySelector('section, article')).toBeNull()
  })

  it.fails('FWK-2: a new page replaces the old', async () => {
    const { target, app } = await show(await hoisted(await components()), gallery())

    app.show(pageOf(card('fresh')))
    flushSync()

    await vi.waitFor(() => expect(textsOf(target, PARTS)).toEqual(['fresh']))
    expect(target.querySelector('section')).toBeNull()
  })

  it.fails('FWK-2: a server render has the prebuilt nodes and an empty element for a dynamic one', async () => {
    const server = await createServer({
      configFile: false,
      root: PACKAGE_ROOT,
      plugins: [sveltePlugin({ configFile: false })],
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'custom',
      logLevel: 'silent'
    })
    let markup = ''
    try {
      const { renderOnServer } = await server.ssrLoadModule('/test/server.ts')
      markup = await renderOnServer(gallery([dynamicNode('Badge', ['x'])]))
    } finally {
      await server.close()
    }
    const rendered = new DOMParser().parseFromString(markup, 'text/html').body

    expect(textsOf(rendered, PARTS)).toEqual(['Voyage', 'three'])
    const start = rendered.querySelector('[data-start]')!
    expect(start.textContent).toBe('')
    expect(placeholdersIn(start)).toHaveLength(1)
  }, 60_000)

  it.fails('FWK-2: outside a provided hoist the component fails', async () => {
    const { GenoaPage } = await entry()

    expect(() => mount(GenoaPage, { target: newTarget(), props: { page: gallery() } }))
      .toThrow('genoa-not-provided: GenoaPage is outside a provided hoist')
  })

  it.fails('FWK-2: without onrefused a refusal reaches console.error', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})

    await show(await hoisted(await components()), unregistered())

    await vi.waitFor(() => expect(error.mock.calls.flat().map(String).join(' '))
      .toContain('component-not-supplied: '))
  })

  it.fails('FWK-2: GenoaPage forwards passthrough and onfailure', async () => {
    const genoa = await hoisted(await components(), {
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
    const LoneChildren = (await import('../test/fixtures/LoneChildren.svelte')).default
    const genoa = await hoisted(await components())

    expect(() => mount(LoneChildren as never, { target: newTarget(), props: { genoa, nodes: [card('one')] } }))
      .toThrow('genoa-not-provided: Children is outside a GenoaPage or a mounted component')
  })
})
