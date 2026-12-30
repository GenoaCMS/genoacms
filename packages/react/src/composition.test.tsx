import { describe, it, expect, vi, afterEach } from 'vitest'
import { createContext, useContext, useEffect, act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { hoistGenoa } from '@genoacms/sdk'
import {
  card, gallery, compositionOf, prebuiltNode, dynamicNode, asideLoader, readingOrThrowingLoader, textsOf,
  placeholdersIn
} from '../test/compositions.js'

const ENTRY = './index.js'
const PARTS = 'h1, article'

const entry = async () => await import(/* @vite-ignore */ ENTRY) as any

const Theme = createContext<string | undefined>(undefined)

const componentsUsing = (Children: any) => ({
  Gallery: ({ title, start, end }: { title: string, start: unknown, end: unknown }) => (
    <section data-theme={useContext(Theme)}>
      <h1>{title}</h1>
      <div data-start=''><Children nodes={start} /></div>
      <div data-end=''><Children nodes={end} /></div>
    </section>
  ),
  Card: ({ label }: { label: string }) => <article data-theme={useContext(Theme)}>{label}</article>
})

const hoisted = async (supplied?: Record<string, unknown>, options: Record<string, unknown> = {}) => {
  const { react, Children } = await entry()
  const components = react(supplied ?? componentsUsing(Children))
  return await hoistGenoa({ components, ...options } as never) as any
}

/** The provided hoist and a `theme` context around `GenoaComposition`. */
const shown = async (genoa: unknown, composition: unknown, props: Record<string, unknown> = {}): Promise<ReactNode> => {
  const { GenoaProvider, GenoaComposition } = await entry()
  return (
    <Theme.Provider value='dark'>
      <GenoaProvider genoa={genoa}><GenoaComposition composition={composition} {...props} /></GenoaProvider>
    </Theme.Provider>
  )
}

const inAct = async (work: () => unknown): Promise<void> => {
  const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  environment.IS_REACT_ACT_ENVIRONMENT = true
  try {
    await act(async () => { await work() })
  } finally {
    environment.IS_REACT_ACT_ENVIRONMENT = false
  }
}

const roots: Root[] = []

const attached = () => {
  const target = document.body.appendChild(document.createElement('div'))
  const root = createRoot(target)
  roots.push(root)
  return { target, root }
}

const show = async (element: ReactNode) => {
  const { target, root } = attached()
  await inAct(() => root.render(element))
  return { target, root }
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

/** A rendered `GenoaComposition` whose listener the test holds. */
const showDrafting = async (composition: unknown = gallery(), props: Record<string, unknown> = {}) => {
  const spy = followingSpy(await hoisted())
  const { target, root } = await show(await shown(spy.genoa, composition, props))
  await vi.waitFor(() => expect(spy.follows).toHaveLength(1))
  const hand = async (draft?: unknown): Promise<void> => {
    await inAct(() => spy.follows.at(-1)!.show(draft))
  }
  const pass = async (next: unknown): Promise<void> => {
    const element = await shown(spy.genoa, next, props)
    await inAct(() => root.render(element))
  }
  return { target, root, ...spy, hand, pass }
}

afterEach(async () => {
  for (const root of roots.splice(0)) await inAct(() => root.unmount())
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('GenoaComposition in React', () => {
  it('SDK.FRAMEWORK-1, SDK.FRAMEWORK-2, SDK.J-1d: GenoaComposition renders components with their props and slots', async () => {
    const { target } = await show(await shown(await hoisted(), gallery()))

    expect(textsOf(target, PARTS)).toEqual(['Voyage', 'one', 'two', 'three'])
    expect(textsOf(target, '[data-start] article')).toEqual(['one', 'two'])
    expect(textsOf(target, '[data-end] article')).toEqual(['three'])
    expect([...target.querySelectorAll('section, article')].map(one => one.getAttribute('data-theme')))
      .toEqual(['dark', 'dark', 'dark', 'dark'])
  })

  it('SDK.FRAMEWORK-1: genoa.render mounts and unmounts a React component', async () => {
    const genoa = await hoisted()

    const rendered = await genoa.render(gallery())

    expect(rendered).toMatchObject({ ok: true, failures: [] })
    const host = rendered.value as Element
    await vi.waitFor(() => expect(textsOf(host, PARTS)).toEqual(['Voyage', 'one', 'two', 'three']))

    rendered.unmount()
    await vi.waitFor(() => expect(host.querySelector('section, article')).toBeNull())
  })

  it('SDK.FRAMEWORK-1: a component that throws while rendering is reported', async () => {
    const genoa = await hoisted({ Broken: () => { throw new Error('broken') } })
    const onfailure = vi.fn()

    const rendered = await genoa.render(compositionOf(prebuiltNode('Broken')), { onfailure })

    expect(rendered).toMatchObject({ ok: true, failures: [{ component: 'Broken', reason: 'component-threw: Error: broken' }] })
    expect(onfailure).toHaveBeenCalledTimes(1)
    expect(onfailure).toHaveBeenCalledWith({ component: 'Broken', reason: 'component-threw: Error: broken' })
  })

  it('SDK.FRAMEWORK-1: a child that throws is reported under the mounted node', async () => {
    const { Children } = await entry()
    const Broken = (): never => { throw new Error('broken') }
    const genoa = await hoisted({ ...componentsUsing(Children), Broken })
    const onfailure = vi.fn()

    const rendered = await genoa.render(gallery([prebuiltNode('Broken')], []), { onfailure })

    expect(rendered).toMatchObject({ ok: true, failures: [{ component: 'Gallery', reason: 'component-threw: Error: broken' }] })
    expect(onfailure).toHaveBeenCalledTimes(1)
    expect(onfailure).toHaveBeenCalledWith({ component: 'Gallery', reason: 'component-threw: Error: broken' })
  })

  it('SDK.FRAMEWORK-2: a prebuilt component\'s own error is the framework\'s', async () => {
    const genoa = await hoisted({ Broken: () => { throw new Error('broken') } })
    const onfailure = vi.fn()
    const element = await shown(genoa, compositionOf(prebuiltNode('Broken')), { onfailure })
    const uncaught = vi.fn()
    const root = createRoot(document.body.appendChild(document.createElement('div')), { onUncaughtError: uncaught })
    roots.push(root)

    expect(() => renderToString(element)).toThrow('broken')
    root.render(element)
    await vi.waitFor(() => expect(uncaught).toHaveBeenCalled())

    expect(uncaught).toHaveBeenCalledWith(expect.objectContaining({ message: 'broken' }), expect.anything())
    expect(onfailure).not.toHaveBeenCalled()
  })

  it('SDK.FRAMEWORK-2: a dynamic node is placed as DOM nodes, and a prebuilt child of it mounts', async () => {
    const genoa = await hoisted(undefined, { loader: asideLoader })

    const { target } = await show(await shown(genoa, compositionOf(dynamicNode('Panel', [[card('inside')]], [0]))))

    await vi.waitFor(() => expect(textsOf(target, '[data-dynamic] article')).toEqual(['inside']))
    const placed = target.querySelector<HTMLElement>('[data-dynamic]')!
    expect(placed.parentElement?.style.display).toBe('contents')
  })

  it('SDK.FRAMEWORK-2: a refused composition renders nothing and calls onrefused', async () => {
    const onrefused = vi.fn()

    const { target } = await show(await shown(await hoisted(), unregistered(), { onrefused }))

    await vi.waitFor(() => expect(onrefused).toHaveBeenCalledWith(expect.stringMatching(/^component-not-supplied: /)))
    expect(target.textContent).toBe('')
    expect(target.querySelector('section, article')).toBeNull()
  })

  it('SDK.FRAMEWORK-2: a new composition replaces the old', async () => {
    const genoa = await hoisted()
    const { target, root } = await show(await shown(genoa, gallery()))

    const next = await shown(genoa, compositionOf(card('fresh')))
    await inAct(() => root.render(next))

    await vi.waitFor(() => expect(textsOf(target, PARTS)).toEqual(['fresh']))
    expect(target.querySelector('section')).toBeNull()
  })

  it('SDK.FRAMEWORK-2: a server render has the prebuilt nodes and an empty element for a dynamic one', async () => {
    const genoa = await hoisted()

    const markup = renderToString(await shown(genoa, gallery([dynamicNode('Badge', ['x'])])))

    const rendered = new DOMParser().parseFromString(markup, 'text/html').body
    expect(textsOf(rendered, PARTS)).toEqual(['Voyage', 'three'])
    const start = rendered.querySelector('[data-start]')!
    expect(start.textContent).toBe('')
    expect(placeholdersIn(start)).toHaveLength(1)
  })

  it('SDK.FRAMEWORK-2: outside a provided hoist the component fails', async () => {
    const { GenoaComposition } = await entry()

    expect(() => renderToString(<GenoaComposition composition={gallery()} />))
      .toThrow('genoa-not-provided: GenoaComposition is outside a provided hoist')
  })

  it('SDK.FRAMEWORK-2: without onrefused a refusal reaches console.error', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})

    await show(await shown(await hoisted(), unregistered()))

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

    const { target } = await show(await shown(genoa, composition, { passthrough: { locale: 'cs' }, onfailure }))

    await vi.waitFor(() => expect(textsOf(target, 'b')).toEqual(['cs voyage']))
    await vi.waitFor(() => expect(onfailure)
      .toHaveBeenCalledWith({ component: 'Thrower', reason: 'component-threw: Error: dynamic broke' }))
  })

  it('SDK.FRAMEWORK-2: Children outside a GenoaComposition fails', async () => {
    const { GenoaProvider, Children } = await entry()
    const genoa = await hoisted()

    expect(() => renderToString(<GenoaProvider genoa={genoa}><Children nodes={[card('one')]} /></GenoaProvider>))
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

    roots.splice(roots.indexOf(shownComposition.root), 1)
    await inAct(() => shownComposition.root.unmount())

    expect(shownComposition.follows[0].unfollow).toHaveBeenCalledTimes(1)
  })

  it('SDK.FRAMEWORK-2: a server render follows nothing', async () => {
    const { genoa, ondraft } = followingSpy(await hoisted())

    const markup = renderToString(await shown(genoa, gallery()))

    const rendered = new DOMParser().parseFromString(markup, 'text/html').body
    expect(textsOf(rendered, PARTS)).toEqual(['Voyage', 'one', 'two', 'three'])
    expect(ondraft).not.toHaveBeenCalled()
  })
})

describe('selecting a node in React', () => {
  const draftNode = (nodeUid?: string) => ({ ...prebuiltNode('Editable', { label: 'Hero' }), ...(nodeUid === undefined ? {} : { nodeUid }) })

  const editableComponents = async () => {
    const { useGenoaNode, useGenoaNodeUid } = await entry()
    return {
      Editable: ({ label }: { label: string }) => {
        const attributes = useGenoaNode()
        return <section {...attributes} data-uid={useGenoaNodeUid() ?? ''}>{label}</section>
      }
    }
  }

  it('SDK.FRAMEWORK-1, SDK.FRAMEWORK-2, SDK.PREVIEW-5: React useGenoaNode sets data-genoa-node only in preview with zero wrapper divs', async () => {
    const genoa = await hoisted(await editableComponents())

    const published = await show(await shown(genoa, compositionOf(draftNode())))
    expect(published.target.querySelectorAll('[data-genoa-node]')).toHaveLength(0)
    expect(published.target.querySelectorAll('section')).toHaveLength(1)

    const drafted = await show(await shown(genoa, compositionOf(draftNode('hero-1'))))
    expect(drafted.target.children).toHaveLength(1)
    expect(drafted.target.firstElementChild?.tagName).toBe('SECTION')
    expect(drafted.target.firstElementChild?.getAttribute('data-genoa-node')).toBe('hero-1')
    expect(drafted.target.firstElementChild?.getAttribute('data-uid')).toBe('hero-1')
    expect(drafted.target.querySelectorAll('div')).toHaveLength(0)
  })
})

describe('a runtime component in React', () => {
  const moduleNode = () => {
    const node = dynamicNode('Pixels')
    return { ...node, executable: { ...node.executable, platform: 'wasm' } }
  }

  interface RuntimeProps {
    node: { component: string }
    passthrough: { locale?: string, gone?: () => void }
    onfailure: unknown
  }

  const PixelCanvas = ({ node, passthrough, onfailure }: RuntimeProps) => {
    useEffect(() => passthrough.gone, [passthrough.gone])
    return <canvas data-component={node.component} data-locale={passthrough.locale} data-onfailure={typeof onfailure} />
  }

  const hoistedWith = async (runtime: unknown) => {
    const { react, Children } = await entry()
    const components = react(componentsUsing(Children), { runtimes: { wasm: runtime } })
    return await hoistGenoa({ components } as never) as any
  }

  const holdingModule = () => gallery([moduleNode()], [card('three')])

  it('SDK.FRAMEWORK-1, SDK.RENDER-4: a component is the runtime of a platform', async () => {
    const genoa = await hoistedWith(PixelCanvas)

    const { target } = await show(await shown(genoa, holdingModule(), { passthrough: { locale: 'cs' } }))

    await vi.waitFor(() => expect(target.querySelector('[data-start] canvas')).not.toBeNull())
    const canvas = target.querySelector('[data-start] canvas')!
    expect(canvas.getAttribute('data-component')).toBe('Pixels')
    expect(canvas.getAttribute('data-locale')).toBe('cs')
    expect(canvas.getAttribute('data-onfailure')).toBe('function')
  })

  it('SDK.FRAMEWORK-1: a runtime component that throws is reported', async () => {
    const genoa = await hoistedWith(() => { throw new Error('broken') })
    const onfailure = vi.fn()

    const { target, root } = attached()
    root.render(await shown(genoa, holdingModule(), { onfailure }))

    await vi.waitFor(() => expect(onfailure)
      .toHaveBeenCalledWith({ component: 'Pixels', reason: 'component-threw: Error: broken' }))
    expect(textsOf(target, PARTS)).toEqual(['Voyage', 'three'])
  })

  it('SDK.FRAMEWORK-1: a runtime component goes with its composition', async () => {
    const genoa = await hoistedWith(PixelCanvas)
    const gone = vi.fn()
    const { target, root } = await show(await shown(genoa, holdingModule(), { passthrough: { gone } }))
    await vi.waitFor(() => expect(target.querySelector('canvas')).not.toBeNull())

    const next = await shown(genoa, compositionOf(card('fresh')))
    await inAct(() => root.render(next))

    await vi.waitFor(() => expect(gone).toHaveBeenCalledTimes(1))
    expect(target.querySelector('canvas')).toBeNull()
  })
})
