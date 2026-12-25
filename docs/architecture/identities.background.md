---
type: background
---

# Self-owned identities: stores and password hashing: background

Why [`identities.md`](identities.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-1

**The hash is scrypt in a PHC string, its parameters inside it.** PASSWORD-1 to PASSWORD-4, PASSWORD-6.
*Why:* scrypt is in Node's `node:crypto` and in OpenSSL, Go's `x/crypto`, Rust, Java's Bouncy Castle
and .NET libraries, so a store on any stack implements it without a native dependency. GenoaCMS
itself runs the same code on Cloud Run, Lambda and Node. The PHC string format
([P-H-C/phc-string-format](https://github.com/P-H-C/phc-string-format)) is a published encoding, and
carrying the parameters in each string lets the defaults rise later while old hashes still verify.
Fixed test vectors (PASSWORD-6) let an implementer in another language check their output byte for byte.
*Cost:* OWASP's first choice is Argon2id; scrypt is its second. Libraries that print scrypt PHC strings
differ in their base64 alphabet (passlib uses `.` instead of `+`), so a tool's output is not
necessarily accepted as is: PASSWORD-2 is exact. Identity Platform's "modified scrypt" is a different
function, so users moved from Identity Platform into a self-owned store cannot keep their passwords.

### D-2

**New hashes use `ln=15, r=8, p=3`: 32 MiB of memory per hash.** PASSWORD-3.
*Why:* OWASP lists it as equivalent to `ln=17, r=8, p=1` (128 MiB) for scrypt. A Cloud Run function
serves one request at a time with 256 MiB by default (`adapter-gcp/deployment.md` GCP.D-3), and a Lambda
function may have 128 MiB; 32 MiB leaves the rest to the application. It took 173 ms on the author's
development machine (Node 24, x86-64, measured 2026-10-02).
*Cost:* the parameters protect a stolen hash less than the 128 MiB set does. A raised default reaches
each user only at that user's next sign-in (PASSWORD-5); an identity that never signs in again keeps its
old parameters. A function with less than 32 MiB to spare fails sign-ins with an out-of-memory crash,
not a clean error.

### D-3

**Passwords are normalized to NFC only; emails are trimmed, NFC and lowercased.** PASSWORD-1, STORE-1.
*Why:* the same password typed on systems that compose characters differently (macOS input yields
decomposed forms) must produce the same bytes, which is what RFC 8265's OpaqueString profile
prescribes. Emails are a lookup key, and users type them in any case.
*Cost:* lowercasing the whole address merges addresses that differ only in the case of the local
part, which RFC 5321 allows to be different mailboxes. No common mail provider distinguishes them.
Lowercasing is Unicode's default, locale-independent mapping; a store that uses a locale's mapping
(Turkish `I`) finds no user.

### D-4

**A new identity's subject is a random UUID; a moved identity keeps its subject.** STORE-2, STORE-3.
*Why:* the subject is the only value authorization binds to (`Identity`). It must survive a change of
email, and it must survive a move between stores, or every role assignment is lost in a migration.
The subject's characters are limited so every store can use it as a key, a Firestore document ID
included.
*Cost:* subjects are unique within a store, not across providers. Two providers of one instance that
receive copies of the same identities hold the same subjects, and authorization cannot tell their
users apart. Subjects
from a source that uses other characters (an array adapter entry with `/`) must be renamed, and their
role assignments with them.

### D-5

**Every rejected sign-in costs one hash.** STORE-4.
*Why:* a store that answered an unknown email faster than a wrong password would tell an attacker
which emails exist. It hashes against a fixed dummy hash instead.
*Cost:* anyone can make the function compute a 32 MiB hash per request, with any email. Until core
limits failed sign-ins, nothing bounds that, which is one reason for U-5.

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-1 | 2026-10-02: GenoaCMS owns identity stores, beside managed providers. Firestore is the first, as `@genoacms/adapter-gcp/authentication/firestore`. This reverses the deferral in the 2026-09 redesign's U13 (`configuration.md` History), whose content now lives in GCP.U-1 and here. | this document; [`adapter-gcp/authentication-firestore.md`](adapter-gcp/authentication-firestore.md) |
| U-2 | 2026-10-02: passwords are hashed with **scrypt**, in an encoding this document fixes, so users move between stores, third-party ones included, with their passwords. | PASSWORD-1 to PASSWORD-6 |
| U-3 | 2026-10-02: the shared specification covers the identity record, not only the hash. | STORE-2 |
| U-4 | 2026-10-02: managing users is not part of this change. The authentication contract gains no management methods until core can use them, and then only as CONTRACT.U-1 allows. | CONTRACT.Q-2 |
| U-5 | 2026-10-02: a self-owned store is not used in production before core limits failed sign-ins (CONTRACT.F-1, CONTRACT.Q-1). The RFC of every first-party self-owned store depends on the RFC that implements that limit. | D-5 |
| U-6 | 2026-10-02: no self-owned store is implemented before the authentication contract can create and change its users (CONTRACT.Q-2): without that, nothing creates a store's first user. | CONTRACT.Q-2 |

## Verification

**Test vectors (PASSWORD-6), computed 2026-10-02** with Node 24.21 `crypto.scryptSync` and cross-checked
with `openssl kdf … SCRYPT` (OpenSSL 3) for vector A.

**Testing every store with one suite.** `@genoacms/conformance` gains an identity-store suite
([`contracts/conformance.md`](contracts/conformance.md) CONTRACT.CONFORMANCE-5) that checks PASSWORD-1 to PASSWORD-6 and STORE-1 to STORE-6 against any store, given a function that writes identity
records into it through the store's own layout. Each first-party store runs it at `conformance` against a local instance, or at `contract`
against the real service; a third-party store runs the same suite. The parser of PASSWORD-4 and the
normalizations of STORE-1 are tested with property-based tests and fuzzing (`WORKFLOW.md` §6.5).

## History

None: nothing is implemented yet.
