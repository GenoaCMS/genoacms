const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/

// LIQUID.ADAPTER-2
export const literal = (value: string | number | boolean | null): string => {
  if (typeof value === 'number') return String(value)
  return JSON.stringify(value).replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029')
}

// LIQUID.ADAPTER-2
export const variable = (name: string): string => {
  if (!IDENTIFIER.test(name)) throw new Error(`'${name}' cannot name a variable`)
  return `$${name}`
}
