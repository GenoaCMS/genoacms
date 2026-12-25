import type { PrebuiltComponents } from '@genoacms/sdk'
import { ui } from '@genoacms/demo-support/ui'
import * as site from './site'

const element = (tag: string, className: string, ...children: Array<Node | string>): HTMLElement => {
  const node = document.createElement(tag)
  node.className = className
  node.append(...children)
  return node
}

/** The page root: a slot and nothing else. */
const demoPage = ({ body }: { body: readonly Node[] }): Node => element('main', ui.demoPage, ...body)

/** A titled region holding other components — what makes the tree nest. */
const demoSection = ({ heading, content }: { heading: string, content: readonly Node[] }): Node =>
  element('section', ui.demoSection, element('h2', ui.demoSectionHeading, heading), ...content)

/** Two text values, so values arriving under the wrong props are visible on screen. */
const demoCard = ({ title, body }: { title: string, body: string }): Node =>
  element('article', ui.demoCard, element('h3', ui.demoCardTitle, title), element('p', ui.demoCardBody, body))

/** Text and a number, so a renderer that stringifies everything shows itself. */
const demoNote = ({ text, order }: { text: string, order: number }): Node =>
  element('aside', ui.demoNote, element('span', ui.demoNoteOrder, String(order)), element('p', ui.demoNoteText, text))

/** This consumer's components, keyed by published name (SDK.RENDER-1). */
const components: PrebuiltComponents = {
  demoPage,
  demoSection,
  demoCard,
  demoNote,
  ...site
}

export { components, demoPage, demoSection, demoCard, demoNote }
