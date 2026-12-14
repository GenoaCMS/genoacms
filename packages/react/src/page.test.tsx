import { describe, it, expect, vi, afterEach } from 'vitest'
import { createContext, useContext, act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { hoistGenoa } from '@genoacms/sdk'
import {
  card, gallery, pageOf, prebuiltNode, dynamicNode, asideLoader, readingOrThrowingLoader, textsOf,
  placeholdersIn
} from '../test/pages.js'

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

/** The provided hoist and a `theme` context around `GenoaPage`. */
const shown = async (genoa: unknown, page: unknown, props: Record<string, unknown> = {}): Promise<ReactNode> => {
  const { GenoaProvider, GenoaPage } = await entry()
  return (
    <Theme.Provider value='dark'>
      <GenoaProvider genoa={genoa}><GenoaPage page={page} {...props} /></GenoaProvider>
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

const show = async (element: ReactNode) => {
  const target = document.body.appendChild(document.createElement('div'))
  const root = createRoot(target)
  roots.push(root)
  await inAct(() => root.render(element))
  return { target, root }
}

const unregistered = () => pageOf(prebuiltNode('Missing'))

afterEach(async () => {
  for (const root of roots.splice(0)) await inAct(() => root.unmount())
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('GenoaPage in React', () => {
  it.fails('FWK-1, FWK-2, FJ1d: GenoaPage renders components with their props and slots', async () => {
    const { target } = await show(await shown(await hoisted(), gallery()))

    expect(textsOf(target, PARTS)).toEqual(['Voyage', 'one', 'two', 'three'])
    expect(textsOf(target, '[data-start] article')).toEqual(['one', 'two'])
    expect(textsOf(target, '[data-end] article')).toEqual(['three'])
    expect([...target.querySelectorAll('section, article')].map(one => one.getAttribute('data-theme')))
      .toEqual(['dark', 'dark', 'dark', 'dark'])
  })

  it.fails('FWK-1: genoa.render mounts and unmounts a React component', async () => {
    const genoa = await hoisted()

    const rendered = await genoa.render(gallery())

    expect(rendered).toMatchObject({ ok: true, failures: [] })
    const host = rendered.value as Element
    await vi.waitFor(() => expect(textsOf(host, PARTS)).toEqual(['Voyage', 'one', 'two', 'three']))

    rendered.unmount()
    await vi.waitFor(() => expect(host.querySelector('section, article')).toBeNull())
  })

  it.fails('FWK-1: a component that throws while rendering is reported', async () => {
    const genoa = await hoisted({ Broken: () => { throw new Error('broken') } })
    const onfailure = vi.fn()

    const rendered = await genoa.render(pageOf(prebuiltNode('Broken')), { onfailure })

    expect(rendered).toMatchObject({ ok: true, failures: [{ component: 'Broken', reason: 'component-threw: Error: broken' }] })
    expect(onfailure).toHaveBeenCalledTimes(1)
    expect(onfailure).toHaveBeenCalledWith({ component: 'Broken', reason: 'component-threw: Error: broken' })
  })

  it.fails('FWK-1: a child that throws is reported under the mounted node', async () => {
    const { Children } = await entry()
    const Broken = (): never => { throw new Error('broken') }
    const genoa = await hoisted({ ...componentsUsing(Children), Broken })
    const onfailure = vi.fn()

    const rendered = await genoa.render(gallery([prebuiltNode('Broken')], []), { onfailure })

    expect(rendered).toMatchObject({ ok: true, failures: [{ component: 'Gallery', reason: 'component-threw: Error: broken' }] })
    expect(onfailure).toHaveBeenCalledTimes(1)
    expect(onfailure).toHaveBeenCalledWith({ component: 'Gallery', reason: 'component-threw: Error: broken' })
  })

  it.fails('FWK-2: a prebuilt component\'s own error is the framework\'s', async () => {
    const genoa = await hoisted({ Broken: () => { throw new Error('broken') } })
    const onfailure = vi.fn()
    const element = await shown(genoa, pageOf(prebuiltNode('Broken')), { onfailure })

    expect(() => renderToString(element)).toThrow('broken')
    expect(onfailure).not.toHaveBeenCalled()
  })

  it.fails('FWK-2: a dynamic node is placed as DOM nodes, and a prebuilt child of it mounts', async () => {
    const genoa = await hoisted(undefined, { loader: asideLoader })

    const { target } = await show(await shown(genoa, pageOf(dynamicNode('Panel', [[card('inside')]], [0]))))

    await vi.waitFor(() => expect(textsOf(target, '[data-dynamic] article')).toEqual(['inside']))
    const placed = target.querySelector<HTMLElement>('[data-dynamic]')!
    expect(placed.parentElement?.style.display).toBe('contents')
  })

  it.fails('FWK-2: a refused page renders nothing and calls onrefused', async () => {
    const onrefused = vi.fn()

    const { target } = await show(await shown(await hoisted(), unregistered(), { onrefused }))

    await vi.waitFor(() => expect(onrefused).toHaveBeenCalledWith(expect.stringMatching(/^component-not-supplied: /)))
    expect(target.textContent).toBe('')
    expect(target.querySelector('section, article')).toBeNull()
  })

  it.fails('FWK-2: a new page replaces the old', async () => {
    const genoa = await hoisted()
    const { target, root } = await show(await shown(genoa, gallery()))

    const next = await shown(genoa, pageOf(card('fresh')))
    await inAct(() => root.render(next))

    await vi.waitFor(() => expect(textsOf(target, PARTS)).toEqual(['fresh']))
    expect(target.querySelector('section')).toBeNull()
  })

  it.fails('FWK-2: a server render has the prebuilt nodes and an empty element for a dynamic one', async () => {
    const genoa = await hoisted()

    const markup = renderToString(await shown(genoa, gallery([dynamicNode('Badge', ['x'])])))

    const rendered = new DOMParser().parseFromString(markup, 'text/html').body
    expect(textsOf(rendered, PARTS)).toEqual(['Voyage', 'three'])
    const start = rendered.querySelector('[data-start]')!
    expect(start.textContent).toBe('')
    expect(placeholdersIn(start)).toHaveLength(1)
  })

  it.fails('FWK-2: outside a provided hoist the component fails', async () => {
    const { GenoaPage } = await entry()

    expect(() => renderToString(<GenoaPage page={gallery()} />))
      .toThrow('genoa-not-provided: GenoaPage is outside a provided hoist')
  })

  it.fails('FWK-2: without onrefused a refusal reaches console.error', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})

    await show(await shown(await hoisted(), unregistered()))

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

    const { target } = await show(await shown(genoa, page, { passthrough: { locale: 'cs' }, onfailure }))

    await vi.waitFor(() => expect(textsOf(target, 'b')).toEqual(['cs voyage']))
    await vi.waitFor(() => expect(onfailure)
      .toHaveBeenCalledWith({ component: 'Thrower', reason: 'component-threw: Error: dynamic broke' }))
  })

  it.fails('FWK-2: Children outside a GenoaPage fails', async () => {
    const { GenoaProvider, Children } = await entry()
    const genoa = await hoisted()

    expect(() => renderToString(<GenoaProvider genoa={genoa}><Children nodes={[card('one')]} /></GenoaProvider>))
      .toThrow('genoa-not-provided: Children is outside a GenoaPage or a mounted component')
  })
})
