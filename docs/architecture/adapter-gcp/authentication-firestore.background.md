---
type: background
---

# GCP authentication: Firestore identity store: background

Why [`authentication-firestore.md`](authentication-firestore.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-9

**Firestore holds a self-owned identity store (U-9, `identities.md` IDENTITY.U-1).** FIRESTORE-1 to FIRESTORE-4.
*Why:* no further GCP service to enable, and the password hashes move to any other store that follows
`identities.md` (IDENTITY.U-2).
*Cost:* GenoaCMS holds password hashes on GCP. Whoever reads the identity database, or an export of
it, can guess passwords offline at 32 MiB per guess (`identities.md` IDENTITY.D-2). There is no second factor
and no password reset by email, because GenoaCMS sends no email. A user disabled or
deleted here is signed out at the next refresh of their session (`contracts/authentication.md` CONTRACT.D-2);
the immediate revocation is removing the user's role assignments.

### D-10

**Identities live in their own Firestore database.** FIRESTORE-1.
*Why:* a GenoaCMS collection is the Firestore collection of the same name (DATABASE-3), so an operator who
defined a collection named after the identities collection would expose it through the CMS. A
database that no `databases` entry names cannot be reached that way. Its IAM can also be granted on
its own.
*Cost:* the adapter cannot check that no `databases` entry names the same database, because adapters
never see the config (`host.md` HOST.D-3). Firestore's free quota applies only to a project's
`(default)` database, so a second database is billed from its first read, at the same rates. The
operator creates the database once, by hand.

### D-11

**A second collection keyed by the email's hash keeps emails unique.** FIRESTORE-2.
*Why:* Firestore has no unique index, but a document ID is unique and `create` fails when the
document exists. The SHA-256 of the normalized email makes a key of fixed length that is a valid
document ID for any email, including one containing `/`.
*Cost:* every change of email writes three documents, which must be one transaction, and every
sign-in reads two. A write that breaks the pairing makes the identity unable to sign in; FIRESTORE-2
defines what sign-in then does.

## Verification

**Established from Google's reference documentation, not by experiment:**
- a document ID is at most 1500 bytes, contains no `/`, is not `.` or `..`, and does not match `__.*__`;
- Firestore's free quota applies to the `(default)` database only.

**S-10, for D-9 and `identities.md` IDENTITY.D-2: not run yet.** On a deployed function with the platform's
default memory (256 MiB) and core loaded, sign in 20 times in a row at IDENTITY.PASSWORD-3's parameters. Expected:
no out-of-memory restart, and the latency of a sign-in. It settles whether 32 MiB per hash fits beside
core on the default memory.

## History

None: nothing is implemented yet.
