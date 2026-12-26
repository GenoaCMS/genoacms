import { JSDOM } from 'jsdom'
import type { GuardBudgets } from '@genoacms/internal/guards'
import { compile } from './analyze.js'
import type { Variable } from './shapes.js'

export interface Given {
  variables?: Variable[]
  passthrough?: Record<string, unknown>
  ceilings?: Partial<GuardBudgets>
}

export interface Rendered {
  node: Node
  html: string
  text: string
  holder: HTMLElement
  children: Record<string, Node[]>
}

export type Component = (...args: unknown[]) => Node

// SDK.RENDER-2
const REFUSED = ['script', 'iframe', 'object', 'embed', 'link', 'base', 'meta', 'frame', 'frameset', 'style']

export const inertDocument = (): Document => new JSDOM('').window.document.implementation.createHTMLDocument('')

export const facadeFor = (document: Document): object => Object.freeze({
  element: (tag: string): Element => {
    const name = String(tag).toLowerCase()
    if (REFUSED.includes(name)) throw new Error(`the facade refuses <${name}>`)
    return document.createElement(name)
  },
  text: (value: string): Text => document.createTextNode(String(value)),
  fragment: (): DocumentFragment => document.createDocumentFragment()
})

export const moduleCode = async (
  body: string, variables: Variable[] = [], ceilings: Partial<GuardBudgets> = {}
): Promise<string> => {
  const { executableCode, diagnostics } = await compile(body, variables, ceilings)
  const fatal = diagnostics.some(diagnostic => diagnostic.severity === 'fatal')
  if (fatal || executableCode === undefined) throw new Error(`the template did not compile: ${JSON.stringify(diagnostics)}`)
  return executableCode
}

export const loadModule = async (code: string): Promise<Record<string, unknown>> => {
  const encoded = Buffer.from(code, 'utf8').toString('base64')
  return await import(/* @vite-ignore */ `data:text/javascript;base64,${encoded}`) as Record<string, unknown>
}

export const loadComponent = async (code: string): Promise<Component> =>
  (await loadModule(code)).default as Component

const childElement = (document: Document, label: string): Element => {
  const element = document.createElement('b')
  element.textContent = label
  return element
}

const childrenOf = (document: Document, variables: Variable[]): Record<string, Node[]> =>
  Object.fromEntries(variables
    .filter(declared => declared.children !== undefined)
    .map(declared => [declared.name, (declared.children ?? []).map(label => childElement(document, label))]))

const refusedRequest = (): never => { throw new Error('a template requests nothing') }

const holderOf = (document: Document, node: Node): HTMLElement => {
  const holder = document.createElement('div')
  holder.append(node.cloneNode(true))
  return holder
}

export const call = (component: Component, given: Given = {}): Rendered => {
  const { variables = [], passthrough = {} } = given
  const document = inertDocument()
  const children = childrenOf(document, variables)
  const values = variables.map(declared => children[declared.name]?.slice() ?? declared.value)
  const node = component(...values, refusedRequest, undefined, facadeFor(document), passthrough)
  const holder = holderOf(document, node)
  return { node, holder, html: holder.innerHTML, text: node.textContent ?? '', children }
}

export const prepare = async (body: string, given: Given = {}): Promise<() => Rendered> => {
  const component = await loadComponent(await moduleCode(body, given.variables, given.ceilings))
  return () => call(component, given)
}

export const render = async (body: string, given: Given = {}): Promise<Rendered> =>
  (await prepare(body, given))()

export const textOf = async (body: string, passthrough: Record<string, unknown> = {}): Promise<string> =>
  (await render(body, { passthrough })).text

export const thrownBy = (action: () => unknown): unknown => {
  try {
    action()
  } catch (error) {
    return error
  }
  return undefined
}
