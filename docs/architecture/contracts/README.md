---
type: architecture-index
title: Service contracts
namespace: CONTRACT
codes: []
verified: 7174f7f
---

# Service contracts

## Overview

`@genoacms/contracts` holds what every adapter implements and core consumes: the adapter model
(descriptors, runtimes, the references that fill credential options, the registries that type each
provider entry) and one contract per service. An adapter depends on this package alone, so a
third-party adapter needs nothing else to be written (U-18).

These documents follow the Spec Workflow ([`docs/WORKFLOW.md`](../../WORKFLOW.md)). The ID prefix is
`C`.

```mermaid
flowchart LR
  core[GenoaCMS core] -->|consumes| authentication & storage & database & logging & language
  adapters[Adapters] -->|implement| authentication & storage & database & logging & language
  adapters -->|follow| model
  subgraph contracts ["@genoacms/contracts"]
    model[Adapter model]
    authentication[Authentication]
    storage[Storage]
    database[Database]
    logging[Logging]
    language[Language]
  end
  conformance["@genoacms/conformance"] -->|runs against| adapters
  conformance -.->|checks| storage & database & authentication & logging
  click model "adapter-model.md"
  click authentication "authentication.md"
  click storage "storage.md"
  click database "database.md"
  click logging "logging.md"
  click language "language.md"
  click conformance "conformance.md"
```

### Documents

| Document | Codes | Covers | State |
| :-- | :-- | :-- | :-- |
| [`adapter-model.md`](adapter-model.md) | ADAPTER | descriptors and runtimes, references, registries, packages and their dependency direction | conforming since 2026-11-26; current (RFC-0062) |
| [`authentication.md`](authentication.md) | SIGNIN | signing in step by step, `getIdentity`, and what core does with them: the login page, sign-in and its limits, session revalidation | conforming |
| [`storage.md`](storage.md) | STORAGE | the ten storage methods, names and directories, conditional writes and versions, failures | conforming; every statement `unverified` |
| [`conformance.md`](conformance.md) | CONFORMANCE | `@genoacms/conformance`: the suites every adapter of a service runs | conforming |
| [`database.md`](database.md) | DATABASE | the five database methods, values and the key, queries and pages, failures | conforming; current (RFC-0042), contract level not run |
| [`logging.md`](logging.md) | LOGGING | writing durable structured log records, retention | current, RFC-0051 |
| [`language.md`](language.md) | LANGUAGE | what a language adapter answers for a platform, and whether a build is bound to it | current (RFC-0096); no build for `wasm` yet |
| secrets, deployment | — | not specified yet: `packages/contracts/src/<service>/` is the only description | none |

## Specification

None.

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-1 | What only some adapters can do is an optional capability, offered whole or not at all |  | [why](README.background.md#d-1) |
