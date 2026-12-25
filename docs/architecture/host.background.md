---
type: background
---

# The host: background

Why [`host.md`](host.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-3

**The host constructs providers; adapters never see the config.** For each provider entry the
host resolves the secret references, loads the runtime by specifier and calls `create`. It caches
the **promise** of each construction per provider, and drops a promise that rejects.
*Why:* two entries naming one adapter become two `create` calls (CONFIG.F-5). No adapter identifies itself
by a string (CONFIG.F-3), and no state is shared and mutated (CONFIG.F-4).
*Cost:* the first use of a provider is asynchronous and can fail. The host is one more object to
hand to tests.

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-1 | **No test would notice `host.logging()` keeping a failed construction for good, surviving `close()`, or reporting a logging provider's errors at another path.** Breaks nothing today, and leaves SERVICE-9 unchecked where it relies on SERVICE-2, SERVICE-3 and SERVICE-7. Cause: `packages/config/src/host/host.test.ts` covers a logging provider that constructs, two providers and a missing stanza, but no construction that rejects and is retried, no `close()` followed by `logging()`, and no failing `logging.providers.<name>` option. `loggingProvider` is never compiled against a registered `LoggingAdapters` entry. Found 2026-11-29 by the falsification audit of RFC-0051 (`contracts/logging.md` CONTRACT.S-10). SERVICE-9, `configuration.md` CONFIG.FILE-4. | fixed, RFC-0051 (`065208d0`) |

## Verification

- **S-1, drift audit and Specification from the code, at `f18f6205`, 2026-11-26.** The Specification was written from `packages/config/src/host/` and core's `host.server.ts`. CLI.S-3 (`cli.md`) had found the earlier text missing members, errors and loaders (D22); they are stated here. No falsification audit of these statements has run.

## History

*History.* Designed in the 2026-09 redesign and implemented by RFC-0004. Split out of
`configuration.md` on 2026-10-02, and restructured under the Spec Workflow on 2026-11-26 from the
code (S-1). D3 became D-3.
