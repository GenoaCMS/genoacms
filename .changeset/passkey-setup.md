---
'@genoacms/core': minor
'@genoacms/cli': minor
---

People set up a passkey from a setup link and sign in with it, so an instance with `authentication.passkeys` needs no other way to sign in. `genoa passkey-link <subject>` makes the link, which works once and for 24 hours. `genoa passkey-reset` ends every passkey, setup link and session signed in with a passkey, and `genoa rotate-root` now does the same. People add and remove their own passkeys in Configuration, and a manager adds a person and makes their setup link in Roles and access.
