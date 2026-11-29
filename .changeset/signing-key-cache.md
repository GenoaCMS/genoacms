---
'@genoacms/core': minor
---

Signing keeps its copy of the key manifest and the security policy for up to 60 s, and derives each
signing key from its seed once per process, so a signed write no longer reads the secret store and
the policy each time. A key rotated or revoked by another instance now reaches this one within 60 s;
before, an instance whose current key was revoked elsewhere failed every signed write until it
restarted.
