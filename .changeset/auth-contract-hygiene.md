---
'@genoacms/authentication-adapter-array': minor
'@genoacms/contracts': patch
'@genoacms/conformance': minor
'@genoacms/core': patch
'@genoacms/adapter-gcp': patch
---

The authentication contract and its conformance suite are tightened (RFC-0062). `isRejection` accepts only the contract's rejection reasons, and the conformance suite checks rejections, throttling and token non-disclosure more strictly.

Breaking: the array authentication adapter refuses options other than `credentials`, a `credentials` value that is not an array, an entry without a non-empty string `subject` or `email` or a string `password`, and a repeated `email` or `subject`, naming the entries by index. Emails and passwords are matched exactly, case included.
