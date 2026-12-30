# @genoacms/authentication-adapter-array

## 0.11.0

### Minor Changes

- [#77](https://github.com/GenoaCMS/genoacms/pull/77) [`9b9854d`](https://github.com/GenoaCMS/genoacms/commit/9b9854dc4747ec34ef0f36ebce8283851edf8621) Thanks [@Hejtmus](https://github.com/Hejtmus)! - An authentication adapter declares how its users sign in: its first screen, and each step that follows. With several providers the user chooses one, and only that one sees what they enter. A provider can ask for a further step, such as a code.

  **Breaking for authentication adapters:** `authenticate(email, password)` is replaced by `signIn` and `respond(submission)`. An adapter that takes an email and a password changes one line: `...passwordSignIn(authenticate)` from `@genoacms/contracts/authentication`. The rejection `second-factor-required` is replaced by `unsupported-step`.

  **Breaking for adapter tests:** `runAuthenticationConformance` takes identities as `{ subject, email, steps }`, and `secondFactor` is replaced by `severalSteps`.

  `authenticationProvider` takes an optional `{ label }`, which the login page lists the provider by. Its return type, `AuthenticationProviderEntry`, is exported. Failed sign-ins are also counted for an account on the steps after its password.

  The interface says `Sign in` and `Sign out` everywhere. When a session cannot be stored, the login page says that signing in is unavailable, where it showed an error page.

### Patch Changes

- Updated dependencies [[`b3cddaf`](https://github.com/GenoaCMS/genoacms/commit/b3cddaf9928401ee7fa3c3b6b58985090dbca6b2), [`7584051`](https://github.com/GenoaCMS/genoacms/commit/7584051ceecf36516e29d343a2a00bef9ed340ac), [`556abbd`](https://github.com/GenoaCMS/genoacms/commit/556abbd315a77339ab474707bd5be1db5e712729), [`ec9203e`](https://github.com/GenoaCMS/genoacms/commit/ec9203e537bbd864ab497de6cbd399cc63229721), [`9b9854d`](https://github.com/GenoaCMS/genoacms/commit/9b9854dc4747ec34ef0f36ebce8283851edf8621)]:
  - @genoacms/contracts@0.5.0

## 0.10.0

### Minor Changes

- [#43](https://github.com/GenoaCMS/genoacms/pull/43) [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The authentication contract and its conformance suite are tightened (RFC-0062). `isRejection` accepts only the contract's rejection reasons, and the conformance suite checks rejections, throttling and token non-disclosure more strictly.

  Breaking: the array authentication adapter refuses options other than `credentials`, a `credentials` value that is not an array, an entry without a non-empty string `subject` or `email` or a string `password`, and a repeated `email` or `subject`, naming the entries by index. Emails and passwords are matched exactly, case included.

### Patch Changes

- Updated dependencies [[`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee), [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee), [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee)]:
  - @genoacms/contracts@0.4.0

## 0.9.4

### Patch Changes

- Updated dependencies [[`ab0f382`](https://github.com/GenoaCMS/genoacms/commit/ab0f382117c3451173bbb43a37cd8d501b3e6409), [`260cf68`](https://github.com/GenoaCMS/genoacms/commit/260cf6815bba942244d7a0bd2a0ec461ff75e082)]:
  - @genoacms/contracts@0.3.0

## 0.9.3

### Patch Changes

- Updated dependencies [[`71a947c`](https://github.com/GenoaCMS/genoacms/commit/71a947c32e019353da45514c80a1ecae813fe50a)]:
  - @genoacms/contracts@0.2.0

## 0.9.2

### Patch Changes

- Updated dependencies [[`eeabe19`](https://github.com/GenoaCMS/genoacms/commit/eeabe19499974018fc510f84da7e18a7b6b79cf1), [`9b97ef1`](https://github.com/GenoaCMS/genoacms/commit/9b97ef12e59d47c8a043996a4966d91e3f271b3e)]:
  - @genoacms/contracts@0.1.0

## 0.9.1

### Patch Changes

- Updated dependencies [[`813d2b5`](https://github.com/GenoaCMS/genoacms/commit/813d2b5ec6841e155cd697e45dccdb42e7f9c3d0)]:
  - @genoacms/contracts@0.0.3

## 0.9.0

### Minor Changes

- [`7a8ce2a`](https://github.com/GenoaCMS/genoacms/commit/7a8ce2a89b12bd7c99419456e27a670f555b79cb) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Ported to the new config format (RFC-0006 to RFC-0010, RFC-0012, RFC-0014): each adapter exports a descriptor that `@genoacms/config` loads by package name from `genoa.config/`, and implements `@genoacms/contracts`. Configs written for `@genoacms/cloudabstraction` no longer load.

### Patch Changes

- Updated dependencies [[`f85e6ae`](https://github.com/GenoaCMS/genoacms/commit/f85e6ae53a0f23e2cd77291b4527cd1b753138f8)]:
  - @genoacms/contracts@0.0.2
