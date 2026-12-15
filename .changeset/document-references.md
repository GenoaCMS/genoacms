---
'@genoacms/core': minor
'@genoacms/internal': minor
'@genoacms/language-adapter-ts': minor
'@genoacms/sdk': minor
---

A component attribute can reference documents of a collection (RFC-0064). The new attribute type `documentReference` holds a list of `{ collection, id }`, and may limit the collections it accepts and how many documents it holds. The page editor picks documents from the collection listing, and saving checks that each reference added names an accepted, existing collection the author may read. Agents set references with `set_values`. The TypeScript language adapter types such a parameter as `readonly unknown[]`.

The published tree holds the references, not the documents. A site passes a resolver for each collection in `documents` of `hoistGenoa`, and its components receive the resolved documents.

Breaking: a site on an earlier SDK refuses a page that holds references. Upgrade the site's `@genoacms/sdk` before an author uses the type.
