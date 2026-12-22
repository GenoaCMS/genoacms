---
title: Database contract
---

What a database adapter implements, as `@genoacms/contracts/database` declares it. How an adapter is
shaped and registered is under [adapters](/guide/adapters); how a config declares collections is
under [services](/guide/config/services#Database).

A collection's `schema` and `primaryKey.schema` are `JsonSchema`: a JSON Schema object, typed
structurally. The contract carries schemas and never validates them; GenoaCMS validates documents
against them itself.

## Types

@include ../../../../../../contracts/src/database/types.d.ts

## Adapter

@include ../../../../../../contracts/src/database/adapter.d.ts

`create` receives the databases bound to the provider as `ctx.resources`.

## Searching

`getCollection` takes search terms in `search`, beside the conditions in `where`. A document is
returned when it matches every condition and every term. Every adapter has `textSearch`, which says
how a term on a field is matched. It sends no request, and its answer does not change for the
adapter's lifetime.

| `textSearch` answers | A document matches a term when its field holds |
| :-- | :-- |
| `match: 'prefix'` | A string that starts with `text` |
| `match: 'contains'` | A string that contains `text` |
| `match: 'words'` | A string with each word of `text` as a whole word. The store or your project decides how words are divided. A `text` without a word matches nothing |

With `ignoresCase: false`, characters are equal only when they are the same. With
`ignoresCase: true`, `A` to `Z` equal `a` to `z`, and other letters are folded as the store folds
them. A field that is missing or holds no string matches no term. Characters the store treats as a
pattern, such as `%`, `_` and `\`, are matched as themselves.

A term with an empty `text`, one a document cannot hold, or one on the key field is refused with
`database/invalid-query: <reason>`. Search the key with an `==` condition instead. An adapter passes the
key field's name to `checkQuery` for this.

`@genoacms/contracts/database/query` has two helpers for adapters: `matchesSearch`, for those that
filter in process, and `prefixConditions`, which turns a prefix term into the two conditions that mean
it.

The adapters of GenoaCMS declare these for every field:

| Adapter | Match | Ignores case |
| :-- | :-- | :-- |
| `@genoacms/adapter-gcp` | `prefix` | No |
| `@genoacms/adapter-aws` | `contains` | No |
| `@genoacms/adapter-postgres` | `contains` | Yes |

A field is searchable in the CMS when `uiSchema` marks it; adapters ignore `uiSchema`. Indexes, costs
and the limit on long fields on Firestore are under
[search](/guide/config/services#Search).

## Custom schemas

`@genoacms/contracts/schemas` exports fields that point outside a document:

@include ../../../../../../contracts/src/schemas.d.ts
