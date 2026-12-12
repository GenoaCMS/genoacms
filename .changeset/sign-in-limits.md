---
'@genoacms/core': minor
'@genoacms/config': minor
---

Failed sign-ins are limited before any provider is called (RFC-0031): after `signInFailuresPerPair` failures of one email from one address (default 5), or `signInFailuresPerAddress` failures from one address (default 50), within `signInWindowMinutes` (default 15), sign-in fails with `too-many-attempts`, even with the right password. A successful sign-in clears its email's failures from that address. The limits are part of the security policy and can be changed on the security screen. When the counters cannot be read, new sign-ins fail with `sign-in-unavailable` while existing sessions go on.
