---
'@genoacms/core': minor
---

Markdown can no longer change anything around it. Until now, a `<style>` in a document's markdown restyled the whole CMS for everyone who opened the document, and one in a composition's markdown restyled the published page. A `<form>` in it could ask for a password there.

Compositions lose `style` and `form` elements in markdown at their next build. Inline styles stay.
