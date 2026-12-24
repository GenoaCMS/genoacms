---
'@genoacms/adapter-gcp': minor
---

Users of Identity Platform with an authenticator app enrolled can sign in: the login page asks for the code after the password. It needs the option `apiKey`, an API key restricted to the Identity Toolkit API. Without the option, their sign-in fails with `authentication/missing-api-key` in the log. Codes by SMS are still not supported.
