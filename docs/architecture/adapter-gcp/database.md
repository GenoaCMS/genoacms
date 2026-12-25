---
type: architecture
title: GCP database: Firestore
codes: [DATABASE]
verified: 4010a2e2
---

# GCP database: Firestore

Part of the [GCP adapter architecture](README.md). Markers, IDs and test references as defined there.

## Overview

`@genoacms/adapter-gcp/database` serves GenoaCMS collections from Firestore in native mode. A
project may hold several Firestore databases, and each provider names one.

Collection definitions, static ones from the config and dynamic ones stored, signed, under
`.genoacms/databases/<database>/collections/` in the default bucket, are core's concern. The adapter receives only a
reference carrying a collection name.

### Open findings

None.

## Specification

### Descriptor

#### GCP.DATABASE-1 · Descriptor

Specifier `@genoacms/adapter-gcp/database`, kind `database`. Runtime specifier `@genoacms/adapter-gcp/database/runtime`. Options `projectId: string` (required), `databaseId?: string`, `credentials?: Secret<ServiceAccount>` decoded as JSON. Validation follows SHARED-2 and SHARED-3.

- Test: `packages/adapter-gcp/src/database/descriptor.test.ts`
- Level: unit

### Runtime

#### GCP.DATABASE-2 · One client per provider

One `Firestore({ projectId, databaseId, credentials? })` client per provider (SHARED-4). `databaseId` defaults to `(default)`. Without `credentials`, none is passed.

- Test: `packages/adapter-gcp/src/database/runtime.test.ts`
- Level: unit

#### GCP.DATABASE-3 · Collections by name

A collection reference `{ name }` addresses the Firestore collection `name` in that database. No prefix, no mapping.

- Test: `packages/adapter-gcp/src/database/runtime.test.ts`, `packages/adapter-gcp/test/conformance.test.ts`
- Level: unit, contract

#### GCP.DATABASE-4 · Creating a document

`createDocument(ref, data)` takes a new reference from `collection.doc()` and writes `data` with the key field set to its ID, in one write, after the key field of `data` is ignored and the values are checked (CONTRACT.DATABASE-2 to CONTRACT.DATABASE-4). It returns `{ reference: { collection: ref, id }, data }`, where `data` is the input with the key field, not re-read.


- Test: `packages/adapter-gcp/src/database/runtime.test.ts`, `packages/adapter-gcp/test/conformance.test.ts` (unverified: the contract level, against the real store, has not run)
- Level: unit, contract

#### GCP.DATABASE-5 · Reading a collection

`getCollection(ref, params)` is a Firestore query (CONTRACT.DATABASE-8 to CONTRACT.DATABASE-10): one `where` per condition, with the field as a `FieldPath` and the key field as `FieldPath.documentId()`; ordered by each field of an inequality condition, in name order, then by document ID; `limit` as given, and every fetched document filtered again with the contract's matching, so the adapter fetches on until it has `limit` matches or the query ends. A key condition on an ID Firestore cannot hold (empty, with `/`, `.`, `..`, matching `__.*__`, or over 1500 bytes) answers an empty page for `==`, ignores `!=`, and is applied in process for an order condition. When a condition sets the key equal to an ID, that condition alone is sent, and the others are applied in process (F-47). The page token holds the last document's values of the inequality fields, in order, and its ID; one with another number of values is refused with `database/invalid-query:`. Every document read has the key field equal to its ID. A `FAILED_PRECONDITION` naming a missing index becomes `UnsupportedQueryError` (CONTRACT.DATABASE-11).

`textSearch` answers `{ match: 'prefix', ignoresCase: false }` for every field (CONTRACT.DATABASE-13). A search term becomes two conditions on its field, `>=` the text and `<` the smallest string, by UTF-8 bytes, above every string that starts with it, and both are queried, ordered and paged as any other condition; a text made only of U+10FFFF has no second one.


- Test: `packages/adapter-gcp/src/database/runtime.test.ts`, `packages/adapter-gcp/test/conformance.test.ts` (unverified: the contract level, against the real store, has not run)
- Level: unit, contract

#### GCP.DATABASE-6 · Reading a document

`getDocument({ collection, id })` returns `{ reference, data }` with the key field equal to the ID, or `undefined` when the document does not exist or the ID is one Firestore cannot hold (CONTRACT.DATABASE-5).


- Test: `packages/adapter-gcp/src/database/runtime.test.ts`, `packages/adapter-gcp/test/conformance.test.ts` (unverified: the contract level, against the real store, has not run)
- Level: unit, contract

#### GCP.DATABASE-7 · Updating and deleting

`updateDocument(ref, data)` is Firestore's `update` of each given field, passed as a `FieldPath` so a dotted name is one top-level field: a merge that fails with `DocumentNotFoundError` when the document does not exist, Firestore's `NOT_FOUND` included (CONTRACT.DATABASE-6). The key field is ignored when `undefined` or equal to the ID, and otherwise throws `database/key-immutable: <key>` before any request (CONTRACT.DATABASE-3); an update left with no field reads the document instead. It returns `{ reference: ref, data }` with the input `data`. `deleteDocument(ref)` deletes, deleting a missing document or an ID Firestore cannot hold is not an error. Other errors propagate.


- Test: `packages/adapter-gcp/src/database/runtime.test.ts`, `packages/adapter-gcp/test/conformance.test.ts` (unverified: the contract level, against the real store, has not run)
- Level: unit, contract

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-19 | Names pass through unchanged | DATABASE-3 | [why](database.background.md#d-19) |
