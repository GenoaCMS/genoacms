---
'@genoacms/conformance': patch
---

The database suite's paging test with an inequality now gives the documents that do not match the last places in the adapter's order, so it catches an adapter that drops the inequality after the first page on every run, not on most. The test now also updates documents, so an adapter whose `updateDocument` is broken fails it too.
