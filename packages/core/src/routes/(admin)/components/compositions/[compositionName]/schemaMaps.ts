import type { ComponentHeader } from '#lib/script/components/componentHeader/component/types.js'

/** COMPONENTS.COMPOSITION-19: the headers the edits consult, keyed by component uid. */
const headersOf = (schemas: Record<string, ComponentHeader>): Map<string, ComponentHeader> =>
  new Map(Object.entries(schemas))

/** COMPONENTS.COMPOSITION-21: every component the editor holds a header for counts as published; the server decides again on save. */
const publishedUidsOf = (schemas: Record<string, ComponentHeader>): ReadonlySet<string> =>
  new Set(Object.keys(schemas))

export { headersOf, publishedUidsOf }
