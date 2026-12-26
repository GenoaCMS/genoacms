import { walkTemplate } from '../check/walk.js'
import type { Content } from '../tree.js'

export interface GivenNames { assigned: Set<string>, looped: Set<string> }

export const givenNames = (template: Content[]): GivenNames => {
  const assigned = new Set<string>()
  const looped = new Set<string>()
  walkTemplate(template, {
    assign: ({ name }) => { assigned.add(name) },
    capture: ({ name }) => { assigned.add(name) },
    loop: ({ variable }) => { looped.add(variable) }
  })
  return { assigned, looped }
}

const jumps = (content: Content): boolean => {
  switch (content.kind) {
    case 'break':
    case 'continue': return true
    case 'choice': return content.branches.some(branch => holdsJump(branch.children))
    case 'case': return content.branches.some(branch => holdsJump(branch.children)) || holdsJump(content.otherwise)
    case 'loop': return holdsJump(content.otherwise)
    case 'capture': return holdsJump(content.children)
    default: return false
  }
}

export const holdsJump = (contents: Content[]): boolean => contents.some(jumps)
