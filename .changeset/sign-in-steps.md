---
'@genoacms/contracts': minor
'@genoacms/conformance': minor
'@genoacms/config': minor
'@genoacms/core': minor
'@genoacms/adapter-gcp': minor
'@genoacms/authentication-adapter-array': minor
---

An authentication adapter declares how its users sign in: its first screen, and each step that follows. With several providers the user chooses one, and only that one sees what they enter. A provider can ask for a further step, such as a code.

**Breaking for authentication adapters:** `authenticate(email, password)` is replaced by `signIn` and `respond(submission)`. An adapter that takes an email and a password changes one line: `...passwordSignIn(authenticate)` from `@genoacms/contracts/authentication`. The rejection `second-factor-required` is replaced by `unsupported-step`.

**Breaking for adapter tests:** `runAuthenticationConformance` takes identities as `{ subject, email, steps }`, and `secondFactor` is replaced by `severalSteps`.

`authenticationProvider` takes an optional `{ label }`, which the login page lists the provider by. Its return type, `AuthenticationProviderEntry`, is exported. Failed sign-ins are also counted for an account on the steps after its password.

The interface says `Sign in` and `Sign out` everywhere. When a session cannot be stored, the login page says that signing in is unavailable, where it showed an error page.
