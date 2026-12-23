---
'@genoacms/core': patch
---

A short storage outage no longer signs people out. When a session cannot be read at the moment it renews, the request fails, and the next one carries on with the same session. Before, the cookie was cleared and the person had to sign in again.
