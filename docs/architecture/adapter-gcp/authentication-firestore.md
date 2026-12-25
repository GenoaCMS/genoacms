---
type: architecture
title: GCP authentication: Firestore identity store
codes: [FIRESTORE]
verified: 7174f7f
---

# GCP authentication: Firestore identity store

Part of the [GCP adapter architecture](README.md). Markers, IDs and test references as defined there.

**Everything in this document is New.** No Firestore identity store exists. No RFC yet: its RFC
depends on the RFC that limits failed sign-ins in core (`identities.md` IDENTITY.U-5), and on the
management capability that creates its users (`identities.md` IDENTITY.U-6, CONTRACT.Q-2).

## Overview

`@genoacms/adapter-gcp/authentication/firestore` is a self-owned identity store
([`identities.md`](../identities.md)) on Firestore. It authenticates CMS users. It is the operator's alternative to Identity Platform
([`authentication-identity-platform.md`](authentication-identity-platform.md)) (U-9). Hashing,
records and sign-in behave as `identities.md` specifies; this document adds only the
Firestore layout, the options and the mapping of Firestore's failures.

### Open findings

None.

## Specification

**New**, all of it: no RFC yet.

### Descriptor

#### GCP.FIRESTORE-1 · Descriptor

Specifier `@genoacms/adapter-gcp/authentication/firestore`, kind `authentication`. Runtime specifier
`@genoacms/adapter-gcp/authentication/firestore/runtime`. Options: `projectId: string` (required,
SHARED-3); `databaseId: string` (required, SHARED-3), the Firestore database that holds the identities and
**SHOULD** be named by no `databases` entry (D-10); `credentials?: Secret<ServiceAccount>` (SHARED-4).
Other keys are refused (SHARED-2).

- Test: none yet
- Level: unit
- State: new (no RFC yet)

### Runtime

#### GCP.FIRESTORE-2 · Layout

The identity record (IDENTITY.STORE-2) is stored in two collections of the database `databaseId`:

| Collection | Document ID | Fields |
| :-- | :-- | :-- |
| `identities` | the subject | `email` (string, normalized), `passwordHash` (string or null), `disabled` (boolean), `createdAt` and `updatedAt` (timestamps, millisecond precision) |
| `identityEmails` | the lowercase hexadecimal SHA-256 of the normalized email's UTF-8 bytes | `subject` (string) |

Every identity has exactly one `identityEmails` document whose `subject` names it, and every
`identityEmails` document names an identity whose `email` hashes to its ID. An `identityEmails`
document that names no identity, or an identity with another email, is **stale**: sign-in treats the
email as unknown.

- Test: none yet
- Level: unit, contract
- State: new (no RFC yet)

#### GCP.FIRESTORE-3 · Sign-in and lookup

`authenticate` follows IDENTITY.STORE-4: it reads the `identityEmails` document of the normalized email, then the
`identities` document it names. `getIdentity` follows IDENTITY.STORE-6, reading the `identities` document whose
ID is the subject. The rehash (IDENTITY.PASSWORD-5) is a write of `passwordHash` and `updatedAt`
preconditioned on the identity document's update time as read.

- Test: none yet
- Level: unit, contract
- State: new (no RFC yet)

#### GCP.FIRESTORE-4 · Failures

Any Firestore failure throws
`authentication/provider-failed: <code> <message>`, with the gRPC status code and message (IDENTITY.STORE-5).

- Test: none yet
- Level: unit, contract
- State: new (no RFC yet)

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-9 | Firestore holds a self-owned identity store | FIRESTORE-1, FIRESTORE-2, FIRESTORE-3, FIRESTORE-4 | [why](authentication-firestore.background.md#d-9) |
| D-10 | Identities live in their own Firestore database | FIRESTORE-1 | [why](authentication-firestore.background.md#d-10) |
| D-11 | A second collection keyed by the email's hash keeps emails unique | FIRESTORE-2 | [why](authentication-firestore.background.md#d-11) |
