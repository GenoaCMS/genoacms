---
'@genoacms/core': minor
'@genoacms/internal': minor
'@genoacms/language-adapter-ts': minor
---

Components and pages keep their invariants (RFC-0059). A header whose attribute keys and order disagree is refused, building a page refuses a slot with fewer components than its `minItems`, and deleting a component or a page that another draft page uses is refused. Number attributes accept decimals, and `multipleOf: 0` is refused.

Breaking: the `richText` attribute type is removed. It had no page editor and always built to an empty string; remove it from component headers before upgrading.
