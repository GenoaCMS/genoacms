import { fault, type Located } from '../diagnostics.js'
import { ADDRESS_ATTRIBUTES, HANDLER_PREFIX, REFUSED_ATTRIBUTES } from '../rules.js'
import type { Attribute, Content } from '../tree.js'
import { writesScriptAddress } from './addresses.js'
import { walkTemplate } from './walk.js'

const isRefused = (name: string): boolean =>
  name.startsWith(HANDLER_PREFIX) || REFUSED_ATTRIBUTES.has(name)

// LIQUID.OUTPUT-4
const faultsOf = ({ name, offset, value }: Attribute): Located[] => {
  if (isRefused(name)) return [fault(offset, 'refused-attribute', name)]
  if (ADDRESS_ATTRIBUTES.has(name) && writesScriptAddress(value)) return [fault(offset, 'script-url', name)]
  return []
}

export const checkAttributes = (template: Content[]): Located[] => {
  const faults: Located[] = []
  walkTemplate(template, { attribute: attribute => { faults.push(...faultsOf(attribute)) } })
  return faults
}
