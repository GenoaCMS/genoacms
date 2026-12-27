---
title: Stability and versions
---

GenoaCMS is under active development, and most of its packages are published below `1.0`.

- A `0.y.z` package, such as `@genoacms/core` or the adapters, may break an interface in a minor release.
- A `0.0.z` package, such as `@genoacms/contracts`, `@genoacms/config` and `@genoacms/conformance`, may
  break in any release, including a patch.

Pin exact versions in production, and read the release notes before you update.

GenoaCMS is maintained by one person, Filip Holčík. Much of the design is written down rather than held in
one head: the architecture documents and RFCs in
[`docs/`](https://github.com/GenoaCMS/genoacms/tree/main/docs) state what a part must do, and tests name
the statement they check. The coverage table in
[`docs/README.md`](https://github.com/GenoaCMS/genoacms/blob/main/docs/README.md) shows which areas are
specified so far and which are not.

## Which versions to install

Install the latest release of each package. The packages are developed and tested together in one
repository, so the latest releases of all of them belong together. Do not mix a new `@genoacms/core` with
old adapters. The [npm organization](https://www.npmjs.com/org/genoacms) shows the newest version of each.

Besides `@genoacms/core` and `@genoacms/cli`, a project installs the adapters for its setup, plus
`@genoacms/language-adapter-ts`, which every config uses. `@genoacms/sdk` is for the applications that
read the published compositions, with `@genoacms/react`, `@genoacms/vue` or `@genoacms/svelte` for those
frameworks.

## Updating: pages are now compositions

A release renames what you build from components from a page to a composition. No old name keeps working,
and nothing stored is moved. Update the CMS and the sites that read it together.

Before you update, take `pages:read`, `pages:content_edit`, `pages:structure_edit`, `pages:publish` and
`pages:delete` out of every stored role. One stored role that still holds one sets **all** stored roles
aside. A role of the config that holds one does not type-check. If it is deployed all the same, nobody
gets in until the config is corrected and deployed again.

After the update:

| Before | After |
| :--- | :--- |
| `pages:*` permissions | `compositions:*` |
| `/components/pages` | `/components/compositions` |
| `.genoacms/pages/` in the bucket | `.genoacms/compositions/` |
| `genoacms.pageTree.v1`, `pageDraft.v1`, `pageWebhook.v1` | `genoacms.compositionTree.v1`, `compositionDraft.v1`, `compositionWebhook.v1` |
| `page.built` with `page` | `composition.built` with `composition` |
| `page.*` actions with the target `page` in the activity record | `composition.*` with `composition`; older entries stay as they are |
| `genoa.page()`, `<GenoaPage page>` | `genoa.composition()`, `<GenoaComposition composition>` |
| `list_pages`, `get_page`, `create_page`, `build_page`, `delete_page` | `list_compositions`, `get_composition`, `create_composition`, `build_composition`, `delete_composition` |

Pages stored before the update, their trees and their build records are not listed and not served. The
files stay where they are. A failed webhook delivery of a page can only be deleted. A preview that is open
during the update stops until you reload it. Change any storage rule or CDN rewrite of your own that names
`.genoacms/pages/`.

## Updating: components have targets

A release gives every dynamic component one or more targets, and every publication names how its code
is held. A site with the new SDK refuses a publication made before. Update the CMS and the sites that
read it together, then:

1. Publish every dynamic component again. It can be published although nothing changed.
2. Build every composition again.

Until a dynamic component is published again, you cannot add it to a composition, and a composition that holds it
can be neither built nor previewed (`components/publish-again`).

Stored components are read as they are, as one target each. Their undo history starts anew. A language
adapter of your own has to declare `platforms` in its descriptor and answer `platformBound`, or the
config does not load. A script or agent that saves a component's source now names the `target`.

## Combinations of adapters

CI type-checks and loads these three configs on every change, so they are the combinations to start from.
See [example configs](/guide/config/examples).

| Setup | Storage | Database | Authentication | Secrets | Deployment |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Google Cloud | `adapter-gcp` (Cloud Storage) | `adapter-gcp` (Firestore) | `adapter-gcp` (Identity Platform) | `adapter-gcp` (Secret Manager) | `adapter-gcp` (Cloud Run functions) |
| AWS | `adapter-aws` (S3) | `adapter-aws` (DynamoDB) | `authentication-adapter-array` | `adapter-aws` (Secrets Manager) | `adapter-aws` (Lambda) |
| Self-hosted | `adapter-minio` | `adapter-postgres` | `authentication-adapter-array` | `adapter-secrets-env` (development only) | `adapter-node` |

You can mix providers across services, because a config names an adapter per service. Only the
combinations above are checked together. For example, `authentication-adapter-array` works with the
Google Cloud setup, but that has been tested by hand, not by CI.

Three limits to know about:

- **AWS** has no authentication adapter yet, so administrators sign in from a list kept in Secrets Manager.
- **Self-hosted** has no secrets store that runs in production without a cloud account.
- **Self-hosted** is not offered by `genoa init`. Start from the self-hosted example config instead.
