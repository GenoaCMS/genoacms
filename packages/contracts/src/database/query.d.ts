import type { Condition, QueryParams, SearchTerm, TextSearch } from './types.d.ts'

/**
 * Throws `database/invalid-query: <reason>` unless `params` match the types of CONTRACT.DATABASE-8. No search term
 * may name `key`, the key field.
 */
declare function checkQuery (params: QueryParams | undefined, key?: string): void

/** Throws `database/unsupported-value: <path>` for the first value of `data` that is not JSON (CONTRACT.DATABASE-2). */
declare function checkValues (data: Record<string, unknown>): void

/** Whether `data`, with its key field, matches every condition (CONTRACT.DATABASE-9). */
declare function matches (data: Record<string, unknown>, conditions: Condition[]): boolean

/** Whether `data` matches every search term as `textSearch` says (CONTRACT.DATABASE-13). For adapters that filter in process. */
declare function matchesSearch (data: Record<string, unknown>, search: SearchTerm[], textSearch: (field: string) => TextSearch): boolean

/** The conditions a prefix term means: `>= text`, and `<` the string after every string that starts with it (CONTRACT.DATABASE-13). */
declare function prefixConditions (term: SearchTerm): Condition[]

/** An opaque page token: base64url of the JSON of `value`. */
declare function encodeToken (value: unknown): string

/** Throws `database/invalid-query: unknown page token` for a token `encodeToken` did not issue. */
declare function decodeToken (token: unknown): any

export {
  checkQuery,
  checkValues,
  matches,
  matchesSearch,
  prefixConditions,
  encodeToken,
  decodeToken
}
