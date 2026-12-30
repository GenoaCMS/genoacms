# @genoacms/internal

## 0.5.0

### Minor Changes

- [#83](https://github.com/GenoaCMS/genoacms/pull/83) [`7584051`](https://github.com/GenoaCMS/genoacms/commit/7584051ceecf36516e29d343a2a00bef9ed340ac) Thanks [@Hejtmus](https://github.com/Hejtmus)! - A dynamic component has targets: one body for each platform it is written for, all published together.

  Breaking: publish every dynamic component again and build every composition again, because the SDK refuses a publication made before. A language adapter declares `platforms` in its descriptor, takes a `platform` in every method and answers `platformBound`. The agent tool `save_component_source` takes `target`. A body saved while its component is being published is no longer lost.

- [#83](https://github.com/GenoaCMS/genoacms/pull/83) [`ea57a18`](https://github.com/GenoaCMS/genoacms/commit/ea57a18cf4985809e64ba217077608a6f9fa1398) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Before you update, take `pages:read`, `pages:content_edit`, `pages:structure_edit`, `pages:publish` and `pages:delete` out of every stored role. One stored role that still holds one sets all stored roles aside. A role of the config that holds one does not type-check, and nobody gets in until the config is corrected and deployed again.

  **Breaking:** pages are now called compositions, everywhere. No old name keeps working and nothing stored is moved, so update the CMS and its sites together.

  - Stored pages, their trees and build records are not listed and not served. The files stay under `.genoacms/pages/`; compositions are stored under `.genoacms/compositions/`. Change any storage rule or CDN rewrite of your own that names the old path.
  - The permissions are `compositions:read`, `compositions:content_edit`, `compositions:structure_edit`, `compositions:publish` and `compositions:delete`.
  - The screens are at `/components/compositions`, and reasons start with `compositions/`.
  - The signed types are `genoacms.compositionTree.v1`, `genoacms.compositionDraft.v1` and `genoacms.compositionWebhook.v1`. A document of an old type is refused with `envelope-wrong-type`.
  - A webhook receiver gets `composition.built` with the member `composition`. A failed delivery of a page can only be deleted.
  - The activity record names actions `composition.*` and their target `composition`. Entries written before keep the old names.
  - A link value holds `compositionName`.
  - The SDK: `genoa.composition()`, `Composition`, `CompositionView`, `DraftComposition`, `verifier.compositionTree()`, `compositionDraft()`, `compositionEvent()`, `compositionTreeDigest()`, and `<GenoaComposition composition>` in the Svelte, React and Vue packages.
  - The agent tools are `list_compositions`, `get_composition`, `create_composition`, `build_composition` and `delete_composition`, and tools take `composition` where they took `page`.

## 0.4.0

### Minor Changes

- [#53](https://github.com/GenoaCMS/genoacms/pull/53) [`adf7f70`](https://github.com/GenoaCMS/genoacms/commit/adf7f704bd01e82890e4218326dfc0c6f9780655) Thanks [@Hejtmus](https://github.com/Hejtmus)! - A component attribute can reference documents of a collection (RFC-0064). The new attribute type `documentReference` holds a list of `{ collection, id }`, and may limit the collections it accepts and how many documents it holds. The page editor picks documents from the collection listing, and saving checks that each reference added names an accepted, existing collection the author may read. Agents set references with `set_values`. The TypeScript language adapter types such a parameter as `readonly unknown[]`.

  The published tree holds the references, not the documents. A site passes a resolver for each collection in `documents` of `hoistGenoa`, and its components receive the resolved documents.

  Breaking: a site on an earlier SDK refuses a page that holds references. Upgrade the site's `@genoacms/sdk` before an author uses the type.

- [#51](https://github.com/GenoaCMS/genoacms/pull/51) [`bd77215`](https://github.com/GenoaCMS/genoacms/commit/bd772155b483a57534148873b3ee1bb31e39e741) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Breaking: every component attribute now carries a qualifying prop name in `attribute.name`, enforced on save (non-empty) and publish (required) for both prebuilt and dynamic components, and required on MCP `update_component` (RFC-0066). The TypeScript language adapter names dynamic component parameters directly from `attribute.name` instead of deriving identifiers from `schema.title`, and removes `identifierFor`. In the SDK, `resolvePage` discriminates `ResolvedNode` by `type` with prebuilt `values` keyed by prop name via `attributeProps`, and `renderPage`/`renderResolved` invoke prebuilt components with a single named props object while dynamic components stay positional.

- [#53](https://github.com/GenoaCMS/genoacms/pull/53) [`adf7f70`](https://github.com/GenoaCMS/genoacms/commit/adf7f704bd01e82890e4218326dfc0c6f9780655) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Page webhooks: building a page sends a signed `page.built` event to the page's webhook URLs, at most 16, so a site rendered ahead of time learns what to render again (RFC-0065). URLs are set in the page's `Webhooks` dialog, or by an agent with `set_webhook_urls`. A failed delivery never fails the build: it is listed on `/configuration/webhooks`, where it can be sent again or deleted.

  An event is sent only to an origin the security policy lists in `webhookOrigins`, which is empty by default. The configuration accepts `security.webhookOrigins`, and a `webhooks` stanza with `attempts`, `attemptTimeoutSeconds`, `backoffMilliseconds` and `budgetSeconds`; a setting declared there cannot be changed on the screen. The screen requires the new permission `config:webhooks:manage`.

  In the SDK, `verifier.pageEvent` verifies and reads a received event, and `pageTreeDigest` gives the digest to compare with the event's `treeDigest`.

## 0.3.0

### Minor Changes

- [#43](https://github.com/GenoaCMS/genoacms/pull/43) [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Components and pages keep their invariants (RFC-0059). A header whose attribute keys and order disagree is refused, building a page refuses a slot with fewer components than its `minItems`, and deleting a component or a page that another draft page uses is refused. Number attributes accept decimals, and `multipleOf: 0` is refused.

  Breaking: the `richText` attribute type is removed. It had no page editor and always built to an empty string; remove it from component headers before upgrading.

- [#43](https://github.com/GenoaCMS/genoacms/pull/43) [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Human principals are keyed by provider, as `<provider>:<subject>`, in `users.json`, in `authorization.assignments`, in access tokens and in activity entries (RFC-0057). The configuration refuses an authentication provider key equal to `agent` or containing `:`, an assignment naming an unconfigured provider, and an assignment naming an undeclared role. Grant caching follows the live `grantCacheSeconds`, and role and account changes take effect at once in the instance that made them. The unused `config:adapters:manage` permission and the `SuperAdmin` guard are removed. A principal holding only `config:users:manage` can manage accounts and agents.

  Before deploying: delete `.genoacms/authorization/users.json`, or migrate its keys to `<provider>:<subject>`, remove any `config:adapters:manage` grant from `roles.json`, and prefix human assignments in `genoa.config` with their provider key. A `users.json` with bare subjects is quarantined and replaced, and sessions issued before the upgrade are renewed on their next request.
