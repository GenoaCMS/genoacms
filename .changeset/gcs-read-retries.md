---
'@genoacms/adapter-gcp': patch
---

A Cloud Storage outage while an object is read no longer crashes the process. The adapter retries a failed read up to three times before its first byte, and a read that still fails, or whose connection is cut, ends with an error instead of hanging. A conditional write that the service keeps refusing gives up after four attempts. `@google-cloud/storage` is now version 8, which needs Node 22.
