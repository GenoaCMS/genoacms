---
'@genoacms/core': patch
---

While the stored accounts cannot be read, GenoaCMS no longer treats their people as unknown. A sign-in with the right password says that signing in does not work right now, and does not count as a failed attempt. A person who is signed in reads that their permissions cannot be read right now, not `unauthenticated`. An agent gets the status 503, not a denial for each tool call. People and agents declared in the config work as before.
