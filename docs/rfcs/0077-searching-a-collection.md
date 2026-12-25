---
type: rfc
number: 77
title: Searching a collection by its searchable fields
status: auditing
commits: [c1a72dcf, 708a6793, 7077d4c0, 4010a2e2]
audit: []
depends: [42, 60, 76]
architecture: [architecture/contracts/database.md, architecture/contracts/conformance.md, architecture/collections.md, architecture/adapter-gcp/database.md, architecture/adapter-aws/database.md, architecture/agent-access.md]
changes: [CONTRACT.DATABASE-1 compatible, CONTRACT.DATABASE-8 breaking, CONTRACT.DATABASE-9 compatible, CONTRACT.DATABASE-13 added, CONTRACT.CONFORMANCE-3 breaking, GCP.DATABASE-5 compatible, AWS.DATABASE-5 compatible, COLLECTIONS.CATALOG-4 compatible, COLLECTIONS.CATALOG-7 compatible, COLLECTIONS.DOCUMENT-9 added, COLLECTIONS.LIST-1 compatible, COLLECTIONS.LIST-3 compatible, COLLECTIONS.LIST-5 compatible, COLLECTIONS.LIST-7 breaking, COLLECTIONS.LIST-9 compatible, AGENT.TOOL-19 breaking]
commit-subject: "feat(core): search a collection by its searchable fields (RFC-0077)"
---

# RFC-0077: Searching a collection by its searchable fields

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

The collection listing gets a search that the database runs over the whole collection. It replaces the
filter, which since paging covers only the loaded documents (COLLECTIONS.F-36). The developer marks the searchable
fields, and the listing shows one input for each: a search box for the first text field, a button for
each choice, and the rest under `More`.

Every database adapter accepts the same search and declares how strongly it matches text. The listing
tells the user how each field matches. Defects in the way are fixed. A user limited to some fields
is refused a query by document id (COLLECTIONS.F-37), and Firestore refuses an id beside a range (GCP.F-47). MCP agents
stop getting the store's own error for a missing index (AGENT.F-7).

```ts
// A collection's definition
uiSchema: {
  title: { searchable: true },
  status: { searchable: true },
  body: { showPreview: false }
}
```

```text
Before:
  Filter documents [ hel ]             -> matches among the 50 loaded rows

After, on Firestore:
  ( title starts with… Hel )  ( status: draft v )  ( More v )
After, on Postgres:
  ( title contains… hel )     ( status: draft v )  ( More v )
  -> matches in the whole collection, 50 at a time, Show more for the next
```

## Specification

This RFC implements CONTRACT.U-23, CONTRACT.D-20, COLLECTIONS.U-13, COLLECTIONS.U-14, COLLECTIONS.U-15 and COLLECTIONS.D-19, and AGENT.U-20 for a query that needs an index.

### Decisions

| Decision | Reason | Cost |
| :-- | :-- | :-- |
| One contract, with the matching strength declared by the adapter for each field | Firestore can only match the start of a text. Two fields of one store can differ too, when a project prepared one for word search | The same search can find different documents on different databases |
| Without preparation, every adapter matches at least the start of a text, case included | All three stores can do it without a search index | On Firestore `hel` does not find `Hello` |
| The filter over the loaded rows is removed | It looks like a search of the collection and silently misses what is not loaded | No narrowing while typing |
| Only fields marked `searchable` | Some stores need an index, which the developer creates | Only the document id is searchable until the developer says so |
| A text is searched when submitted, a choice when picked | Each run costs database reads, and a pick is one deliberate step | One more key press than the filter |
| The first text field leads, and rarely used inputs stand under `More` | Most searches are for a title or a name. All inputs side by side took half of a phone's screen | A field under `More` takes one more step, and the schema's order decides which field leads |
| The search is kept in the address | Reloading, the back button and sharing a link keep it | The searched text appears in the web server's access log |
| A missing index shows our message and a reference, and the store's error stays in the log | It is how other failures behave (STORAGE.D-9, SHELL.D-2), and that error names the project and its fields | The developer has to look up the reference in the log |

What each adapter declares:

| Adapter | Match | Ignores case | How | What it reads |
| :-- | :-- | :-- | :-- | :-- |
| `adapter-gcp` | starts with | no | A range on the field | The matches only |
| `adapter-aws` | contains | no | `contains()` in the scan's filter | The table, until the page is full |
| `adapter-postgres` | contains | yes | `ILIKE` | The table, unless the field has a `pg_trgm` index |

### Firestore projects with their own word search

Some Firestore projects keep the words of a text in a second field and query it with
`array-contains`. Firestore's Enterprise edition has a text index, in preview. Both match whole words,
so the contract has `match: 'words'` from the start. A later RFC lets a project point the adapter at
what it prepared, without a change in core:

```ts
// A later RFC, shown only to check that the contract fits
database({
  projectId,
  search: { posts: { title: { words: 'titleWords', ignoresCase: true } } }
})
```

The project keeps filling `titleWords` itself. The adapter only reads it.

### `architecture/contracts/database.md`

#### CONTRACT.DATABASE-1 · Collections, references and snapshots

```ts
type CollectionUiSchema = Record<string, { showPreview?: boolean, searchable?: boolean }>
```

An adapter ignores `uiSchema`, as before.

#### CONTRACT.DATABASE-8 · Query parameters

```ts
interface SearchTerm { field: string, text: string }
interface QueryParams {
  where?: Condition[]                 // all must hold
  search?: SearchTerm[]               // all must hold, together with where (CONTRACT.DATABASE-13)
  limit?: number                      // an integer from 1 to 1000
  pageToken?: string                  // the `next` of the page before, with the same where, search and limit
}
```

The new refusals, thrown as `database/invalid-query: <reason>` before any request:

| Case | Reason |
| :-- | :-- |
| `search` is not a dense array | `search is not a dense array` |
| A term is not an object with a string `field` and a string `text` | `search[<i>] is not a search term` |
| `text` is `''`, is not well-formed Unicode or holds U+0000 | `search[<i>].text is not a searchable text` |
| `field` is the key field | `search[<i>].field is the key` |

#### CONTRACT.DATABASE-9 · Which documents match

A document matches when it matches every condition and every search term (CONTRACT.DATABASE-13). The rest stays.

#### CONTRACT.DATABASE-13 · Searching text

```ts
interface TextSearch { match: 'prefix' | 'contains' | 'words', ignoresCase: boolean }
type textSearch = (reference: CollectionReference, field: string) => TextSearch
```

Every adapter has the member `textSearch`. It returns how a search term on `field` is matched, sends no
request, and answers the same for the adapter's lifetime.

| Case | Outcome |
| :-- | :-- |
| `match: 'prefix'` | A document matches a term when its field holds a string that starts with `text` |
| `match: 'contains'` | A document matches a term when its field holds a string that contains `text` |
| `match: 'words'` | A document matches when its field holds each word of `text` as a whole word. The store or the project decides how words are divided. A `text` without a word matches nothing |
| `ignoresCase: false` | Characters are equal only when they are the same |
| `ignoresCase: true` | `A` to `Z` equal `a` to `z`. Other letters are folded as the store folds them |
| The field is missing, or holds no string | The document matches no term on it |
| `text` holds a character the store treats as a pattern, such as `%`, `_` or `\` | It is matched as itself |

- Level: unit, conformance, contract

### `architecture/contracts/conformance.md`

#### CONTRACT.CONFORMANCE-3 · The database suite

The suite also covers CONTRACT.DATABASE-13, and an equal key beside a comparison of another field (GCP.F-47). It refuses malformed terms. It expects a search to match exactly as
strongly as the adapter's own `textSearch` declares, together with conditions and across pages.

### The adapters

#### GCP.DATABASE-5 · Reading a collection

Added for Firestore: `textSearch` answers `{ match: 'prefix', ignoresCase: false }` for every field. A
search term becomes two conditions on its field:

1. `>=` the text.
2. `<` the smallest string, by UTF-8 bytes, above every string that starts with the text. A text made
   only of U+10FFFF has none.

Both are queried, ordered and paged as any other condition.

Also added, for GCP.F-47 (an equal key beside an inequality): when a condition sets the key equal to an ID,
that condition alone is sent to Firestore. The others are applied in process, to the one document it can
return.

#### AWS.DATABASE-5 · Reading a collection

Added for DynamoDB: `textSearch` answers `{ match: 'contains', ignoresCase: false }` for every field. A
search term adds `attribute_type` of `S` and `contains(<field>, <text>)` to the filter, joined by `AND`.

Postgres has no Specification of its own (CONTRACT.F-58), so CONTRACT.DATABASE-13 and CONTRACT.D-20 state what it does.

### `architecture/collections.md`

#### COLLECTIONS.CATALOG-4 · A collection definition

Added: a field is searchable when `uiSchema[<field>].searchable` is `true`. Its kind (COLLECTIONS.EDITOR-4) says how:

| Kind | Searched by |
| :-- | :-- |
| `string`, `text`, `markdown` | Text, as the adapter matches it (CONTRACT.DATABASE-13) |
| `uuid`, `enum`, `number`, `boolean` | The equal value |
| Any other kind, or a name that is no field of the schema | Not searchable: the definition is refused |

The document id is always searchable, by the equal value. Marking the key field changes nothing. A
refused definition fails with `collection/unsearchable-field: <collection>.<field>`, naming the first
such field in the order of `uiSchema`:

| Definition | When it fails |
| :-- | :-- |
| Configured | `genoa build`, and each time it is resolved (COLLECTIONS.CATALOG-2) |
| Dynamic | Each time it is resolved (COLLECTIONS.CATALOG-2) |

#### COLLECTIONS.CATALOG-7 · A signed dynamic definition

Of the definition itself only its searchable fields are checked when it is read (COLLECTIONS.CATALOG-4). Whoever signs it
checks the rest. Before, nothing in it was checked.

#### COLLECTIONS.DOCUMENT-9 · Queries name readable fields only

Reading a collection with a condition or a search term on a field the principal may not read (COLLECTIONS.DOCUMENT-2)
fails with `documents/unreadable-field: <field>`. It names the first such field, conditions before
search terms, and the adapter is not called. The key field is always allowed, because every document
read carries its id. A malformed query is refused first, as CONTRACT.DATABASE-8 (query parameters) says, whatever
the principal may read.

- Level: unit

#### COLLECTIONS.LIST-1, COLLECTIONS.LIST-3, COLLECTIONS.LIST-5 and COLLECTIONS.LIST-9

| Statement | What changes |
| :-- | :-- |
| COLLECTIONS.LIST-1 (the listing) | During a search the rows and the count are of the documents that match it. The form `<shown> of <n>` is gone |
| COLLECTIONS.LIST-3 (selecting) | `Select all` adds every loaded row. Searching and clearing a search keep the selection |
| COLLECTIONS.LIST-5 (the picker) | A preselected document that a search leaves out stays selected |
| COLLECTIONS.LIST-9 (showing more) | `Show more` continues the same search. An answer that arrives after another search is shown is dropped. A search that is no list of fields with text values answers HTTP 400 `invalid-search` |

#### COLLECTIONS.LIST-7 · Searching the listing

Above the rows stands one input for each searchable field the principal may read, and one for the
document id. They are arranged in this order, each place in the schema's order:

| Place | What it holds |
| :-- | :-- |
| The search box | The first text field, or the document id when no field is searched by text |
| A button for each choice | The `enum` and `boolean` fields |
| `More` | The other text fields, the `number` and `uuid` fields, then the document id unless it is in the search box. Without any of them there is no `More` |

```text
( 🔍 title starts with…                    x )  ( status: draft v )  ( featured v )  ( More (1) v )
12 documents   Clear search
```

| Searched by | The input and its name |
| :-- | :-- |
| Text, `match: 'prefix'` | A text input `<field> starts with` |
| Text, `match: 'contains'` | A text input `<field> contains` |
| Text, `match: 'words'` | A text input `<field> has the words` |
| The equal value of an `enum` or a `boolean` | A button `<field>`, or `<field>: <option>` while the address searches it. It opens a menu of `Any` and the options, with the current one checked |
| The equal value of a `number` | A number input `<field> is`, which takes fractions |
| The equal value of a `uuid` | A text input `<field> is` |
| The document id | A text input `Document id` |

The options of an `enum` are `String(option)` for each option that is a non-empty string, a number or a
boolean, and of options with the same text only the first is offered. Those of a `boolean` are `true`
and `false`. The name of a text field that does not ignore case ends in `, case-sensitive`.

The search box shows its name without that ending, followed by `…`, while it is empty. While it has
the focus and searches a text field, a hint stands below it:

| Match | The hint |
| :-- | :-- |
| `prefix` | `Finds a <field> that starts with this text.` |
| `contains` | `Finds a <field> that contains this text.` |
| `words` | `Finds a <field> that has all these words.` |

`Capital letters matter.` follows when the field does not ignore case, then `Press Enter to search.`

`More` opens a panel with its labelled inputs and a `Search` button. It reads `More (<n>)` while the
address searches `<n>` of its fields.

The search is part of the address: `search.<field>=<value>` for each input filled in, the document id
under the name of the key field. The value of an input or a parameter is read so:

1. Of a repeated parameter only the first counts, also when it is empty.
2. Leading and trailing spaces are dropped, except from the value of an `enum` or a `boolean`.
3. A value that is then empty counts as absent: the input is not filled in, and the address holds no
   search on that field, whether the field can be searched or not.

The inputs show the search of the address.

```text
/collections/posts?search.title=Hel&search.status=draft&selectionId=…
```

| Case | Outcome |
| :-- | :-- |
| `Search` at the search box or in the panel, Enter in an input, or picking an option of a choice | the page moves to the address of all inputs filled in, wherever they stand, and the listing shows the first page of the documents that match all of them, scrolled to its top |
| that address is the current one | the first page is read again, and the browser's history gains no entry |
| `Clear <name>` in the search box, shown while it holds text | the box is emptied. When the address searches its field, the page also moves to the address of the other inputs |
| `Clear search`, shown while the address holds a search | the page moves to the address without a search, and the listing shows the whole collection |
| any of them | the address keeps its other parameters, such as `selectionId` (COLLECTIONS.LIST-5), and the focus is not moved to the start of the page |
| no document matches | `No documents match this search` in place of the rows, and below it a line for each text searched |
| the address searches a field that is not searchable, that the principal may not read, or that does not exist | HTTP 400 `unsearchable-field: <field>`, the same for the three and whatever the value, and no document is read |
| a value is not what its field is searched by: no number, no offered option, or a text or number a document cannot hold (CONTRACT.DATABASE-2) | HTTP 400 `invalid-search: <field>`, and no document is read |
| the store cannot serve the search (CONTRACT.DATABASE-11) | the message below in place of the count and the rows; the inputs stay |

The line for a text is `<field> has to start with “<text>”`, `<field> has to contain “<text>”` or
`<field> has to have the words “<text>”`, by its match. When the field does not ignore case it goes on
with `, with the same capital letters`. It ends with a full stop.

```text
This search needs a database index
Ask a developer to create it, and give them this reference:
3f2a6c1e-…                                             [Copy reference]
```

`Copy reference` copies the reference and then reads `Copied`. When the browser refuses, the error
`Failed to copy the reference` is reported.

The reference is a new UUID, and the full error is logged under it as SHELL.PAGE-2 (error page and correlation
ID) logs an unexpected error. Nothing sent to the browser holds the store's reason.

### `architecture/agent-access.md`

#### AGENT.TOOL-19 · Listing documents

`list_documents` accepts a condition on the key field from every agent that may read the collection
(COLLECTIONS.DOCUMENT-9). It has no `search` parameter.

A query the store cannot serve (CONTRACT.DATABASE-11) no longer passes on the store's reason. The full error is
logged under the reference, as the listing does. Today the agent gets that reason and nothing is logged.

```text
Before: database/unsupported-query: 9 FAILED_PRECONDITION: The query requires an index. You can create it here: https://…
After:  database/unsupported-query: The database needs an index for this query. Reference: 3f2a6c1e-…
```

### Changed scenarios

**COLLECTIONS.J-1b. A user searches a collection.** COLLECTIONS.LIST-7, COLLECTIONS.LIST-1, COLLECTIONS.LIST-9. It replaces filtering the listing.

```mermaid
sequenceDiagram
  actor U as User
  participant L as Listing
  participant D as Document service
  participant A as Database adapter
  rect rgba(154,103,0,0.15)
  L->>A: how each searchable text field is matched (CONTRACT.DATABASE-13)
  L-->>U: a search box, a button per choice, More, each saying what it searches (COLLECTIONS.LIST-7)
  U->>L: title "Hel" and Enter, or an option picked
  L->>D: the first page with search.title=Hel in the address (COLLECTIONS.LIST-7)
  D->>D: refuse a field the principal may not read (COLLECTIONS.DOCUMENT-9)
  D->>A: getCollection(collection, { search, where, limit: 50 }) (CONTRACT.DATABASE-13)
  A-->>D: matching documents, next
  D-->>L: projected documents (COLLECTIONS.DOCUMENT-2)
  L-->>U: the matches, Show more while there are others (COLLECTIONS.LIST-1, COLLECTIONS.LIST-9)
  end
```

**COLLECTIONS.J-1f. A search needs an index the database lacks.** COLLECTIONS.LIST-7. It is new.

```mermaid
sequenceDiagram
  actor U as User
  participant L as Listing
  participant A as Database adapter
  participant G as Server log
  rect rgba(26,127,55,0.15)
  U->>L: title "Hel" and Enter, then status "draft" picked
  L->>A: getCollection with a search term and a condition
  A-->>L: database/unsupported-query with the store's reason (CONTRACT.DATABASE-11)
  L->>G: the full error under a new reference (COLLECTIONS.LIST-7)
  L-->>U: the message and the reference, the inputs stay (COLLECTIONS.LIST-7)
  end
```

## Non-goals

- A search index or full-text service, ranking, and typo tolerance.
- The Firestore option for word search shown above. Only the contract is prepared for it.
- Filling or updating a project's own field of words.
- "Contains" or ignoring case on Firestore. Both need a second, normalized copy of each field.
- Searching lists, nested objects, files and references.
- Ranges and other operators in the listing. `where` already offers them to MCP agents.
- A `search` parameter for MCP's `list_documents`.
- What agents get for other unexpected failures, `tools/failed: <message>` (AGENT.F-8). It affects every tool and gets an RFC of its own.
- Creating indexes for the developer.
- The older screens that show an error's raw text, such as the pages that use a component.

## Critique

**Pros**
- Finds any document of a collection, whatever its size.
- The developer controls the cost: only marked fields can be searched, and only on request.
- An adapter can become stronger later, without any change in core or in a definition.

**Cons & trade-offs**
- The quick filter while typing is gone, also for a collection that fits on one page.
- A project moving from Postgres to Firestore loses "contains" without an error. Only the label changes.
- A field under `More` takes one more step to reach, and picking several choices in turn runs a search for each.
- `textSearch` is required, so an adapter written outside this repository must add it.
- DynamoDB reads the whole table for a rare match. Other queries there do the same, but the search makes such a query easy to send.
- A wrong `searchable` mark makes the whole collection unavailable until it is corrected, not only its search.

**Blindspots & missed edge cases**
- A document id beside other inputs reads that one document on Firestore, whatever else is searched, and needs no index.
- A collection with many choices shows a button for each, and they wrap to several lines.
- Text typed but not submitted is searched too when an option is picked.
- Firestore returns a text search ordered by that field, so searching changes the order of the rows.
- On Firestore two text fields at once need a composite index, and so does a text with an equal value. The developer learns it from the first search that fails.
- Firestore indexes at most 1500 bytes of a field, and queries on longer values may miss documents. The guide advises against marking long `text` or `markdown` fields there.
- A developer who works through an agent no longer sees in the chat which index to create. The reference leads to it in the server log.
- A project's own field of words goes stale when nothing updates it after an edit in the CMS.
- On Postgres, `ILIKE` folds letters outside `A` to `Z` by the database's locale, so `Ž` and `ž` can differ under the `C` locale.
- A field whose name holds a dot gives an address such as `search.a.b`. It is read as the field `a.b`, never as a nested field.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

### Contract (`packages/contracts/src/database/`)

`types.d.ts` gains `SearchTerm`, `TextSearch`, `QueryParams.search` and `searchable`. `adapter.d.ts` gains
`textSearch: (reference: CollectionReference, field: string) => TextSearch`. `index.d.ts` exports both types.

`checkQuery` cannot know the key field, so it takes it as a second, optional parameter:

```ts
declare function checkQuery (params: QueryParams | undefined, key?: string): void
/** Whether `data` matches every search term as `textSearch` says (CONTRACT.DATABASE-13). For adapters that filter in process. */
declare function matchesSearch (data: Record<string, unknown>, search: SearchTerm[], textSearch: (field: string) => TextSearch): boolean
/** The conditions a prefix term means: `>= text`, and `<` the string after every string that starts with it (CONTRACT.DATABASE-13). */
declare function prefixConditions (term: SearchTerm): Condition[]
```

`matchesSearch` folds only `A` to `Z`. It divides words at every character that is no letter, no digit
and no mark (`/[^\p{L}\p{N}\p{M}]+/u`): a combining mark belongs to its word, so `lut` does not match `Žluť` written with
separate marks. `prefixConditions` replaces the last code point by the next one. From U+D7FF the
next is U+E000. It drops a trailing U+10FFFF and goes on with the code point before it.

`checkQuery` refuses a term that is no object, a function included, as it refuses a condition.

Each adapter calls `checkQuery(params, reference.primaryKey.key)`.

### Adapters

| Adapter | How |
| :-- | :-- |
| `adapter-gcp` | In `getCollection`, add `search.flatMap(prefixConditions)` to `params.where` before the conditions are split. `sentToStore` returns only the first `==` condition on the key when there is one (GCP.F-47) |
| `adapter-aws` | `filterOf(conditions, search)` numbers its placeholders over both lists, so that no name repeats |
| `adapter-postgres` | `whereSearch` beside `whereCondition`. `allHaveColumns` also covers the fields of `search` |

For Postgres:

```js
const TEXT_COLUMN_TYPES = ['text', 'character varying', 'character']
const pattern = `%${text.replaceAll(/[\\%_]/g, character => `\\${character}`)}%`
// A text column: `"title" ILIKE ?`, so that a pg_trgm index can serve it.
// Any other column: `(CASE WHEN jsonb_typeof(to_jsonb("v")) = 'string' THEN (to_jsonb("v") #>> '{}') END) ILIKE ?`
```

### Core

Move `Editor/fieldKind.ts` to `packages/core/src/lib/script/database/fieldKind.ts` and update its imports,
because the document service needs `fieldKindOf`.

`packages/core/src/lib/script/database/searchable.ts`, pure:

```ts
type SearchKind = 'text' | 'choice' | 'number' | 'value'
interface SearchableField {
  name: string
  kind: SearchKind
  options: Array<string | number | boolean>   // of a choice: an enum's in the schema's order, a boolean's true and false; otherwise []
  textSearch?: TextSearch                     // of a text
}
function requireSearchableFields (reference: CollectionReference): void          // throws the error of COLLECTIONS.CATALOG-4
function searchableFieldsOf (reference: CollectionReference): Array<Omit<SearchableField, 'textSearch'>>  // without the key field
```

`database.server.ts`:
- calls `requireSearchableFields` in `getCollectionReference` for both kinds of definition;
- calls it for every configured collection when `building`, which fails the build;
- exports `getTextSearch(reference, field): Promise<TextSearch>` through `adapterOf`.

`options` holds one option per text, the first (COLLECTIONS.LIST-7).

`user.server.ts`:

```ts
const getUserSearchableFields: (ctx: AuthContext, reference: CollectionRef) => Promise<SearchableField[]>  // requires read, readable fields only
```

`requireReadableConditions` becomes `requireReadableQuery`. It covers `where`, then `search`, and passes
the key field, read as `reference.primaryKey?.key`, because tests of the service use references without one. `getUserCollection` calls `checkQuery(queryParams,
reference.primaryKey?.key)` between `requireRead` and `requireReadableQuery`, so that no malformed query is
read for its fields.

`routes/(admin)/collections/[collectionName]/search.ts`, pure, used by the server and the browser:

```ts
interface SearchValue { field: string, value: string }
type SearchValues = SearchValue[]                                  // a list, so that a field may be called `toString`
function searchValuesOf (address: URLSearchParams): SearchValues  // the first of each `search.` parameter, as written
function filledIn (values: SearchValues, fields: SearchableField[]): SearchValues  // rules 2 and 3 of COLLECTIONS.LIST-7
function addressWith (url: URL, values: SearchValues): string     // path and query, other parameters kept
function labelOf (field: SearchableField): string                 // the name of a text, number or uuid input
function placeholderOf (field: SearchableField): string           // `title starts with…`
function hintOf (field: SearchableField): string                  // the whole hint of COLLECTIONS.LIST-7, of a text field
function requirementOf (field: SearchableField, text: string): string  // the line below `No documents match this search`

interface SearchInput { field: string, label: string, kind: 'text' | 'number' | 'value', textSearch?: TextSearch }
interface SearchLayout { lead: SearchInput, choices: SearchableField[], more: SearchInput[] }
function layoutOf (fields: SearchableField[], idField: string): SearchLayout  // the document id: `{ field: idField, label: 'Document id', kind: 'value' }`
```

`filledIn` keeps the spaces of a field whose kind is `choice` only. Every other field, one that is not in
`fields` such as the key included, drops them, and is left out when nothing remains. `options` of a boolean
are `true` and `false`, and its kind is `choice`.

`search.server.ts` beside it, because the contract's `checkValues` needs Node:

```ts
class SearchRefusal extends Error { constructor (readonly code: 'unsearchable-field' | 'invalid-search', readonly field?: string) }
interface ListingSearch { values: SearchValues, query: Pick<QueryParams, 'where' | 'search'> }
function readSearch (values: unknown, fields: SearchableField[], key: string): ListingSearch  // throws SearchRefusal
```

`readSearch` works in this order:
1. Refuse what is not an array of `{ field: string, value: string }` with `invalid-search` and no field. `undefined` reads as `[]`.
2. Apply `filledIn`, so that an empty value is never refused.
3. Refuse a field that is neither in `fields` nor the key with `unsearchable-field`.
4. Turn each value into a term or an equal condition of the field's own type.
5. Refuse with `invalid-search` a number that is not finite, an option that is not offered, and what `checkValues` refuses.

`query` has only the members that hold something, so a listing without a search still calls
`getUserCollection(ctx, reference, { limit: 50 })`. The message of a refusal is `<code>: <field>`, or
`<code>` alone without a field.

`+page.server.ts` reads `url.searchParams` and returns `{ collectionReference, searchable, search, documents,
next }`, `search` being the `values` of `readSearch`. A `SearchRefusal` becomes `error(400, message)`. An error named `UnsupportedQueryError` while `search` holds
something is logged with `logErrorWithId(caught, errorId)`, and the page returns `documents: []` and
`missingIndex: { errorId }`. Without a search it propagates.

`mcp/tools/collections.server.ts`: `listDocuments` catches an error named `UnsupportedQueryError`, logs it with
`logErrorWithId` under a new UUID, and throws an `Error` with the message of AGENT.TOOL-19.

`listing.remote.ts`: `nextPage` also takes an optional `search`. It calls `getUserSearchableFields` and
`readSearch`, because its arguments come from the browser, and answers a `SearchRefusal` as the page does.

`SearchForm.svelte` replaces `Filter.svelte`:

```ts
interface Props {
  searchable: SearchableField[]
  search: SearchValues      // the active search, as the page's data gives it
  idField: string           // the name of the key field, for `Document id`
  count?: string            // the count of COLLECTIONS.LIST-1, left out when an index is missing
}
```

It holds the text of every input, `$derived` from `search`, so another address resets them. Every search
calls `goto(address, { refreshAll: true, reset: false, replace })`:
- `address` is `addressWith(page.url, filledIn(values, searchable))`, or without values for `Clear search`;
- `refreshAll` reads the first page again when the address stays the same;
- `reset: false` keeps the focus;
- `replace` is `true` only when `address` is the current path and query.

`goto` is of `$app/navigation`, and `page` of `$app/state`. The form is made of:

| File | What it is |
| :-- | :-- |
| `SearchBox.svelte` | A `form` with the `Search` button, a magnifier, as its only submit button, the input, and `Clear <name>` |
| `ChoiceFilter.svelte` | Skeleton's `Menu` with `Menu.OptionItem` of the type `radio`. An option's value is its position, because an option may be called `Any` |
| `MoreFilters.svelte` | Skeleton's `Popover` with a `form` of its own. A number input has `step="any"`, or the browser would refuse `1.5` |
| `NoMatch.svelte` | `No documents match this search` and the lines of `requirementOf`. Props `searchable` and `search` |
| `MissingIndex.svelte` | The message, the reference and `Copy reference`, in an element of the role `alert`. Prop `errorId` |

Every button that does not submit has `type="button"`. The page shows `NoMatch` and `MissingIndex` in place
of the rows, and scrolls the listing to its top when `documents` of its data changes. Controls are 40 pixels high, with the names and looks of Skeleton's theme.

### Fixtures that change

- `page.server.test.ts` calls `load` without a `url`: its events get one. Its test of the first page compares the whole result, which gains `searchable: []` and `search: []`.
- `user.server.test.ts` mocks `./database.server`: its mock gets `getTextSearch`.
- `listing.remote.test.ts` and `page.server.test.ts` mock the service: their mocks get `getUserSearchableFields`.
- `runtime.test.js` of Postgres answers columns without `data_type`: its rows get one.
- `database.server.test.ts` and `memoryDatabase.ts` build adapters: they get `textSearch`.
- `authors` in the `e2e` tests has two text fields, so `role` is searched under `More`.
- `dynamicDefinition` of the `e2e` file marks `name` as searchable, because the paged collection uses it.

`listing.ts` loses `matchesFilter`, `openingFilter`, `folded` and the filtering form of `documentCount`,
which becomes `documentCount(total: number, hasMore = false)`.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/contracts/src/database/types.d.ts`, `adapter.d.ts`, `index.d.ts` | The types of CONTRACT.DATABASE-1, CONTRACT.DATABASE-8 and CONTRACT.DATABASE-13 |
| `packages/contracts/src/database/query.js`, `query.d.ts` | `checkQuery` for `search`, `matchesSearch`, `prefixConditions` |
| `packages/contracts/src/database/query.test.js`, `types.test-d.ts` | Their tests |
| `packages/conformance/src/database.js` | The search tests |
| `packages/conformance/test/memory.js`, `test/mutants/database.js` | `search` and `textSearch` in the in-memory adapter, and a mutant for each new test |
| `packages/adapter-gcp/src/database/runtime.ts`, `runtime.test.ts` | GCP.DATABASE-5 |
| `packages/adapter-aws/src/database/runtime.ts`, `runtime.test.ts` | AWS.DATABASE-5 |
| `packages/adapter-postgres/src/runtime.js`, `runtime.test.js` | CONTRACT.DATABASE-13 on Postgres |
| `packages/adapter-gcp/test/conformance.test.ts`, `packages/adapter-aws/test/conformance.test.ts`, `packages/adapter-postgres/test/conformance.test.js` | CONTRACT.DATABASE-13 in the title of the database suite |
| `packages/adapter-gcp/README.md`, `packages/adapter-aws/README.md`, `packages/adapter-postgres/README.md` | How each adapter searches |
| `packages/core/src/lib/script/testing/memoryDatabase.ts` | `search` and `textSearch` |
| `packages/core/src/lib/script/database/fieldKind.ts` | Moved from `Editor/`, with the imports of its users |
| `packages/core/src/lib/script/database/searchable.ts`, `searchable.test.ts` | New |
| `packages/core/src/lib/script/database/database.server.ts`, `database.server.test.ts` | The check of definitions, `getTextSearch` |
| `packages/core/src/lib/script/database/user.server.ts`, `user.server.test.ts` | `getUserSearchableFields`, COLLECTIONS.DOCUMENT-9 |
| `packages/core/evidence/permissionMatrix.ts`, `permissionMatrix.test.ts` | A row for `getUserSearchableFields`, allowed to the roles that may call `getUserCollection` |
| `packages/core/src/lib/script/mcp/tools/collections.server.ts`, `collections.test.ts` | AGENT.TOOL-19: a missing index, the key field |
| `packages/core/src/routes/(admin)/collections/[collectionName]/search.ts`, `search.server.ts`, `search.test.ts` | New |
| `packages/core/src/routes/(admin)/collections/[collectionName]/SearchForm.svelte`, `SearchForm.browser.test.ts` | New |
| `packages/core/src/routes/(admin)/collections/[collectionName]/SearchBox.svelte`, `ChoiceFilter.svelte`, `MoreFilters.svelte` | New |
| `packages/core/src/routes/(admin)/collections/[collectionName]/NoMatch.svelte`, `MissingIndex.svelte`, `page.browser.test.ts` | New |
| `packages/core/src/routes/(admin)/collections/[collectionName]/Filter.svelte` | Removed |
| `packages/core/src/routes/(admin)/collections/[collectionName]/+page.server.ts`, `page.server.test.ts` | The search of the address, the refusals, the missing index |
| `packages/core/src/routes/(admin)/collections/[collectionName]/+page.svelte` | The form, the messages, the same search for `Show more` |
| `packages/core/src/routes/(admin)/collections/[collectionName]/listing.ts`, `listing.test.ts` | The filter removed |
| `packages/core/src/routes/(admin)/collections/[collectionName]/listing.remote.ts`, `listing.remote.test.ts` | `search` in `nextPage` |
| `packages/core/genoa.config/collections.js` | `searchable` on `name` and `role` of `authors`, and on `name` and `isA` of `test` |
| `packages/core/e2e/collections.test.ts` | The scenarios below |
| `packages/docs/src/routes/guide/config/services/+page.md`, `packages/docs/src/routes/reference/contracts/database/+page.md` | `searchable`, what each database matches, indexes, long fields on Firestore |
| `.changeset/collection-search.md` | A minor for `contracts`, `conformance`, `core` and the three database adapters |

## Tests

### `packages/contracts/src/database/types.test-d.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.DATABASE-1: searchable is a boolean` | — | A reference has `uiSchema: { body: { searchable: 'yes' } }` | It is a type error, and `true` is none |

### `packages/contracts/src/database/query.test.js` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.DATABASE-8: checkQuery refuses what is not a search term` | Key field `id` | `search` is no array, a sparse array, or holds each malformed term of CONTRACT.DATABASE-8 | It throws the exact reason of the table, with the index of the term |
| `CONTRACT.DATABASE-13: matchesSearch matches as declared` | Fields holding a string, a number, `null`, a list, and nothing | Each match runs with and without `ignoresCase`, on the start, the middle, another case and whole words | Only the outcomes of CONTRACT.DATABASE-13 match |
| `CONTRACT.DATABASE-13: words without a word match nothing` | `match: 'words'` | The text is `!!!` | Nothing matches |
| `CONTRACT.DATABASE-13: a combining mark belongs to its word` | `match: 'words'`, `Žluť` and `हिन्दी` in decomposed form | `lut`, `ह`, then the whole word are searched | Only the whole word matches |
| `CONTRACT.DATABASE-8: checkQuery refuses a function as a term, as it does as a condition` | A function with `field`, `text`, `operator` and `value` | It is sent in `search`, then in `where` | `search[0] is not a search term`, then `where[0] is not a condition` |
| `CONTRACT.DATABASE-13: prefixConditions hold exactly for the strings that start with the text` | Generated strings and texts, U+D7FF, U+E000 and U+10FFFF among their characters | Both conditions run through `matches` | They hold exactly when the string starts with the text (property-based) |

### `packages/conformance/src/database.js` (conformance)

The tests search the field `v`. The test project has a Firestore index of `run`, `batch` and `v`, and no
test adds a condition on another field to a search.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.DATABASE-9: an equal key combines with a comparison of another field` | Two documents with `count` 1 and 2 | The key of the second is queried with `count >= 2`, then with `count < 2` | The second document, then none |
| `CONTRACT.DATABASE-8: malformed search terms are refused` | — | Each malformed term of CONTRACT.DATABASE-8 is sent | Each fails with `database/invalid-query: ` |
| `CONTRACT.DATABASE-13: a search term matches as the adapter declares` | Documents whose `v` is `Hello world`, `hello`, `say Hello`, `Help`, and `Žluť 😀` | `Hello`, `hel`, `ello`, `Hello world` and `Žluť` are searched | The labels are those that `textSearch` promises, `Hello world` always among the matches of `Hello` |
| `CONTRACT.DATABASE-13: a value that is no string matches no term` | The documents of every JSON type | `1`, `true` and `null` are searched | Only strings match |
| `CONTRACT.DATABASE-13: pattern characters are matched as themselves` | `v` is `100%`, `100x`, `a_b`, `axb` and `c\d` | `100%`, `a_b` and `c\d` are searched | Each finds its own document only |
| `CONTRACT.DATABASE-10, CONTRACT.DATABASE-13: a search combines with conditions and pages` | 7 matching documents and 3 others | The search runs with the suite's own conditions on `run` and `batch`, and `limit: 3` | Every match appears exactly once |
| `CONTRACT.DATABASE-13: every search term has to match` | `v` is `Hello world`, `Hello` and `Help` | Two terms on `v` are searched, one that all three match and one that only some match, in both orders | Only the documents that `textSearch` promises for both |

### `packages/conformance/test/database.test.js` (conformance)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.CONFORMANCE-3, CONTRACT.CONFORMANCE-6: each assertion fails against its mutant` | A mutant for each new test: weaker and stronger than declared, matching numbers, patterns not escaped, only the first term used, an equal key that wins alone, terms lost after the first page | The suite runs against each | Exactly the tests the mutant names fail |

### `packages/adapter-gcp/src/database/runtime.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.DATABASE-13, GCP.DATABASE-5: a search term is a range on its field` | The mocked client | `search: [{ field: 'title', text: 'Hel' }]` | `where(title, '>=', 'Hel')`, `where(title, '<', 'Hem')`, ordered by `title`, then the ID |
| `CONTRACT.DATABASE-13, GCP.DATABASE-5: a search resumes after the last title and ID` | A full first page | The second page is read with its token | `startAfter` holds the last title and ID |
| `CONTRACT.DATABASE-9, GCP.DATABASE-5, GCP.F-47: a condition on an equal key is sent alone` | A document that matches the key only, and one that matches both | `id ==` with `count >= 2` | One `where`, on the ID, no `count` in the order, and only the match is returned |
| `CONTRACT.DATABASE-13, GCP.DATABASE-5, GCP.F-47: a search term beside an equal key is applied in process` | One document with the title `Hello`, one with `Other` | The key of each is queried with `search: [{ field: 'title', text: 'Hel' }]` | One `where`, on the ID. The first document is returned, the second is not |
| `CONTRACT.DATABASE-8, GCP.DATABASE-5: a term on the key field is refused` | — | `search` names the key field | `database/invalid-query: search[0].field is the key`, and no request |
| `CONTRACT.DATABASE-13, GCP.DATABASE-5: textSearch declares a case-sensitive prefix` | — | `textSearch(reference, 'title')` | `{ match: 'prefix', ignoresCase: false }`, and no request |

### `packages/adapter-aws/src/database/runtime.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.DATABASE-13, AWS.DATABASE-5: a search term filters by type and contains` | The mocked client | A condition and a term are sent | The filter joins both with `AND`, and no placeholder repeats |
| `CONTRACT.DATABASE-13, AWS.DATABASE-5: a search without a condition is filtered too` | The mocked client | Only `search` is sent, with two terms | The filter holds both terms, joined with `AND` |
| `CONTRACT.DATABASE-8, AWS.DATABASE-5: a term on the key field is refused` | — | `search` names the key field | `database/invalid-query: search[0].field is the key`, and no request |
| `CONTRACT.DATABASE-13, AWS.DATABASE-5: textSearch declares a case-sensitive contains` | — | `textSearch(reference, 'title')` | `{ match: 'contains', ignoresCase: false }`, and no request |

### `packages/adapter-postgres/src/runtime.test.js` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.DATABASE-13: a text column is searched as it is, and any other as its JSON string` | A `text` and a `jsonb` column | Both are searched | `"title" ILIKE` for the first, the typed value for the second |
| `CONTRACT.DATABASE-13: pattern characters are escaped` | — | `50%_\` is searched | The binding is `%50\%\_\\%` |
| `CONTRACT.DATABASE-13: a field without a column matches nothing` | — | An unknown field is searched | An empty page |
| `CONTRACT.DATABASE-8: a term on the key field is refused` | — | `search` names the key field | `database/invalid-query: search[0].field is the key`, and no request |
| `CONTRACT.DATABASE-13: textSearch declares a contains that ignores case` | — | `textSearch(reference, 'title')` | `{ match: 'contains', ignoresCase: true }`, and no request |

### `packages/adapter-postgres/test/conformance.test.js` (conformance)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.DATABASE-13: a text column is searched on a real Postgres` | A document titled `50%_\ Hello` in the `text` column `title`, and one titled `50 Hello` | `%_\ hel` is searched in `title` | Only the first is found |

### `packages/core/src/lib/script/database/searchable.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COLLECTIONS.CATALOG-4: each kind of a marked field says how it is searched` | A schema with a field of every kind of COLLECTIONS.EDITOR-4 | Each is marked in turn | The searchable kinds are listed with their kind and options, in the schema's order |
| `COLLECTIONS.CATALOG-4, COLLECTIONS.LIST-7: an enum offers each text once` | `enum: ['1', 1, '', null, 'a']` | `searchableFieldsOf` runs | The options are `'1'` and `'a'` |
| `COLLECTIONS.CATALOG-4: a field that cannot be searched is refused` | A marked list, object, file, reference and unknown name | `requireSearchableFields` runs | It throws `collection/unsearchable-field: <collection>.<field>` for the first |
| `COLLECTIONS.CATALOG-4: marking the key field changes nothing` | The key field is marked, in the schema and not in it | Both functions run | Nothing is thrown, and the key is not listed |

### `packages/core/src/lib/script/database/database.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COLLECTIONS.CATALOG-2, COLLECTIONS.CATALOG-4: resolving a definition with an unsearchable field fails` | A configured and a dynamic definition that mark a list | Each is resolved | `collection/unsearchable-field: <collection>.<field>` |
| `COLLECTIONS.CATALOG-4: an unsearchable field of a configured definition fails the build` | `building` is true | The module is loaded | It rejects with the same error |

### `packages/core/src/lib/script/database/user.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COLLECTIONS.DOCUMENT-9: a condition or a search term on an unreadable field is refused` | A reader limited to `name` | A condition on `isA`, then a term on `markdown` | `documents/unreadable-field: <field>`, and the adapter is not called |
| `COLLECTIONS.LIST-7, COLLECTIONS.DOCUMENT-1, COLLECTIONS.DOCUMENT-2: the searchable fields are the readable ones, with how their text is matched` | A definition that marks `name`, `markdown` and `isA`, and a reader limited to `name` and `isA` | `getUserSearchableFields` runs, then again without the read permission | `name` with the adapter's `textSearch` and `isA` without one, in the schema's order. Then a denial, and no `getTextSearch` |
| `COLLECTIONS.DOCUMENT-9, COLLECTIONS.F-37: the key field is always allowed` | A reader limited to `name` | A condition on `id` | The document is returned with `name` only |
| `COLLECTIONS.DOCUMENT-9, CONTRACT.DATABASE-8: a malformed query is refused before its fields are read` | An unrestricted reader, then one limited to `name` | `{ search: null }`, `{ search: [null] }`, `{ where: 'x' }` and `{ where: [null] }` are sent | Each fails with `database/invalid-query: `, and the adapter is not called |

### `packages/core/src/lib/script/mcp/tools/collections.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `AGENT.TOOL-19: a condition on the key field is allowed to a restricted agent` | The restricted reader | `list_documents` with a condition on `id` | The one document is returned |
| `AGENT.TOOL-19, AGENT.F-7: a query that needs an index answers a reference and logs the error` | The adapter fails with `UnsupportedQueryError('SECRET-REASON')` | `list_documents` runs | The text is that of AGENT.TOOL-19, without `SECRET-REASON`, and the log holds the reference and the reason |

### `packages/core/src/routes/(admin)/collections/[collectionName]/search.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COLLECTIONS.LIST-7: the address is read as a query` | A field of every kind | An address fills in each | Text becomes a term, the others equal conditions of the field's own type, the id a condition on the key |
| `COLLECTIONS.LIST-7: spaces are dropped except from options, and nothing is left of an empty value` | A text, a number, the id and an enum with the option `' a'` | Each holds spaces around a value, then only spaces | The value without spaces, and `' a'` as it is. Then the three are absent from `values` and `query`, and the enum is refused |
| `COLLECTIONS.LIST-7: of a repeated parameter only the first counts` | — | `search.name=a&search.name=b`, then `search.name=&search.name=b` | `a`, then no search |
| `COLLECTIONS.LIST-7: a field may have any name` | Fields `toString` and `a.b` | Both are searched | Both reach the query, and an unmarked `constructor` is refused |
| `COLLECTIONS.LIST-7: a field that cannot be searched is refused` | — | The address names an unmarked and an unknown field, then an unknown one with an empty value | `unsearchable-field` with the field, then no search |
| `COLLECTIONS.LIST-7: a field that cannot be searched is refused whatever its value` | An unmarked field | Its value holds U+0000 | `unsearchable-field` with the field, not `invalid-search` |
| `COLLECTIONS.LIST-7: a value the field cannot hold is refused` | A number, an enum, a boolean, a text and the id | `x` and `1e200`, an unknown option, `maybe`, and texts with U+0000 and a lone surrogate | `invalid-search` with the field |
| `COLLECTIONS.LIST-9: what is no list of values is refused` | — | `null`, a string, `[{ field: 'name', value: 1 }]`, then `undefined` | `invalid-search` without a field for each, and no search for `undefined` |
| `COLLECTIONS.LIST-7: the address keeps its other parameters` | `?selectionId=s&search.old=1` | `addressWith` runs with new values, then with none | `selectionId` stays, and only the given values are searched |
| `COLLECTIONS.LIST-7: the label says how a field matches` | Every match, with and without case | `labelOf` runs | The labels of COLLECTIONS.LIST-7 |
| `COLLECTIONS.LIST-7: the box says how its field matches` | Every match, with and without case | `placeholderOf`, `hintOf` and `requirementOf` run | The texts of COLLECTIONS.LIST-7 |
| `COLLECTIONS.LIST-7: the first text field leads, choices are buttons, the rest is under More` | A number, an enum, two texts, a boolean and a uuid, in this order | `layoutOf` runs | The first text leads, the enum and the boolean are choices, and the number, the second text, the uuid and `Document id` are under `More` |
| `COLLECTIONS.LIST-7: without a text field the document id leads` | Only an enum, then no field at all | `layoutOf` runs | `Document id` leads, and nothing is under `More` |

### `packages/core/src/routes/(admin)/collections/[collectionName]/SearchForm.browser.test.ts` (unit)

It replaces the four tests written for the first form.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COLLECTIONS.LIST-7: the box, the choices and More hold every input in order` | Two texts, an enum, a boolean, a number and a uuid, all in the address | The form is mounted, and `More` opened | Each input has its place, name and value. `More` reads `More (4)`, with the document id in the address |
| `COLLECTIONS.LIST-7: Enter and Search submit every input filled in` | A text in the box, one under `More` with spaces only, and an id | Enter is pressed in the box, then `Search` in the panel | The page moves to an address with the text and the id only, both times |
| `COLLECTIONS.LIST-7: picking an option searches at once, with what is typed` | A text typed in the box, and an enum with the option `' a'` | The option is picked, then `Any` | The page moves to an address with the text and `' a'` as it is, then with the text only |
| `COLLECTIONS.LIST-7: a choice shows its option, and the menu checks it` | An enum with an option `Any`, in the address | The menu is opened | The button reads `<field>: Any`, and the second item `Any` is checked |
| `COLLECTIONS.LIST-7: the document id stands under the name of the key field` | The key field `slug`, with and without a text field | `Document id` is filled in, and Enter pressed | The address holds `search.slug` |
| `COLLECTIONS.LIST-7: the number input takes fractions` | A number field | `1.5` is filled in, and Enter pressed | The page moves to an address with `1.5` |
| `COLLECTIONS.LIST-7: the same search is read again without a new history entry` | The address holds the search | Enter is pressed without a change, then after one | `goto` gets `refreshAll: true` and `reset: false` both times, and `replace: true` only the first |
| `COLLECTIONS.LIST-7: Clear empties the box, and searches when its field was searched` | A text only typed, then one in the address beside a choice | `Clear <name>` is pressed | The box is empty and the page stays. Then the page moves to an address with the choice only |
| `COLLECTIONS.LIST-7: Clear search is shown during a search only` | An address with and without a search | The form is mounted | `Clear search` is shown only for the first, and moves to the address without a search |
| `COLLECTIONS.LIST-7: the inputs follow the address` | A mounted form | Its `search` changes | Every input shows the new search |
| `COLLECTIONS.LIST-7: the empty box shows what it searches` | A text field, then none | The form is mounted | The box shows `title starts with…`, then `Document id…` |
| `COLLECTIONS.LIST-7: the hint is shown while the box has the focus` | A text field, then none | The box gets the focus and loses it | The hint of COLLECTIONS.LIST-7 is shown and gone. `Document id` has none |

### `packages/core/src/routes/(admin)/collections/[collectionName]/page.browser.test.ts` (unit)

It mounts `+page.svelte` with a mocked `nextPage`.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COLLECTIONS.J-1f, COLLECTIONS.LIST-7: a missing index shows no count and no rows` | `missingIndex` with an id | The page is mounted, and `Copy reference` pressed | The message and the id are shown, and no text `<n> documents`. The clipboard holds the id, and the button reads `Copied` |
| `COLLECTIONS.LIST-7: a refused copy is reported` | A clipboard that refuses | `Copy reference` is pressed | `Failed to copy the reference` is reported |
| `COLLECTIONS.LIST-7: a search without a match says what a text has to be` | Two texts and a choice are searched, and no document | The page is mounted | `No documents match this search` and a line for each text, none for the choice |
| `COLLECTIONS.LIST-7: another search is shown from its top` | More rows than fit, scrolled down | `Show more` appends rows, then the page's data changes to another search | The listing stays where it is, then is at its top |
| `COLLECTIONS.LIST-9: Show more continues the same search` | A search and a next page | `Show more` is pressed | `nextPage` gets the search and the token |
| `COLLECTIONS.LIST-9: an answer that arrives after another search is dropped` | `Show more` waits for its answer | The page's data changes to another search, then the answer arrives | Only the rows of the new search are shown |

### `packages/core/src/routes/(admin)/collections/[collectionName]/page.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COLLECTIONS.LIST-1, COLLECTIONS.LIST-7: load searches with the address` | `?search.name=Ada` | `load` runs | `getUserCollection` gets the term and `limit: 50` |
| `COLLECTIONS.LIST-7: an unreadable, an unmarked and an unknown field answer alike` | A reader limited to `name` | The address names each | HTTP 400 `unsearchable-field: <field>`, and `getUserCollection` is not called |
| `COLLECTIONS.LIST-7: a value its field cannot hold answers 400` | A number field | `?search.count=x` | HTTP 400 `invalid-search: count`, and `getUserCollection` is not called |
| `COLLECTIONS.LIST-7: a missing index is reported with a reference only` | `getUserCollection` fails with `UnsupportedQueryError('SECRET-REASON')` | `load` runs with a search | It returns `missingIndex.errorId`, the log holds both, and the data does not hold `SECRET-REASON` |
| `COLLECTIONS.LIST-7: any other failure propagates` | `getUserCollection` fails otherwise | `load` runs with a search | The same error is thrown |
| `COLLECTIONS.LIST-7: the document id is searched under the name of the key field` | A collection with the key field `slug` | `?search.slug=d1` | `getUserCollection` gets the condition on `slug` |

### `packages/core/src/routes/(admin)/collections/[collectionName]/listing.remote.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COLLECTIONS.LIST-7, COLLECTIONS.LIST-9: nextPage continues the same search` | A search and a token | `nextPage` runs | `getUserCollection` gets the term, the token and `limit: 50` |
| `COLLECTIONS.LIST-7, COLLECTIONS.LIST-9: nextPage refuses a search the address would refuse` | An unsearchable field | `nextPage` runs | HTTP 400 `unsearchable-field: <field>` |
| `COLLECTIONS.LIST-9: nextPage refuses a malformed search` | `search: null` | `nextPage` runs | HTTP 400 `invalid-search`, and no document is read |
| `COLLECTIONS.LIST-7, COLLECTIONS.LIST-9: nextPage reads the document id under the name of the key field` | A collection with the key field `slug` | `search` holds `slug` | `getUserCollection` gets the condition on `slug` |

### `packages/core/src/routes/(admin)/collections/[collectionName]/listing.test.ts` (unit)

The four tests of the filter and of `<shown> of <n>` are removed with what they test.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COLLECTIONS.LIST-1: documentCount appends loaded while hasMore is true, keeping singular` | 0, 1 and 50 documents | `documentCount` runs with and without more | `0 documents`, `1 document`, `50 documents loaded` and the like |

### `packages/core/e2e/collections.test.ts` (e2e)

The test of COLLECTIONS.J-1b and the filter steps of the test of COLLECTIONS.J-1e are replaced.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COLLECTIONS.J-1b, COLLECTIONS.LIST-1, COLLECTIONS.LIST-3, COLLECTIONS.LIST-7, COLLECTIONS.LIST-9: a search finds documents that are not loaded` | 55 documents named `<run> paged <n>`, one row selected | Their common start is searched, `Show more` is pressed, one is searched by its whole name, then the search is cleared | 50, then 55 documents, then the one. The address holds the search, going back restores it, and the selection stays |
| `COLLECTIONS.LIST-7: a search by document id, and one without a match` | A document | Its id is searched, then a random UUID | The one row, then `No documents match this search` |
| `COLLECTIONS.LIST-7, GCP.F-47: a document id is searched together with a text` | A document of `authors` | Its id is searched with the start of its name, then with another text | The one row, then `No documents match this search` |
| `COLLECTIONS.J-1f, COLLECTIONS.LIST-7: a missing index shows a message and a reference` | `authors`, without a composite index of `name` and `role` | Both are searched, the second under `More` | The message and the reference are shown, no count, and the inputs stay. The server log holds the reference and Firestore's error, the page does not hold `console.firebase.google.com` |
| `COLLECTIONS.LIST-5, COLLECTIONS.LIST-7: a search in the picker keeps the picker` | A picker with a preselected document | Another document is searched, selected and confirmed | The opener receives both |
| `COLLECTIONS.LIST-7: searching again after Show more shows the first page` | The 55 documents, all loaded | Enter is pressed in the empty box | 50 documents again, and going back leaves the listing |
| `COLLECTIONS.J-1e, COLLECTIONS.LIST-1, COLLECTIONS.LIST-3, COLLECTIONS.LIST-9: pages a collection of more than 50 documents with Show more` | As today | As today, without the filter | As today |

## Steps

1. Commit the architecture change and this RFC.
2. In a session that has not seen an implementation, write every test above. A test of what does not
   exist yet is marked `it.fails`. It reaches a missing module or export through an `import()` of a
   path in a variable, so that every type check still passes.
3. Commit the tests marked `it.fails`. Three parts cannot be expected to fail. They are written now, kept
   out of the working tree as patches, and applied and committed later:
   - the type test of CONTRACT.DATABASE-1, in step 5;
   - the conformance suite with its in-memory adapter, its mutants and the Postgres test, in step 5;
   - the changes to tests that pass today: the lost filter and the fixtures above, in step 6.
4. Implement the contract, the three adapters, `memoryDatabase.ts` and the adapters that core's tests
   build, in one commit, because `textSearch` is required.
5. Apply and commit the conformance suite and the type test.
6. Implement core, with the last patch in the same commit. Remove each `it.fails` as its test passes, and change no assertion.
7. Update the docs site and the READMEs, and add the changeset.
8. Make the architecture documents current: drop the markers, name the test files, set `verified`, and
   close COLLECTIONS.F-36, COLLECTIONS.F-37, GCP.F-47 and AGENT.F-7.
9. Set `status: auditing` with `commits`.

### The amendment of 2026-12-22

The code of steps 4 to 7 was written, not committed, and then checked by an agent that did not write it.
COLLECTIONS.U-15, two defects and eight gaps in the tests came from that. They are part of this RFC:
- its new tests are written in a session that has not seen the code, and fail without it where the code has to change;
- a test that passes at once closes a gap, and is proved by breaking the code;
- the commits of steps 4 to 7 follow after the redesign, so no commit holds the first form.

## Verification

| Command | Expected |
| :-- | :-- |
| `pnpm --filter @genoacms/contracts --filter @genoacms/conformance --filter @genoacms/adapter-gcp --filter @genoacms/adapter-aws --filter @genoacms/adapter-postgres test` | Every test passes |
| `pnpm exec vitest run --maxWorkers=4` in `packages/core` | Every test passes |
| `pnpm --filter @genoacms/core run check` | 0 errors |
| `pnpm run lint` | Passes |
| `GENOACMS_TEST_GCP=1 pnpm --filter @genoacms/core exec vitest run --mode e2e e2e/collections.test.ts` | Every test passes on real Firestore |
| `GENOACMS_TEST_GCP=1 pnpm --filter @genoacms/adapter-gcp run test:conformance` | Every test passes on real Firestore |
| `node docs/tools/check-docs.mjs docs` | 0 errors |

The Postgres suite runs with `GENOACMS_TEST_POSTGRES=1` against a local Postgres 16. The DynamoDB suite
needs an AWS account and runs in CI on `main`.

A falsification audit covers every statement in `changes`, and a scenario audit COLLECTIONS.J-1b and COLLECTIONS.J-1f, before the
RFC is `implemented`.
