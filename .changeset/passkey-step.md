---
'@genoacms/contracts': minor
'@genoacms/core': minor
'@genoacms/conformance': patch
---

An authentication adapter can ask for a passkey as a step of a sign-in: a step of kind `webauthn`, whose answer `respond` gets as `credential`. GenoaCMS does not check the credential, so the adapter has to verify it completely. A first screen cannot offer the step. The step needs HTTPS or `localhost`.

For authentication adapters written in TypeScript: `Step` now has two kinds, so code that reads `option.step.fields` of a challenge has to check `kind` first.
