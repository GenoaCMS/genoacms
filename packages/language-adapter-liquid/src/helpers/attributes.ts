import { type Run } from './run.js'

// LIQUID.OUTPUT-4
export function isScriptAddress (address: string): boolean {
  // eslint-disable-next-line no-control-regex
  const significant = address.replace(/[\u0000-\u0020\u007f-\u00a0]/g, '').toLowerCase()
  return SCRIPT_SCHEMES.some(scheme => significant.startsWith(scheme))
}

export function isRefusedAttribute (name: string, value: string): boolean {
  if (name.startsWith(HANDLER_PREFIX) || REFUSED_ATTRIBUTES.includes(name)) return true
  return ADDRESS_ATTRIBUTES.includes(name) && isScriptAddress(value)
}

export function attribute (run: Run, target: Element, name: string, value: string): void {
  if (isRefusedAttribute(name, value)) run.tools.removeAttribute.call(target, name)
  else run.tools.setAttribute.call(target, name, value)
}
