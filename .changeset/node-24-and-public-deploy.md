---
'@genoacms/adapter-gcp': minor
'@genoacms/adapter-aws': minor
---

Deploys default to Node 24: `nodejs24` on Cloud Run functions and `nodejs24.x` on Lambda, which also gains an optional `runtime` setting (RFC-0063).

A GCP deploy now makes the function public by default, granting `roles/run.invoker` to `allUsers` on its Cloud Run service, so a fresh deploy answers instead of failing Cloud Run's IAM check. Set `allowUnauthenticated: false` to keep it private. The deploying identity needs `run.services.getIamPolicy` and `run.services.setIamPolicy`, for example through `roles/run.admin`, unless `allowUnauthenticated` is `false`.
