import { describe, it, expect, vi, afterEach } from 'vitest'
import { join } from 'node:path'
import { mount, unmount, flushSync } from 'svelte'
import { svelte as sveltePlugin } from '@sveltejs/vite-plugin-svelte'
import { createServer } from 'vite'
import { hoistGenoa } from '@genoacms/sdk'
import {
  card, gallery, compositionOf, prebuiltNode, dynamicNode, asideLoader, readingOrThrowingLoader, textsOf,
  placeholdersIn
} from '../test/compositions.js'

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

/** Shows a composition under a provided hoist and a `theme` context. */
const show = async (genoa: unknown, composition: unknown, props: Record<string, unknown> = {}) => {
  const Shown = (await import('../test/fixtures/Shown.svelte')).default
  const target = newTarget()
  const app = mount(Shown as never, { target, props: { genoa, composition, ...props } }) as Record<string, any>
  mounted.push(app)
  flushSync()
  return { target, app }
}

const unregistered = () => compositionOf(prebuiltNode('Missing'))

/** Loads the server helper through Vite's server pipeline, for one server render. */
const renderedOnServer = async (composition: unknown, overrides: Record<string, unknown> = {}): Promise<HTMLElement> => {
  const server = await createServer({
    configFile: false,
    root: PACKAGE_ROOT,
    plugins: [sveltePlugin({ configFile: false })],
    server: { middlewareMode: true, hmr: false, ws: false },
    appType: 'custom',
    logLevel: 'silent'
  })
  try {
    const { renderOnServer } = await server.ssrLoadModule('/test/server.ts')
    const markup = await renderOnServer(composition, overrides)
    return new DOMParser().parseFromString(markup, 'text/html').body
  } finally {
    await server.close()
  }
}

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
  const spy = followingSpy(await hoisted(await components()))
  const { target, app } = await show(spy.genoa, composition, props)
  await vi.waitFor(() => expect(spy.follows).toHaveLength(1))
  const hand = async (draft?: unknown): Promise<void> => {
    spy.follows.at(-1)!.show(draft)
    flushSync()
  }
  const pass = async (next: unknown): Promise<void> => {
    app.show(next)
    flushSync()
  }
  return { target, app, ...spy, hand, pass }
}

afterEach(async () => {
  for (const app of mounted.splice(0)) await unmount(app)
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('GenoaComposition in Svelte', () => {
  it('SDK.FRAMEWORK-1, SDK.FRAMEWORK-2, SDK.J-1d: GenoaComposition renders components with their props and slots', async () => {
    const { target } = await show(await hoisted(await components()), gallery())

    expect(textsOf(target, PARTS)).toEqual(['Voyage', 'one', 'two', 'three'])
    expect(textsOf(target, '[data-start] article')).toEqual(['one', 'two'])
    expect(textsOf(target, '[data-end] article')).toEqual(['three'])
    expect([...target.querySelectorAll('section, article')].map(one => one.getAttribute('data-theme')))
      .toEqual(['dark', 'dark', 'dark', 'dark'])
  })

  it('SDK.FRAMEWORK-1: genoa.render mounts and unmounts a Svelte component', async () => {
    const genoa = await hoisted(await components())

    const rendered = await genoa.render(gallery())
    flushSync()

    expect(rendered).toMatchObject({ ok: true, failures: [] })
    const host = rendered.value as Element
    expect(textsOf(host, PARTS)).toEqual(['Voyage', 'one', 'two', 'three'])

    rendered.unmount()
    await vi.waitFor(() => expect(host.querySelector('section, article')).toBeNull())
  })

  it('SDK.FRAMEWORK-1: a component that throws while mounting is reported', async () => {
    const Broken = (await import('../test/fixtures/Broken.svelte')).default
    const genoa = await hoisted({ Broken })
    const onfailure = vi.fn()

    const rendered = await genoa.render(compositionOf(prebuiltNode('Broken')), { onfailure })

    expect(rendered).toMatchObject({ ok: true, failures: [{ component: 'Broken', reason: 'component-threw: Error: broken' }] })
    expect(onfailure).toHaveBeenCalledTimes(1)
    expect(onfailure).toHaveBeenCalledWith({ component: 'Broken', reason: 'component-threw: Error: broken' })
  })

  it('SDK.FRAMEWORK-1: a child that throws is reported under the mounted node', async () => {
    const Broken = (await import('../test/fixtures/Broken.svelte')).default
    const genoa = await hoisted({ ...await components(), Broken })
    const onfailure = vi.fn()

    const rendered = await genoa.render(gallery([prebuiltNode('Broken')], []), { onfailure })

    expect(rendered).toMatchObject({ ok: true, failures: [{ component: 'Gallery', reason: 'component-threw: Error: broken' }] })
    expect(onfailure).toHaveBeenCalledTimes(1)
    expect(onfailure).toHaveBeenCalledWith({ component: 'Gallery', reason: 'component-threw: Error: broken' })
  })

  it('SDK.FRAMEWORK-2: a prebuilt component\'s own error is the framework\'s', async () => {
    const Broken = (await import('../test/fixtures/Broken.svelte')).default
    const genoa = await hoisted({ Broken })
    const onfailure = vi.fn()

    await expect(show(genoa, compositionOf(prebuiltNode('Broken')), { onfailure })).rejects.toThrow('broken')

    expect(onfailure).not.toHaveBeenCalled()
  })

  it('SDK.FRAMEWORK-2: a dynamic node is placed as DOM nodes, and a prebuilt child of it mounts', async () => {
    const genoa = await hoisted(await components(), { loader: asideLoader })

    const { target } = await show(genoa, compositionOf(dynamicNode('Panel', [[card('inside')]], [0])))

    await vi.waitFor(() => expect(textsOf(target, '[data-dynamic] article')).toEqual(['inside']))
    const placed = target.querySelector<HTMLElement>('[data-dynamic]')!
    expect(placed.parentElement?.style.display).toBe('contents')
  })

  it('SDK.FRAMEWORK-2: a refused composition renders nothing and calls onrefused', async () => {
    const onrefused = vi.fn()

    const { target } = await show(await hoisted(await components()), unregistered(), { onrefused })

    await vi.waitFor(() => expect(onrefused).toHaveBeenCalledWith(expect.stringMatching(/^component-not-supplied: /)))
    expect(target.textContent).toBe('')
    expect(target.querySelector('section, article')).toBeNull()
  })

  it('SDK.FRAMEWORK-2: a new composition replaces the old', async () => {
    const { target, app } = await show(await hoisted(await components()), gallery())

    app.show(compositionOf(card('fresh')))
    flushSync()

    await vi.waitFor(() => expect(textsOf(target, PARTS)).toEqual(['fresh']))
    expect(target.querySelector('section')).toBeNull()
  })

  it('SDK.FRAMEWORK-2: a server render has the prebuilt nodes and an empty element for a dynamic one', async () => {
    const rendered = await renderedOnServer(gallery([dynamicNode('Badge', ['x'])]))

    expect(textsOf(rendered, PARTS)).toEqual(['Voyage', 'three'])
    const start = rendered.querySelector('[data-start]')!
    expect(start.textContent).toBe('')
    expect(placeholdersIn(start)).toHaveLength(1)
  }, 60_000)

  it('SDK.FRAMEWORK-2: outside a provided hoist the component fails', async () => {
    const { GenoaComposition } = await entry()

    expect(() => mount(GenoaComposition, { target: newTarget(), props: { composition: gallery() } }))
      .toThrow('genoa-not-provided: GenoaComposition is outside a provided hoist')
  })

  it('SDK.FRAMEWORK-2: without onrefused a refusal reaches console.error', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})

    await show(await hoisted(await components()), unregistered())

    await vi.waitFor(() => expect(error.mock.calls.flat().map(String).join(' '))
      .toContain('component-not-supplied: '))
  })

  it('SDK.FRAMEWORK-2: GenoaComposition forwards passthrough and onfailure', async () => {
    const genoa = await hoisted(await components(), {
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
    const LoneChildren = (await import('../test/fixtures/LoneChildren.svelte')).default
    const genoa = await hoisted(await components())

    expect(() => mount(LoneChildren as never, { target: newTarget(), props: { genoa, nodes: [card('one')] } }))
      .toThrow('genoa-not-provided: Children is outside a GenoaComposition or a mounted component')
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

    mounted.splice(mounted.indexOf(shownComposition.app), 1)
    await unmount(shownComposition.app)

    expect(shownComposition.follows[0].unfollow).toHaveBeenCalledTimes(1)
  })

  it('SDK.FRAMEWORK-2: a server render follows nothing', async () => {
    const ondraft = vi.fn(() => () => {})

    const rendered = await renderedOnServer(gallery(), { ondraft })

    expect(textsOf(rendered, PARTS)).toEqual(['Voyage', 'one', 'two', 'three'])
    expect(ondraft).not.toHaveBeenCalled()
  }, 60_000)
})

describe('selecting a node in Svelte', () => {
  const editable = async () => ({ Editable: (await import('../test/fixtures/Editable.svelte')).default })
  const draftNode = (nodeUid?: string) => ({ ...prebuiltNode('Editable', { label: 'Hero' }), ...(nodeUid === undefined ? {} : { nodeUid }) })

  it('SDK.FRAMEWORK-1, SDK.FRAMEWORK-2, SDK.PREVIEW-5: Svelte useGenoaNode action sets data-genoa-node only in preview with zero wrapper divs', async () => {
    const genoa = await hoisted(await editable())

    const published = await show(genoa, compositionOf(draftNode()))
    expect(published.target.querySelectorAll('[data-genoa-node]')).toHaveLength(0)
    expect(published.target.querySelectorAll('section')).toHaveLength(1)

    const drafted = await show(genoa, compositionOf(draftNode('hero-1')))
    expect(drafted.target.children).toHaveLength(1)
    expect(drafted.target.firstElementChild?.tagName).toBe('SECTION')
    expect(drafted.target.firstElementChild?.getAttribute('data-genoa-node')).toBe('hero-1')
    expect(drafted.target.querySelectorAll('div')).toHaveLength(0)
  })

  it('SDK.FRAMEWORK-1, SDK.FRAMEWORK-2, SDK.PREVIEW-5: Svelte useGenoaNode updates data-genoa-node reactively across published -> draft -> published transitions', async () => {
    let push: ((draft?: Composition) => void) | undefined
    const base = await hoisted(await editable())
    const genoa = {
      ...base,
      ondraft: (_name: string, showDraft: (draft?: Composition) => void) => {
        push = showDraft
        return () => { push = undefined }
      }
    }

    const mounted = await show(genoa, compositionOf(draftNode()))
    expect(mounted.target.querySelector('section')?.getAttribute('data-genoa-node')).toBeNull()

    push?.(compositionOf(draftNode('hero-live')))
    flushSync()
    expect(mounted.target.querySelector('section')?.getAttribute('data-genoa-node')).toBe('hero-live')

    push?.(undefined)
    flushSync()
    expect(mounted.target.querySelector('section')?.getAttribute('data-genoa-node')).toBeNull()
  })
})

describe('a runtime component in Svelte', () => {
  const moduleNode = () => {
    const node = dynamicNode('Pixels')
    return { ...node, executable: { ...node.executable, platform: 'wasm' } }
  }

  const hoistedWith = async (runtime: unknown) => {
    const { svelte } = await entry()
    return await hoistGenoa({ components: svelte(await components(), { runtimes: { wasm: runtime } }) } as never) as any
  }

  const pixelCanvas = async () => (await import('../test/fixtures/PixelCanvas.svelte')).default

  const holdingModule = () => gallery([moduleNode()], [card('three')])

  it.fails('SDK.FRAMEWORK-1, SDK.RENDER-4: a component is the runtime of a platform', async () => {
    const genoa = await hoistedWith(await pixelCanvas())

    const { target } = await show(genoa, holdingModule(), { passthrough: { locale: 'cs' } })

    await vi.waitFor(() => expect(target.querySelector('[data-start] canvas')).not.toBeNull())
    const canvas = target.querySelector('[data-start] canvas')!
    expect(canvas.getAttribute('data-component')).toBe('Pixels')
    expect(canvas.getAttribute('data-locale')).toBe('cs')
    expect(canvas.getAttribute('data-onfailure')).toBe('function')
  })

  it.fails('SDK.FRAMEWORK-1: a runtime component that throws is reported', async () => {
    const genoa = await hoistedWith((await import('../test/fixtures/Broken.svelte')).default)
    const onfailure = vi.fn()

    const { target } = await show(genoa, holdingModule(), { onfailure })

    await vi.waitFor(() => expect(onfailure)
      .toHaveBeenCalledWith({ component: 'Pixels', reason: 'component-threw: Error: broken' }))
    expect(textsOf(target, PARTS)).toEqual(['Voyage', 'three'])
  })

  it.fails('SDK.FRAMEWORK-1: a runtime component goes with its composition', async () => {
    const genoa = await hoistedWith(await pixelCanvas())
    const gone = vi.fn()
    const { target, app } = await show(genoa, holdingModule(), { passthrough: { gone } })
    await vi.waitFor(() => expect(target.querySelector('canvas')).not.toBeNull())

    app.show(compositionOf(card('fresh')))
    flushSync()

    await vi.waitFor(() => expect(gone).toHaveBeenCalledTimes(1))
    expect(target.querySelector('canvas')).toBeNull()
  })
})
