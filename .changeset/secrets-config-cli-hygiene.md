---
'@genoacms/config': minor
'@genoacms/adapter-secrets-env': minor
'@genoacms/cli': minor
---

Secrets, configuration and CLI hygiene (RFC-0061). A missing secret is no longer cached, and creating the secrets store and reading a secret each have their own timeout (`provider/secrets-unavailable`, `provider/secret-unavailable`). `.genoacms/secrets.env` gets mode `0600` before anything is written to it, a stale lock is recovered only by the claim that moved it, and a repeated key is written once. `genoa build` prints each inline-configuration warning once and passes `--no-inline` through to the build. `genoa database` closes its host and handles cancel.

Breaking: the configuration refuses an empty `secrets`, `authentication` or `languages` section, the value `-0`, and symbol-keyed values.
