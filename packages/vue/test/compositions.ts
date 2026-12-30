/** Hand-written resolved nodes and compositions (SDK.RESOLVE-1, SDK.RESOLVE-4), as a server would send them. */
const identityOf = (name: string) => ({
  component: name,
  name,
  uid: `${name}-uid`,
  publicationId: `${name}-publication`
})

const prebuiltNode = (name: string, values: Record<string, unknown> = {}, slots: string[] = []) =>
  ({ ...identityOf(name), type: 'prebuilt' as const, values, slots })

const dynamicNode = (name: string, values: unknown[] = [], slots: number[] = []) => ({
  ...identityOf(name),
  type: 'dynamic' as const,
  values,
  slots,
  executable: {
    platform: 'web-esmodule',
    executableCode: name,
    encoding: 'text', platformBound: true, compiledAt: 0,
    ceilings: { maxFuel: 1_000_000, maxDepth: 100, maxAllocation: 10_000_000 }
  }
})

const compositionOf = (root: unknown) => ({ ok: true as const, name: 'home', root }) as never

const card = (label: string) => prebuiltNode('Card', { label })

/** A `Gallery` with two slots, holding the given nodes. */
const gallery = (start: unknown[] = [card('one'), card('two')], end: unknown[] = [card('three')]) =>
  compositionOf(prebuiltNode('Gallery', { title: 'Voyage', start, end }, ['start', 'end']))

/** A loader whose component holds its first slot in an `aside`. */
const asideLoader = async () => ({
  default: (children: Node[], _net: unknown, _bridge: unknown, dom: { element: (tag: string) => Element }) => {
    const aside = dom.element('aside')
    aside.setAttribute('data-dynamic', '')
    aside.append(...children)
    return aside
  }
})

type Dom = { element: (tag: string) => Element, text: (value: string) => Text }

/** `Reader` writes what it was passed; any other dynamic component throws. */
const readingOrThrowingLoader = async (code: string) => ({
  default: code === 'Reader'
    ? (_net: unknown, _bridge: unknown, dom: Dom, passthrough: { locale: string, site: string }) => {
        const bold = dom.element('b')
        bold.appendChild(dom.text(`${passthrough.locale} ${passthrough.site}`))
        return bold
      }
    : () => { throw new Error('dynamic broke') }
})

const textsOf = (within: Element, selector: string): Array<string | null> =>
  [...within.querySelectorAll(selector)].map(one => one.textContent)

/** The empty `display: contents` elements within an element, as a server leaves a dynamic node. */
const placeholdersIn = (within: Element): Element[] =>
  [...within.querySelectorAll<HTMLElement>('*')]
    .filter(one => one.style.display === 'contents' && one.childElementCount === 0 && one.textContent === '')

export {
  prebuiltNode, dynamicNode, compositionOf, card, gallery, asideLoader, readingOrThrowingLoader, textsOf,
  placeholdersIn
}
