/**
 * The prop-name rules of the attribute vocabulary, shared by the CMS and the consumer SDK.
 *
 * The attribute types themselves are declared in `attributes.d.ts`.
 */

// COMPONENTS.CATALOG-15
const PROP_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]*$/

// COMPONENTS.CATALOG-15
const RESERVED_PROP_NAMES = new Set([
  'key', 'ref', 'is', 'passthrough',
  'constructor', 'hasOwnProperty', 'isPrototypeOf',
  'propertyIsEnumerable', 'toLocaleString', 'toString', 'valueOf'
])

/**
 * Why a value does not qualify as a prop name, or `undefined` when it does.
 *
 * @param {unknown} name
 * @returns {import('./attributes.d.ts').PropNameIssue | undefined}
 */
function propNameIssue (name) {
  if (typeof name !== 'string' || name === '') return 'missing'
  if (!PROP_NAME_PATTERN.test(name)) return 'invalid'
  if (RESERVED_PROP_NAMES.has(name)) return 'reserved'
  return undefined
}

export { PROP_NAME_PATTERN, RESERVED_PROP_NAMES, propNameIssue }
