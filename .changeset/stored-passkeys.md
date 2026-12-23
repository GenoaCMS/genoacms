---
'@genoacms/config': minor
'@genoacms/core': minor
---

GenoaCMS can keep people's passkeys itself and sign them in with them, switched on by `authentication.passkeys: { origin }` in the config. `authentication.providers` may then be empty, and a person can be declared as `passkey:<subject>` in `authorization.assignments`. Nobody can add a passkey yet, so nobody can sign in with one either.

An authentication provider may no longer be named `passkey`, with the stanza or without it. A config that uses the name has to rename the provider, and its accounts with it.
