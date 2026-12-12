---
'@genoacms/contracts': minor
'@genoacms/adapter-gcp': minor
'@genoacms/adapter-aws': minor
'@genoacms/adapter-minio': patch
'@genoacms/core': minor
---

A storage request the provider refuses fails with the new `StorageAccessDeniedError` (`storage/access-denied`) from `@genoacms/contracts/storage`, keeping the provider's error as its `cause` (RFC-0060). The Cloud Storage, S3 and MinIO adapters map their 403 and `AccessDenied` answers, and Cloud Storage its signing denials, to it. Core answers such a denial with 403, and every error page shows an error ID that matches the server log line holding the full cause.
