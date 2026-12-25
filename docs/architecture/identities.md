---
type: architecture
title: Self-owned identities: stores and password hashing
namespace: IDENTITY
codes: [PASSWORD, STORE]
verified: 7174f7f
---

# Self-owned identities: stores and password hashing

**Everything in this document is New.** No self-owned identity store exists. No RFC yet.

## Overview

A **self-owned identity store** is an authentication provider that keeps its users itself, instead of
asking a managed service such as Identity Platform. Firestore is the first
([`adapter-gcp/authentication-firestore.md`](adapter-gcp/authentication-firestore.md)). Postgres,
DynamoDB and stores written by third parties follow the same rules.

This document specifies what every such store shares, so that an operator can move users from one
store to another, including one written by someone else, and the users keep their passwords:

- the password hash and its encoding (PASSWORD);
- the identity record every store holds, and sign-in (STORE).

A concrete store specifies its persisted layout, how it keeps emails unique, and its platform's
failures. That layout and this document are what a migration tool reads and writes.

**Relation to [`contracts/authentication.md`](contracts/authentication.md).** That document defines
the authentication contract (CONTRACT.SIGNIN-2 to CONTRACT.SIGNIN-4) and how core signs users in. This document does not
change the contract: a self-owned store takes its first screen and `respond` from `passwordSignIn`
(CONTRACT.SIGNIN-14), given the `authenticate` of STORE-4, and implements `getIdentity` as STORE-6 says.
Limiting failed sign-ins is core's, before any provider is called (CONTRACT.F-1, CONTRACT.Q-1).
Authorization stays core's: a subject that signs in is admitted only if the authorization data knows
it.

### Open findings

None.

## Specification

**New**, all of it: no RFC yet.

### Password hashing

#### IDENTITY.PASSWORD-1 · Password bytes

The bytes hashed are the password converted to Unicode Normalization Form C, encoded as UTF-8. Nothing else changes: no trimming, no case change. A password whose bytes exceed 1024 is never hashed: sign-in rejects it (STORE-4).

- Test: none yet
- Level: unit, conformance
- State: new (no RFC yet)

#### IDENTITY.PASSWORD-2 · Hash string

A password hash is the string

```
$scrypt$ln=<ln>,r=<r>,p=<p>$<salt>$<hash>
```

where `ln`, `r` and `p` are decimal integers without leading zeros, `N = 2^ln`, `salt` and `hash` are
base64 in the standard alphabet of RFC 4648 §4 without `=` padding, and `hash` is
`scrypt(password bytes (PASSWORD-1), salt, N, r, p, dkLen)` as defined by RFC 7914, with `dkLen` the decoded
length of `hash`. The parameters appear in this order, and no other field or parameter is present.

- Test: none yet
- Level: unit, conformance
- State: new (no RFC yet)

#### IDENTITY.PASSWORD-3 · New hashes

Every password hash a store writes uses `ln=15`, `r=8`, `p=3`, a salt of 16 bytes from a
cryptographically secure random generator, and a hash of 32 bytes.

- Test: none yet
- Level: unit, conformance
- State: new (no RFC yet)

#### IDENTITY.PASSWORD-4 · Verification

A hash string is **valid** when it matches PASSWORD-2 and `10 ≤ ln ≤ 20`, `1 ≤ r ≤ 32`, `1 ≤ p ≤ 16`,
`128 · 2^ln · r ≤ 268435456` (256 MiB), its salt decodes to 8 to 64 bytes and its hash to 16 to 64
bytes. Verifying a password against a valid string computes the hash with the string's own
parameters and compares it with the stored hash in time that does not depend on where they differ.
Verifying against an invalid string throws `identity/invalid-password-hash` and never reports a
match.

- Test: none yet
- Level: unit, conformance
- State: new (no RFC yet)

#### IDENTITY.PASSWORD-5 · Rehash on sign-in

After a successful sign-in whose stored hash has parameters, salt length or hash length other than
PASSWORD-3's, the store replaces it with a new hash of the same password (PASSWORD-3), only if the identity has
not changed since it was read. A replacement that fails or is skipped does not change the outcome of
the sign-in.

- Test: none yet
- Level: unit, conformance
- State: new (no RFC yet)

#### IDENTITY.PASSWORD-6 · Test vectors

Every implementation reproduces these strings exactly. The salt of each is the 16 bytes `00 01 02 …
0f`.

| # | Password | Hash string |
| :-- | :-- | :-- |
| A | `correct horse battery staple` | `$scrypt$ln=10,r=8,p=1$AAECAwQFBgcICQoLDA0ODw$mp90zEQd5XGhjEv4WArVH4Z0XRSzkGWtJK2S/AXJlRU` |
| B | `pässwörd`, precomposed (`U+00E4`, `U+00F6`) or decomposed (`a U+0308`, `o U+0308`) | `$scrypt$ln=10,r=8,p=1$AAECAwQFBgcICQoLDA0ODw$+klCkubs0ckYiTbZO4MWS3k2LxOt6MCvuou+ZUKyyp4` |
| C | `correct horse battery staple`, at PASSWORD-3's parameters | `$scrypt$ln=15,r=8,p=3$AAECAwQFBgcICQoLDA0ODw$ZwXboEbK+6uo3pibyojgA4zgNULQwM2WqPlWpy+G7mc` |
| D | the empty password | `$scrypt$ln=10,r=8,p=1$AAECAwQFBgcICQoLDA0ODw$aXxV+SdCr+1ofX/yO9ssZIXk0slZ7Pwg0vrrut6MuZw` |

- Test: none yet
- Level: unit, conformance
- State: new (no RFC yet)

### Identities and sign-in

#### IDENTITY.STORE-1 · Email normalization

An email is normalized by removing leading and trailing characters with the Unicode `White_Space`
property, converting to Normalization Form C, and applying Unicode's default, locale-independent
lowercase mapping. A store looks emails up, and keeps them unique, only in normalized form.

- Test: none yet
- Level: unit, conformance
- State: new (no RFC yet)

#### IDENTITY.STORE-2 · The identity record

```ts
interface IdentityRecord {
  subject: string             // unique in the store; see below
  email: string               // normalized (STORE-1); unique in the store
  passwordHash: string | null // valid (PASSWORD-4); null: the identity cannot sign in
  disabled: boolean           // true: the identity cannot sign in
  createdAt: string           // RFC 3339, UTC, milliseconds: 2026-10-02T09:30:00.000Z
  updatedAt: string           // same format
}
```

A subject is 1 to 128 characters from `A–Z`, `a–z`, `0–9`, `.`, `_`, `:`, `@`, `+` and `-`. It is
not `.` or `..`, and does not both start and end with `__`. A valid email, after normalization, has 3
to 254 characters, exactly one `@` that is neither first nor last, and no whitespace or control
character.

- Test: none yet
- Level: unit, conformance
- State: new (no RFC yet)

#### IDENTITY.STORE-3 · New subjects

An identity created in a store gets a random UUID version 4 (RFC 9562) as its subject, in lowercase
hexadecimal with hyphens.

- Test: none yet
- Level: unit, conformance
- State: new (no RFC yet)

#### IDENTITY.STORE-4 · Sign-in

```pseudo
authenticate(email, password):
  if bytes(password) > 1024: return { rejected: 'credentials' }    // PASSWORD-1
  record = the identity whose email is normalize(email)            // STORE-1
  if record is absent, or has no passwordHash:
    verify(password, DUMMY)                     // a valid hash at PASSWORD-3's parameters
    return { rejected: 'credentials' }
  if not verify(password, record.passwordHash):                    // PASSWORD-4
    return { rejected: 'credentials' }
  if record.disabled: return { rejected: 'disabled' }              // only after a correct password
  rehash if needed                                                 // PASSWORD-5
  return { subject: record.subject, email: record.email }
```

The returned email is the normalized one. A disabled identity costs one hash like any other, and is
reported as `disabled` only to the holder of its password (CONTRACT.SIGNIN-2).

- Test: none yet
- Level: unit, conformance
- State: new (no RFC yet)

#### IDENTITY.STORE-5 · Store failures

A failure of the underlying store during `authenticate` or `getIdentity` throws `authentication/provider-failed:
<message>`, so an outage is not reported as a rejected credential. `identity/invalid-password-hash`
(PASSWORD-4) propagates unchanged.

- Test: none yet
- Level: unit, conformance
- State: new (no RFC yet)

#### IDENTITY.STORE-6 · getIdentity

`getIdentity(subject)` returns `{ subject, email }` of the identity with that subject when it is not
disabled and has a `passwordHash`, and `null` otherwise (CONTRACT.SIGNIN-4).

- Test: none yet
- Level: unit, conformance
- State: new (no RFC yet)

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-1 | The hash is scrypt in a PHC string, its parameters inside it | PASSWORD-1, PASSWORD-2, PASSWORD-3, PASSWORD-4, PASSWORD-6 | [why](identities.background.md#d-1) |
| D-2 | New hashes use `ln=15, r=8, p=3`: 32 MiB of memory per hash | PASSWORD-3 | [why](identities.background.md#d-2) |
| D-3 | Passwords are normalized to NFC only; emails are trimmed, NFC and lowercased | PASSWORD-1, STORE-1 | [why](identities.background.md#d-3) |
| D-4 | A new identity's subject is a random UUID; a moved identity keeps its subject | STORE-2, STORE-3 | [why](identities.background.md#d-4) |
| D-5 | Every rejected sign-in costs one hash | STORE-4 | [why](identities.background.md#d-5) |
