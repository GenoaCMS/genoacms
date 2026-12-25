// SDK.RENDER-2, COMPONENTS.F-24, SDK.D-17

// SDK.RENDER-2, SDK.D-17, SDK.D-18
const REFUSED_TAGS = new Set([
  'script', 'iframe', 'object', 'embed', 'link', 'base', 'meta', 'frame', 'frameset',
  'style'
])

// SDK.RENDER-2
interface DomFacade {
  element: (tag: string) => Element
  text: (value: string) => Text
  fragment: () => DocumentFragment
}

class RefusedTagError extends Error {
  constructor (readonly tag: string) {
    super(
      `dom-refused-tag: a component may not build a <${tag}>. It would act on the page by being ` +
      'inserted, rather than by being read.'
    )
    this.name = 'RefusedTag'
  }
}

// SDK.RENDER-2, COMPONENTS.F-24
const inertDocumentFrom = (host: Document): Document =>
  host.implementation.createHTMLDocument('')

const facadeFor = (inert: Document): DomFacade => Object.freeze({
  element: (tag: string): Element => {
    const name = String(tag).toLowerCase()
    if (REFUSED_TAGS.has(name)) throw new RefusedTagError(name)
    return inert.createElement(name)
  },
  // SDK.D-19
  text: (value: string): Text => inert.createTextNode(String(value)),
  fragment: (): DocumentFragment => inert.createDocumentFragment()
})

// SDK.RENDER-2, SDK.INIT-2
const hostDocument = (supplied?: Document): Document | undefined =>
  supplied ?? (globalThis as { document?: Document }).document

class NoDocumentError extends Error {
  constructor () {
    super(
      'no-document: this component builds DOM and this environment has none. Supply `document` to ' +
      'render it here.'
    )
    this.name = 'NoDocument'
  }
}

// SDK.RENDER-2, SDK.D-2, SDK.D-19
const unavailable = (): DomFacade => Object.freeze({
  element: (): Element => { throw new NoDocumentError() },
  text: (): Text => { throw new NoDocumentError() },
  fragment: (): DocumentFragment => { throw new NoDocumentError() }
})

export { facadeFor, inertDocumentFrom, hostDocument, unavailable, REFUSED_TAGS, RefusedTagError, NoDocumentError }
export type { DomFacade }
