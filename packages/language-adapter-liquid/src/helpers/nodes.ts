import { spend, spent, type Run } from './run.js'
import { isObject, leaves, scalarText } from './values.js'

export function slot (run: Run, list: unknown): void {
  if (!Array.isArray(list)) return
  for (const child of list) if (isObject(child)) run.children.set(child, nodesOf(child as unknown as Node))
}

export function nodesOf (child: Node): Node[] {
  return child.nodeType === 11 ? Array.from(child.childNodes) : [child]
}

export function append (run: Run, parent: Node, node: Node): void {
  run.tools.appendChild.call(parent, node)
}

export function element (run: Run, parent: Node, name: string): Element {
  spend(run, 'allocation', 1)
  const made = run.dom.element(name)
  run.made.add(made)
  append(run, parent, made)
  return made
}

export function write (run: Run, parent: Node, text: string): void {
  if (text !== '') append(run, parent, run.dom.text(spent(run, text)))
}

// LIQUID.OUTPUT-1
export function place (run: Run, parent: Node, value: unknown): void {
  const nodes = run.children.get(value)
  if (nodes === undefined) write(run, parent, scalarText(value))
  else for (const node of nodes) append(run, parent, node)
}

export function output (run: Run, parent: Node, value: unknown): void {
  if (!Array.isArray(value)) place(run, parent, value)
  else for (const leaf of leaves(run, value)) place(run, parent, leaf)
}

// LIQUID.OUTPUT-5
export function isWhiteSpace (node: Node): boolean {
  return node.nodeType === 3 && /^[\t\n\f\r ]*$/.test(String(node.textContent))
}

export function finish (run: Run): Node {
  const written = Array.from(run.root.childNodes).filter(node => !isWhiteSpace(node))
  if (written.length !== 1 || !run.made.has(written[0])) return run.root
  return run.tools.removeChild.call(run.root, written[0])
}
