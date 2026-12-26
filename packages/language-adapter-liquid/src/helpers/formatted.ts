import { spent, type Run } from './run.js'
import { present } from './values.js'
import { append, output } from './nodes.js'

// LIQUID.OUTPUT-2
export function boxOf (run: Run, html: string): Element {
  const box = run.dom.element('div')
  box.innerHTML = html
  for (const refused of Array.from(box.querySelectorAll(REFUSED_IN_TEXT))) run.tools.remove.call(refused)
  return box
}

export function formatted (run: Run, parent: Node, value: unknown): void {
  if (typeof value !== 'string') return output(run, parent, value)
  const box = boxOf(run, spent(run, value))
  while (box.firstChild !== null) append(run, parent, box.firstChild)
}

export function plain (run: Run, value: unknown): unknown {
  if (typeof value !== 'string') return present(value)
  return collapsed(separatedText(boxOf(run, value)))
}

export function separatedText (root: Node): string {
  const parts: Array<string | null> = []
  const pending: Array<Node | string> = [root]
  while (pending.length > 0) {
    const next = pending.pop() as Node | string
    if (typeof next === 'string') parts.push(next)
    else if (next.nodeType === 3) parts.push(next.textContent)
    else if (next.nodeType === 1) parts.push(open(pending, next as Element))
  }
  return parts.join('')
}

export function open (pending: Array<Node | string>, opened: Element): string {
  const inline = ['a', 'b', 'code', 'del', 'em', 'i', 's', 'span', 'strong', 'sub', 'sup']
  const space = inline.includes(opened.localName) ? '' : ' '
  pending.push(space)
  for (let at = opened.childNodes.length - 1; at >= 0; at--) pending.push(opened.childNodes[at])
  return space
}

export function collapsed (text: string): string {
  return text.replace(/[\t\n\f\r ]+/g, ' ').replace(/^ | $/g, '')
}
