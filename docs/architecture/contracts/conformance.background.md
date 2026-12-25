---
type: background
---

# Conformance suites: background

Why [`conformance.md`](conformance.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-4

**A suite test checks only contract statements, and carries their IDs.** CONFORMANCE-2 to CONFORMANCE-6.
*Why:* a suite that asserts something no contract states makes adapters fail on behavior nobody
promised, and one whose tests carry no IDs cannot be traced to what it verifies. Today each adapter
wraps a whole suite in a `describe` carrying the adapter's own statement IDs (`GCP.STORAGE-4`, `GCP.DATABASE-3` to
`GCP.DATABASE-7`, `AWS.STORAGE-3`, `AWS.DATABASE-4` to `AWS.DATABASE-7`), so every suite test counts for every one of them, including
statements it does not check.
*Cost:* the storage and database suites carry IDs now that their contracts are specified; an adapter's
wrapping `describe` still names its own statements, which every suite test counts for.

### D-5

**Each assertion of a suite is shown to fail against an adapter that violates it.** F-8.
*Why:* a suite runs inside other packages' test runs, so a check that cannot fail goes unnoticed
everywhere at once. The package's own tests therefore run each suite against the in-memory adapter
and against one mutant per assertion (a wrong body, an update that does nothing, an empty listing),
and expect the mutant to fail exactly that test. This is the falsification audit (`WORKFLOW.md`
§6.3) made permanent for the one package whose tests are other packages' evidence.
*Cost:* every new assertion needs its mutant, and the mutants encode the in-memory adapter's shape.

### D-6

**A suite works on names unique to its run, and removes what it wrote.** CONFORMANCE-2, CONFORMANCE-3.
*Why:* the suites run against real buckets and databases, the production project's on GCP
(`adapter-gcp/README.md` GCP.U-6). A fixed name collides between concurrent runs, and a run that fails
midway leaves its object or document behind.
*Cost:* the cleanup runs even after a failed step, so it can mask the original failure in the log if
it fails too; the suite reports the first failure.

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-6 | *History.* **The storage suite's read check could not fail its test.** `is getting uploaded object` asserts inside the stream's `end` handler and does not wait for it. Against an adapter that returns the wrong body, the test passes and the assertion surfaces as an unattributed unhandled error of the run. Shown 2026-10-02 with a mutant adapter. The read is now awaited; no test yet shows that the check fails a wrong body (F-8). | fixed, `f22136c` |
| F-7 | **The database suite uses the second document for every step, and checks neither the update nor the listing.** `documentData = testDocuments[1]` runs while vitest collects the tests, before any of them, so `createDocument` receives `testDocuments[1]` and the update writes what is already there. An update that does nothing passes, and so does a listing that returns no document: `lists collection` checks only that the result is an array. Shown 2026-10-02 with a mutant adapter. The contract-level verification of GCP GCP.DATABASE-5 and GCP.DATABASE-7 rests on this suite alone (GCP.F-31); AWS AWS.DATABASE-5 and AWS.DATABASE-7 also have their own contract tests. | fixed, RFC-0042 (`c648abcb`) |
| F-8 | *History.* **Nothing checks that a suite fails a non-conforming adapter.** The package's tests run each suite only against in-memory adapters that conform, which is how F-6 and F-7 went unnoticed, and why F-6's fix has no regression test. Every suite now has its mutant test (`packages/conformance/test/mutants/`); F-39 (the auth mutant test titled CONFORMANCE-4) was fixed by RFC-0062. | fixed, RFC-0030, RFC-0037, RFC-0042, RFC-0051 (see F-39) |
| F-9 | *History.* **The storage suite writes a fixed name, `GenoaCMS/test.txt`, and cleans up only by its own delete step.** On GCP it runs in the production project's bucket (GCP.U-6). Two concurrent runs collide, and a run that fails before the delete leaves the object behind. `adapter-aws` avoids this by wrapping the adapter under a per-run prefix; `adapter-gcp` does not. | fixed, RFC-0037 |
| F-15 | *History.* **The authentication suite does not check the identity's email, nor when `disabled` may be reported.** Its identity checks accept any string as the email (`expect.any(String)`), so an adapter whose `authenticate` or `getIdentity` returns an empty or stale email passes; SIGNIN-2 requires the identity the credentials belong to, and SIGNIN-4 the current email. No test sends the disabled identity a wrong password, so an adapter that answers `disabled` before checking the password passes. That adapter tells an existing account from a missing one, which SIGNIN-2 and D-3 forbid. The suite tries one wrong password, the right one with `-wrong` appended, so an adapter that accepts the empty password, or any prefix of the right one, passes too. Shown 2026-10-02 by S-1 (`authentication.md`). CONFORMANCE-4, SIGNIN-2, SIGNIN-4. | fixed, RFC-0030 |
| F-20 | *History.* **The authentication suite tries few inputs, once each.** Each of these adapters passes. (1) A wrong password accepted when it differs from the right one only in case, in its first character, or in surrounding whitespace: the suite's three wrong passwords are fixed. (2) The disabled identity answering `disabled` to an empty or truncated password, which tells an existing account from a missing one: only `-wrong` appended is tried for it. (3) `getIdentity` returning an identity for the fixture's email, a case variant or a prefix of its subject, or `''`: the unknown subject is a random string. (4) An adapter that answers correctly only on the first call, or locks the account after a few wrong passwords: the suite calls each method once per input, in a fixed order. Shown 2026-10-02 by S-2 (`authentication.md`). CONFORMANCE-4, SIGNIN-2, SIGNIN-4. | fixed, RFC-0030 |
| F-28 | *History.* **The authentication suite catches some faults only by chance, and others not at all.** Its enumerated near misses cover a few kinds of edit at three positions, so a fault in another place, or with another character such as `\n`, is caught only when the random property happens to generate it: in S-4's runs, between 1 and 7 of 8 times. Never caught: a `+tag` or a suffix after `#` ignored, dots ignored in an email's local part without dots, Unicode equivalence (the fixtures are ASCII). Shown 2026-10-02 by S-4 (`authentication.md`). CONFORMANCE-4. | fixed, RFC-0062 (`4dcc3bbc`) |
| F-29 | *History.* **The authentication suite's tests outlast vitest's default timeout against a real provider.** A test sends about 80 calls one after another; at 100 ms each it exceeds 5 s, and `adapter-gcp`'s contract run sets no longer timeout. Found 2026-10-02 by S-4. | fixed, RFC-0030 |
| F-37 | *History.* **The authentication suite refuses a throttled `getIdentity`.** The test `getIdentity returns null for an unknown subject` runs a property that expects `null`, and does not accept an error whose message starts with `authentication/throttled`; CONFORMANCE-4 accepts one anywhere in a property. A rate-limited lookup fails the suite. The properties over `authenticate`, and the sequence, accept it. Found 2026-10-08 by S-5 (`authentication.md`). CONFORMANCE-4. || fixed, RFC-0033 |
| F-38 | *History.* **The authentication suite requires the same answer on every call.** The sequence property also compares each answer with the first answer to the same call, so a disabled identity answered `disabled` once and `credentials` later fails; CONFORMANCE-4 allows either, "every time". Found 2026-10-08 by S-5 (`authentication.md`). CONFORMANCE-4. | fixed, RFC-0062 (`4dcc3bbc`) |
| F-39 | *History.* **The mutant test is titled CONFORMANCE-4, whose text does not state it.** `CONFORMANCE-4: each assertion fails against its mutant` runs the suite against 20 mutants of the in-memory adapter and expects exactly their tests to fail, which is D-5 and CONFORMANCE-6 (new) for the authentication suite; RFC-0030 planned it under CONFORMANCE-4. Found 2026-10-08 by S-5 (`authentication.md`). CONFORMANCE-4. | fixed, RFC-0062 (`4dcc3bbc`) |
| F-69 | **A logging adapter that stores a different `at` or `severity`, or rewrites escapes in text, has no mutant, and the mutant that cuts records does not pin the 64 KiB bound.** Breaks CONFORMANCE-6: each assertion fails against a mutant. Cause: `packages/conformance/test/mutants/logging.js` has no mutant that alters `at`, `severity` or the escaping of text, and its record-cutting mutant cuts at 32 KiB, so a suite whose 64 KiB check stored 40 KiB would still kill it; cutting at 65,535 bytes pins the bound. `src/index.d.ts` is never type-checked, so CONFORMANCE-1's signature of `runLoggingConformance` is checked by nothing. Found 2026-11-29 by the falsification audit of RFC-0051 (`contracts/logging.md` S-10). CONFORMANCE-1, CONFORMANCE-6, `logging.md` LOGGING-2. | fixed, RFC-0051 (`065208d0`) |
| F-70 | **CONFORMANCE-6 promises that exactly the test holding an assertion fails against its mutant, but the logging and database mutants each name the tests they fail, often several.** Breaks CONFORMANCE-6 as written; the tests check something weaker and true. Cause: `logging.test.js` and `database.test.js` compare each mutant's failed tests with the list the mutant declares, and a mutant that breaks a shared step, such as reading back, fails every test that reads back. No test fails only `write resolves only once the record is stored`. Found 2026-11-29 implementing RFC-0051, and again by its audit (`logging.md` S-10). CONFORMANCE-6. | fixed, RFC-0051 (CONFORMANCE-6 amended) |
| F-71 | **The database suite's paging test misses the mutant that loses an inequality after the first page in about 1 run in 21, so the mutant test fails at random.** Breaks CONFORMANCE-3: the suite has a test for DATABASE-10's paging with an inequality, and CONFORMANCE-6: each assertion fails against its mutant. Cause: `DATABASE-10, F-66: paging holds with an inequality, a limit of 1 and a limit above the matches` in `packages/conformance/src/database.js` creates 7 documents with store-assigned IDs and gives the two that do not match `count` 0 and 1; when both sort before every matching one in the adapter's order, no page after the first reaches them, and the mutant `an inequality is lost from the second page on` passes. Found 2026-12-04 in CI run 47405412177 at `058dd6fd`; it passed in three local runs. CONFORMANCE-3, CONFORMANCE-6, DATABASE-10. | fixed, RFC-0042 (`6759026a`, `e29ff213`) |
| F-40 | *History.* **The mutant test can fail its run with an unhandled vitest timeout.** It runs 20 child Vitest runs with `spawnSync`, which blocks the worker for 30 s to 150 s. In 1 of 4 local runs, all 21 tests passed and the run exited 1 on an unhandled error from a vitest timer, after 147 s; CI fails the job on such an error. The full message was not captured. Found 2026-10-08 by S-5 (`authentication.md`). CONFORMANCE-4. | fixed: each child run is asynchronous, so the worker no longer blocks, and runs only `authentication.mutant.js` |
| F-41 | *History.* **The package's behavior that no statement covers, and a stale README.** The authentication suite requires an exact `Identity`, so an adapter returning other fields fails (a reading S-4 left open); `fast-check` is a runtime dependency of the published package; the package's README describes only the storage and database suites. Found 2026-10-08 by S-5 (`authentication.md`). CONFORMANCE-1, CONFORMANCE-4. | fixed, RFC-0062 (`4dcc3bbc`) |
| F-43 | *History.* **The authentication suite ignores the answers to wrong passwords in its sequence, and tries no transforms** (S-6). An adapter that answers `disabled` to a wrong password after any `getIdentity`, one that accepts the reversed or doubled password, and one whose `getIdentity` matches an NFKC-equivalent or zero-width-prefixed subject all pass it. So does an adapter that throws `authentication/throttled` for every wrong input, a reading S-4 left open. Shown 2026-10-08 by S-6. CONFORMANCE-4, SIGNIN-2, SIGNIN-4. | fixed, RFC-0062 (`4dcc3bbc`) |
| F-23 | *History.* **The authentication suite still samples few inputs.** Each of these adapters passes. (1) A password compared ignoring only leading or only trailing whitespace, the case of its first character, its last or a middle character, or everything but its length and ends. (2) An unknown email that signs in, answers `disabled`, or throws, for a password other than the fixture's: the unknown email is tried once. (3) The disabled identity's password signing the active identity in, and the disabled identity answering `disabled` to its password with a trailing space. (4) Answers that change from the third call on: each input is presented twice. (5) `getIdentity` accepting the subject with a suffix or surrounding whitespace, or answering the disabled identity's email. Shown 2026-10-02 by S-3 (`authentication.md`). CONFORMANCE-4, SIGNIN-2, SIGNIN-4. | fixed, RFC-0030 |

## Verification

The suites' own tests are `packages/conformance/test/storage.test.js` and
`packages/conformance/test/database.test.js`, run at `conformance` against
`packages/conformance/test/memory.js`. The storage suite's tests carry the `STORAGE` IDs they check, and
`storage.test.js` runs the suite against one mutant of the in-memory adapter per test (CONFORMANCE-2, D-5,
RFC-0037); the database suite's titles carry the `DATABASE` IDs they check, and `database.test.js` runs it against one mutant of the in-memory adapter per test (CONFORMANCE-3, D-5, RFC-0042). The authentication suite's
own test, `packages/conformance/test/authentication.test.js`, runs it against the in-memory adapter
and against its mutants (F-39).

On 2026-10-02, F-6 and F-7 were shown by running both suites against mutants of the in-memory
adapters, in a test file removed afterwards: one whose `getObject` returns `WRONG CONTENT!!`, one whose
`updateDocument` does nothing and whose `getCollection` returns `[]`. All 12 tests passed; the run
reported one unhandled error, from F-6's assertion.

## History

*History.* The suites came from `@genoacms/cloudabstraction`'s test helpers, which read a config file
and `testDocuments` from its root. The 2026-09 redesign moved them into their own package, taking a
constructed instance and the fixture as arguments (RFC-0002, `configuration.md` History). On
2026-10-02 the package got this document; until then no document specified it.
