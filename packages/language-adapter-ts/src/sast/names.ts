// COMPONENTS.CODE-11
const ALLOWED_NAMES: ReadonlySet<string> = new Set([
  'undefined', 'NaN', 'Infinity',
  'Object', 'Array', 'String', 'Number', 'Boolean', 'Symbol', 'BigInt', 'Math', 'JSON', 'Date', 'Intl', 'RegExp',
  'Map', 'Set', 'WeakMap', 'WeakSet', 'Promise',
  'Error', 'TypeError', 'RangeError',
  'ArrayBuffer', 'DataView', 'Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array',
  'Int32Array', 'Uint32Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array',
  'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'encodeURI', 'decodeURI', 'encodeURIComponent',
  'decodeURIComponent', 'structuredClone', 'atob', 'btoa',
  'URL', 'URLSearchParams', 'TextEncoder', 'TextDecoder',
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame',
  'queueMicrotask', 'performance',
  'Node', 'Element', 'HTMLElement', 'SVGElement', 'Event', 'CustomEvent', 'IntersectionObserver', 'ResizeObserver',
  'matchMedia',
  'Path2D', 'ImageData',
  'FormData', 'Blob', 'AbortController',
  'console', 'crypto'
])

// COMPONENTS.CODE-11
const ELEMENT_CLASS = /^(HTML|SVG)[A-Z][A-Za-z]*Element$/

const isAllowedName = (name: string): boolean => ALLOWED_NAMES.has(name) || ELEMENT_CLASS.test(name)

export { ALLOWED_NAMES, isAllowedName }
