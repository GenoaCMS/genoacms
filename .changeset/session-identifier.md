---
'@genoacms/core': patch
---

Security: a forged session cookie can no longer reach other files. Until now, anyone could delete any `.json` file in the default bucket without signing in, by signing out with a cookie that named that file as its session. Core now accepts only session identifiers of the form it makes itself. Every version since 0.1.0 is affected, so update as soon as you can. People who are signed in stay signed in.
