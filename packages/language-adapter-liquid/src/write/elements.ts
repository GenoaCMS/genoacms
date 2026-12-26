import type { AttributeContent, Content, Element } from '../tree.js'
import { writeCase, writeChoice } from './branches.js'
import { writeCollected } from './collected.js'
import { fresh, writeAll, type At, type WriteChild } from './context.js'
import { literal } from './literals.js'

const writeAttribute = (element: string, writeContent: WriteChild<Content>): WriteChild<AttributeContent> => {
  const writeOne: WriteChild<AttributeContent> = (content, at) => {
    switch (content.kind) {
      case 'choice': return writeChoice(content, at, writeOne)
      case 'case': return writeCase(content, at, writeOne)
      case 'attribute': return writeCollected(
        content.value,
        at,
        inner => writeAll(content.value, inner, writeContent),
        text => `attribute(run, ${element}, ${literal(content.name)}, ${text})`
      )
    }
  }
  return writeOne
}

export const writeElement = (
  { name, attributes, children }: Element, parent: string, at: At, writeContent: WriteChild<Content>
): string[] => {
  const element = fresh(at, 'e')
  const inside: At = { ...at, sink: { kind: 'nodes', parent: element } }
  return [
    `const ${element} = element(run, ${parent}, ${literal(name)})`,
    ...writeAll(attributes, at, writeAttribute(element, writeContent)),
    ...writeAll(children, inside, writeContent)
  ]
}
