---
type: architecture
title: AWS database: DynamoDB
codes: [DATABASE]
verified: 4010a2e2
---

# AWS database: DynamoDB

Part of the [AWS adapter architecture](README.md). Markers, IDs and test references as defined there.

## Overview

`@genoacms/adapter-aws/database` serves GenoaCMS collections from DynamoDB. Collection definitions,
static ones from the config and signed ones stored under
`.genoacms/databases/<database>/collections/` in the default bucket, are core's concern. The adapter receives a reference carrying the collection's name and its
primary key.

### Open findings

None.

## Specification

### Descriptor

#### AWS.DATABASE-1 · Descriptor

Specifier `@genoacms/adapter-aws/database`, kind `database`. Runtime specifier `@genoacms/adapter-aws/database/runtime`. Options `region: string` (required) and `credentials?: Secret<AwsCredentials>`, decoded as JSON. Validation follows SHARED-2 and SHARED-3.

- Test: `packages/adapter-aws/src/database/descriptor.test.ts`
- Level: unit

### Runtime

One `DynamoDBClient` per provider (SHARED-4). Every error not named below propagates unchanged (D-2).

#### AWS.DATABASE-2 · Collections are tables

A collection reference `{ name, primaryKey: { key, schema } }` addresses the table `name`, whose partition key is the attribute `key`, of type string. Every method first refuses a collection whose `primaryKey.schema.type` is not `'string'`, with `database/unsupported-key-type: <name>`, before any request.

- Test: `packages/adapter-aws/src/database/runtime.test.ts`, `packages/adapter-aws/test/contract/database.test.ts`
- Level: unit, contract

#### AWS.DATABASE-3 · Values

A document's fields are written as DynamoDB attributes: a string as `S`, a finite number as `N` (its decimal string), a boolean as `BOOL`, `null` as `NULL`, an array as `L` and a plain object as `M`, recursively. A field whose value is `undefined` is omitted. Any other value, including `NaN`, `Infinity`, `undefined` in an array, a `bigint`, a `Date` or another class instance, throws `database/unsupported-value: <path>` before any request, where `<path>` is the field's dotted path, with array indexes as numbers. Read attributes convert back the same way, `N` as a JavaScript number.

- Test: `packages/adapter-aws/src/database/runtime.test.ts`, `packages/adapter-aws/src/database/values.test.ts`, `packages/adapter-aws/test/contract/database.test.ts`
- Level: unit, contract

#### AWS.DATABASE-4 · Creating a document

`createDocument(ref, data)` ignores the key field of `data`, checks the values (CONTRACT.DATABASE-2), and sends `PutItem` of `data` with the key attribute set to a new `crypto.randomUUID()` and `ConditionExpression: 'attribute_not_exists(#key)'`. It returns `{ reference: { collection: ref, id }, data }`, where `data` is the input with the key field, not re-read.


- Test: `packages/adapter-aws/src/database/runtime.test.ts`, `packages/adapter-aws/test/conformance.test.ts`, `packages/adapter-aws/test/contract/database.test.ts` (unverified: the contract level, against the real store, has not run)
- Level: unit, contract

#### AWS.DATABASE-5 · Reading a collection

`getCollection(ref, params)` sends `Scan` with `ConsistentRead: true` and a `FilterExpression` of the conditions (CONTRACT.DATABASE-8, CONTRACT.DATABASE-9): each is `attribute_type` of the value's DynamoDB type and the comparison, `<>` for `!=`; a boolean order condition is written as the equalities it means; a condition that can never match sends no `ExpressionAttributeValues` and answers an empty page. It follows `LastEvaluatedKey` until it has `limit` matches or the scan ends, and returns the items as `{ reference: { collection: ref, id }, data }` with `data` keeping the key attribute (CONTRACT.DATABASE-3). The page token holds the key of the last item returned, or `LastEvaluatedKey`; one that is not an object holding the key attribute alone, of type `S`, is refused with `database/invalid-query:`. The order is DynamoDB's scan order.

`textSearch` answers `{ match: 'contains', ignoresCase: false }` for every field (CONTRACT.DATABASE-13). A search term adds `attribute_type` of `S` and `contains(<field>, <text>)` to the `FilterExpression`, joined by `AND` as the conditions are.


- Test: `packages/adapter-aws/src/database/runtime.test.ts`, `packages/adapter-aws/test/conformance.test.ts`, `packages/adapter-aws/test/contract/database.test.ts` (unverified: the contract level, against the real store, has not run)
- Level: unit, contract

#### AWS.DATABASE-6 · Reading a document

`getDocument({ collection, id })` sends `GetItem` of the key with `ConsistentRead: true` and returns `{ reference, data }`, with `data` keeping the key attribute (CONTRACT.DATABASE-3), or `undefined` when there is no item or the ID is `''`, which DynamoDB refuses as a key, without a request.


- Test: `packages/adapter-aws/src/database/runtime.test.ts`, `packages/adapter-aws/test/conformance.test.ts`, `packages/adapter-aws/test/contract/database.test.ts` (unverified: the contract level, against the real store, has not run)
- Level: unit, contract

#### AWS.DATABASE-7 · Updating and deleting

`updateDocument(ref, data)` sends `UpdateItem` that sets each field of `data` (DATABASE-3; an `undefined` field is left unchanged), with `ConditionExpression: 'attribute_exists(#key)'`, so it merges and fails with `DocumentNotFoundError` when DynamoDB answers `ConditionalCheckFailedException` (CONTRACT.DATABASE-6). A key field equal to the ID, or `undefined`, is ignored; a different one throws `database/key-immutable: <key>` before any request (CONTRACT.DATABASE-3). It returns `{ reference: ref, data }` with the input `data`. `deleteDocument(ref)` sends `DeleteItem`; deleting a missing document is not an error.


- Test: `packages/adapter-aws/src/database/runtime.test.ts`, `packages/adapter-aws/test/conformance.test.ts`, `packages/adapter-aws/test/contract/database.test.ts` (unverified: the contract level, against the real store, has not run)
- Level: unit, contract

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-13 | A table per collection, prepared by the operator | DATABASE-2 | [why](database.background.md#d-13) |
| D-3 | Only string keys | DATABASE-2, DATABASE-4 | [why](database.background.md#d-3) |
| D-14 | Reads are strongly consistent | DATABASE-5, DATABASE-6 | [why](database.background.md#d-14) |
| D-15 | Documents are plain JSON | DATABASE-3 | [why](database.background.md#d-15) |
