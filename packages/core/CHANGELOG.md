# @genoacms/core

## 0.10.0

### Minor Changes

- [#74](https://github.com/GenoaCMS/genoacms/pull/74) [`c72dcc4`](https://github.com/GenoaCMS/genoacms/commit/c72dcc46e906b3cadf11da352e04c4681aa98b2a) Thanks [@Hejtmus](https://github.com/Hejtmus)! - MCP agents no longer get the raw text of a failing store or service. Only refusals an agent can act on keep their text; every other failure answers a message naming the likely cause, with a reference to the full error in the server log.

  The text after `tools/failed:` and `collection/unverifiable:` has changed, and every composition tool now answers `compositions/no-such-composition: <name>` for a missing composition.

- [#72](https://github.com/GenoaCMS/genoacms/pull/72) [`f56e2b3`](https://github.com/GenoaCMS/genoacms/commit/f56e2b318bb22afdaeac400aaf39918800296dc0) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The listing of a collection loads 50 documents at a time, and `Show more` loads the next ones, instead of reading the whole collection. The filter and Select all cover the documents loaded so far.

- [#73](https://github.com/GenoaCMS/genoacms/pull/73) [`b3cddaf`](https://github.com/GenoaCMS/genoacms/commit/b3cddaf9928401ee7fa3c3b6b58985090dbca6b2) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The listing of a collection has a search that the database runs over the whole collection. It replaces the filter, which covered only the loaded documents. Mark the fields to search with `uiSchema: { title: { searchable: true } }`; the document id is always searchable. Firestore matches the start of a text, case included; DynamoDB any part of it, case included; PostgreSQL any part of it, ignoring case.

  For database adapters: `textSearch` is a new required member, `getCollection` takes `search`, and the conformance suite checks both.

  For agents: `list_documents` accepts a condition on the key field from a principal limited to some fields, and a query that needs an index answers a reference in place of the store's error, which is logged under it.

- [#83](https://github.com/GenoaCMS/genoacms/pull/83) [`8676c22`](https://github.com/GenoaCMS/genoacms/commit/8676c2242b7b9bc8764bb3f910854b4f20a4e6fa) Thanks [@Hejtmus](https://github.com/Hejtmus)! - **Breaking.** A component stands only where it can run. The composition editor, saving, the agent tools, building and the live preview refuse a
  dynamic component that has no build for a platform the component above it is built for, with `compositions/does-not-fit`.

  They also refuse, with `components/publish-again`, a dynamic component published before components had targets. **Publish each such component
  again** before you add it to a composition, or build or preview a composition that holds it.

- [#81](https://github.com/GenoaCMS/genoacms/pull/81) [`f2bb81f`](https://github.com/GenoaCMS/genoacms/commit/f2bb81f5ff92a6d170627bca8002fbba1cb85674) Thanks [@Hejtmus](https://github.com/Hejtmus)! - A component written in the CMS can be created in any language the instance has configured. With several languages, the register dialog asks for one, and the agent tool `create_component` takes a `language` argument. The code editor shows the component's language. With one language nothing changes.

  An agent or a script that creates dynamic components without a language is refused once a second language is configured. The refusal lists the names to choose from.

  For code that uses `@genoacms/config/host`: the host has `languages`, and `languageNotConfigured` is exported.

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

- [#81](https://github.com/GenoaCMS/genoacms/pull/81) [`556abbd`](https://github.com/GenoaCMS/genoacms/commit/556abbd315a77339ab474707bd5be1db5e712729) Thanks [@Hejtmus](https://github.com/Hejtmus)! - `languages.providers` is now a list, and each language adapter declares which language it is for. A config of the old form does not load any more: change it.

  ```ts
  // before
  export const languages = {
    providers: {
      typescript: languageProvider("@genoacms/language-adapter-ts", {
        target: "es2020",
      }),
    },
  };

  // after
  export const languages = {
    providers: [
      languageProvider("@genoacms/language-adapter-ts", { target: "es2020" }),
    ],
  };
  ```

  For language adapters: the descriptor needs `language`, such as `'typescript'`. Update the adapter together with `@genoacms/config`.

- [#81](https://github.com/GenoaCMS/genoacms/pull/81) [`a9c61c0`](https://github.com/GenoaCMS/genoacms/commit/a9c61c098c60bd10f5b52a9cbf879c1bb3ba143f) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Components can be written as Liquid templates. The new package `@genoacms/language-adapter-liquid`
  compiles a template into a JavaScript module when the component is published, so a site needs no
  change. A misspelled variable, an unclosed element or a script address is refused when publishing.
  To use it, add the adapter to `languages.providers` in your config. The code editor colours Liquid.

- [#81](https://github.com/GenoaCMS/genoacms/pull/81) [`8c07fd3`](https://github.com/GenoaCMS/genoacms/commit/8c07fd363c101aae3f06e3d0ff05edb55fe7aec4) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Markdown can no longer change anything around it. Until now, a `<style>` in a document's markdown restyled the whole CMS for everyone who opened the document, and one in a composition's markdown restyled the published page. A `<form>` in it could ask for a password there.

  Compositions lose `style` and `form` elements in markdown at their next build. Inline styles stay.

- [#77](https://github.com/GenoaCMS/genoacms/pull/77) [`da5e755`](https://github.com/GenoaCMS/genoacms/commit/da5e755d7fad00eceb9279eb8671b3b5a6ce4acc) Thanks [@Hejtmus](https://github.com/Hejtmus)! - People set up a passkey from a setup link and sign in with it, so an instance with `authentication.passkeys` needs no other way to sign in. `genoa passkey-link <subject>` makes the link, which works once and for 24 hours. `genoa passkey-reset` ends every passkey, setup link and session signed in with a passkey, and `genoa rotate-root` now does the same. People add and remove their own passkeys in Configuration, and a manager adds a person and makes their setup link in Roles and access.

- [#77](https://github.com/GenoaCMS/genoacms/pull/77) [`ec9203e`](https://github.com/GenoaCMS/genoacms/commit/ec9203e537bbd864ab497de6cbd399cc63229721) Thanks [@Hejtmus](https://github.com/Hejtmus)! - An authentication adapter can ask for a passkey as a step of a sign-in: a step of kind `webauthn`, whose answer `respond` gets as `credential`. GenoaCMS does not check the credential, so the adapter has to verify it completely. A first screen cannot offer the step. The step needs HTTPS or `localhost`.

  For authentication adapters written in TypeScript: `Step` now has two kinds, so code that reads `option.step.fields` of a challenge has to check `kind` first.

- [#77](https://github.com/GenoaCMS/genoacms/pull/77) [`9b9854d`](https://github.com/GenoaCMS/genoacms/commit/9b9854dc4747ec34ef0f36ebce8283851edf8621) Thanks [@Hejtmus](https://github.com/Hejtmus)! - An authentication adapter declares how its users sign in: its first screen, and each step that follows. With several providers the user chooses one, and only that one sees what they enter. A provider can ask for a further step, such as a code.

  **Breaking for authentication adapters:** `authenticate(email, password)` is replaced by `signIn` and `respond(submission)`. An adapter that takes an email and a password changes one line: `...passwordSignIn(authenticate)` from `@genoacms/contracts/authentication`. The rejection `second-factor-required` is replaced by `unsupported-step`.

  **Breaking for adapter tests:** `runAuthenticationConformance` takes identities as `{ subject, email, steps }`, and `secondFactor` is replaced by `severalSteps`.

  `authenticationProvider` takes an optional `{ label }`, which the login page lists the provider by. Its return type, `AuthenticationProviderEntry`, is exported. Failed sign-ins are also counted for an account on the steps after its password.

  The interface says `Sign in` and `Sign out` everywhere. When a session cannot be stored, the login page says that signing in is unavailable, where it showed an error page.

- [#77](https://github.com/GenoaCMS/genoacms/pull/77) [`f361fcd`](https://github.com/GenoaCMS/genoacms/commit/f361fcdd5cd1f3fe7a5de52628be33606243ad5b) Thanks [@Hejtmus](https://github.com/Hejtmus)! - GenoaCMS can keep people's passkeys itself and sign them in with them, switched on by `authentication.passkeys: { origin }` in the config. `authentication.providers` may then be empty, and a person can be declared as `passkey:<subject>` in `authorization.assignments`.

  An authentication provider may no longer be named `passkey`, with the stanza or without it. A config that uses the name has to rename the provider, and its accounts with it.

### Patch Changes

- [#77](https://github.com/GenoaCMS/genoacms/pull/77) [`eb50a14`](https://github.com/GenoaCMS/genoacms/commit/eb50a1423b35031df86c0c13940ff486df8f8dc8) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Security: a forged component identifier can no longer reach other files. Until now, a person or an agent allowed to register components and to upload files to the default bucket could delete other data of the CMS, such as its roles and sessions.

- [#83](https://github.com/GenoaCMS/genoacms/pull/83) [`a26a898`](https://github.com/GenoaCMS/genoacms/commit/a26a898586f0fd7bb5a42890650bfdcb505fb9ee) Thanks [@Hejtmus](https://github.com/Hejtmus)! - A component in TypeScript can also be built for `wasm`: a WebAssembly module that imports nothing and returns bytes, which any program can run. The compiler is bundled into the package.

  For the web, getters, setters, constructors, computed defaults and field values now spend the limits of a component, and a body that closes the function it stands in is refused. Such a component cannot be published again until it is corrected.

- [#78](https://github.com/GenoaCMS/genoacms/pull/78) [`f3570f1`](https://github.com/GenoaCMS/genoacms/commit/f3570f1082eecf8fd8dd0221cc66170bcc06f026) Thanks [@Hejtmus](https://github.com/Hejtmus)! - When the stored roles and accounts cannot be read or are damaged, `Roles and access` says so in words instead of showing a reason code and a path, and the reason is in the log. A screen reader now hears that a passkey is being saved or removed, or that a setup link is being made.

- [#79](https://github.com/GenoaCMS/genoacms/pull/79) [`0402b88`](https://github.com/GenoaCMS/genoacms/commit/0402b88f5e27686e66d1372a35bda9eb1840dcea) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The composition preview no longer stops, or asks the server for preview grants without end, when the computer's clock is wrong or the computer has slept. After `Reload`, it stays live for as long as the page is open, and a preview that has stopped starts again.

  A saved link to a composition that no longer exists now shows `Preview unavailable` with the reason, as building the composition would fail, instead of previewing an empty link. A link typed while the preview is still updating is no longer shown without its address. When storage fails, the preview says so instead of showing empty links.

  In the composition editor, a document picked but not yet saved keeps showing after you switch to another node and back. When the preview URL or the webhook URLs cannot be saved, the reason is shown, and unsaved edits stay.

  The activity record of a saved composition now also names a component moved to another slot of the same parent.

- [#77](https://github.com/GenoaCMS/genoacms/pull/77) [`806f54b`](https://github.com/GenoaCMS/genoacms/commit/806f54b67770d4b5923ff7f0dc065a7093f06fa5) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Security: a forged session cookie can no longer reach other files. Until now, anyone could delete any `.json` file in the default bucket without signing in, by signing out with a cookie that named that file as its session. Core now accepts only session identifiers of the form it makes itself. Every version since 0.1.0 is affected, so update as soon as you can. People who are signed in stay signed in.

- [#77](https://github.com/GenoaCMS/genoacms/pull/77) [`1e76a5a`](https://github.com/GenoaCMS/genoacms/commit/1e76a5a087cfb458eaf6a188294495825f087e46) Thanks [@Hejtmus](https://github.com/Hejtmus)! - A short storage outage no longer signs people out. When a session cannot be read at the moment it renews, the request fails, and the next one carries on with the same session. Before, the cookie was cleared and the person had to sign in again.

- [#72](https://github.com/GenoaCMS/genoacms/pull/72) [`c147779`](https://github.com/GenoaCMS/genoacms/commit/c147779bc806761a592ed73a29b0a2bc00a6a603) Thanks [@Hejtmus](https://github.com/Hejtmus)! - When `Show more` in the storage browser fails, it says so, and clicking it again asks the server again instead of repeating the failure.

- [#77](https://github.com/GenoaCMS/genoacms/pull/77) [`2f6b9b2`](https://github.com/GenoaCMS/genoacms/commit/2f6b9b2274d28f8a2123aa333df9aa74dbfbbe04) Thanks [@Hejtmus](https://github.com/Hejtmus)! - While the stored accounts cannot be read, GenoaCMS no longer treats their people as unknown. A sign-in with the right password says that signing in does not work right now, and does not count as a failed attempt. A person who is signed in reads that their permissions cannot be read right now, not `unauthenticated`. An agent gets the status 503, not a denial for each tool call. People and agents declared in the config work as before.

- Updated dependencies [[`0a93c15`](https://github.com/GenoaCMS/genoacms/commit/0a93c15aeb5a96245e875130f58fa9a026315ed9), [`b3cddaf`](https://github.com/GenoaCMS/genoacms/commit/b3cddaf9928401ee7fa3c3b6b58985090dbca6b2), [`8206ec6`](https://github.com/GenoaCMS/genoacms/commit/8206ec6461612c0485999aad8caee721fdc6d788), [`f2bb81f`](https://github.com/GenoaCMS/genoacms/commit/f2bb81f5ff92a6d170627bca8002fbba1cb85674), [`7584051`](https://github.com/GenoaCMS/genoacms/commit/7584051ceecf36516e29d343a2a00bef9ed340ac), [`a26a898`](https://github.com/GenoaCMS/genoacms/commit/a26a898586f0fd7bb5a42890650bfdcb505fb9ee), [`ea57a18`](https://github.com/GenoaCMS/genoacms/commit/ea57a18cf4985809e64ba217077608a6f9fa1398), [`556abbd`](https://github.com/GenoaCMS/genoacms/commit/556abbd315a77339ab474707bd5be1db5e712729), [`ec9203e`](https://github.com/GenoaCMS/genoacms/commit/ec9203e537bbd864ab497de6cbd399cc63229721), [`9b9854d`](https://github.com/GenoaCMS/genoacms/commit/9b9854dc4747ec34ef0f36ebce8283851edf8621), [`f361fcd`](https://github.com/GenoaCMS/genoacms/commit/f361fcdd5cd1f3fe7a5de52628be33606243ad5b)]:
  - @genoacms/language-adapter-ts@0.4.0
  - @genoacms/contracts@0.5.0
  - @genoacms/config@0.5.0
  - @genoacms/internal@0.5.0

## 0.9.0

### Minor Changes

- [#59](https://github.com/GenoaCMS/genoacms/pull/59) [`52b315c`](https://github.com/GenoaCMS/genoacms/commit/52b315c81e2b6b05d5d9a1bf80df4b96e7883d26) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The preview shows the editor's unsaved page live. The browser signs each draft with a key the CMS delegates for ten minutes to one page; the SDK verifies that grant before the draft. Clicking an element in the preview selects its node in the editor, with `useGenoaNode` and `useGenoaNodeUid` in the framework packages and `genoa.selectNode` in the SDK. The editor previews at desktop, tablet and mobile widths.

  Breaking: `genoa.preview` refuses a draft that arrives without a grant, so the CMS and its consuming sites must be updated together. The framework packages now require `@genoacms/sdk` 0.4.0 or later.

- [#59](https://github.com/GenoaCMS/genoacms/pull/59) [`52b315c`](https://github.com/GenoaCMS/genoacms/commit/52b315c81e2b6b05d5d9a1bf80df4b96e7883d26) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The page editor shows a searchable tree of the page with breadcrumbs, and can duplicate, copy, paste and move nodes. Document references, files and links reorder by dragging a handle at the start of each item, and a picker keeps the order of what is already chosen.

- [#59](https://github.com/GenoaCMS/genoacms/pull/59) [`52b315c`](https://github.com/GenoaCMS/genoacms/commit/52b315c81e2b6b05d5d9a1bf80df4b96e7883d26) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The page editor keeps one working draft. Editing, adding, removing and reordering nodes happen in the browser, and one save writes the whole page; undo and redo step through unsaved changes first. Ctrl/Cmd+S saves, and a conflicting save no longer overwrites a newer version. The per-node form actions are replaced by remote commands.

## 0.8.0

### Minor Changes

- [#53](https://github.com/GenoaCMS/genoacms/pull/53) [`adf7f70`](https://github.com/GenoaCMS/genoacms/commit/adf7f704bd01e82890e4218326dfc0c6f9780655) Thanks [@Hejtmus](https://github.com/Hejtmus)! - A component attribute can reference documents of a collection (RFC-0064). The new attribute type `documentReference` holds a list of `{ collection, id }`, and may limit the collections it accepts and how many documents it holds. The page editor picks documents from the collection listing, and saving checks that each reference added names an accepted, existing collection the author may read. Agents set references with `set_values`. The TypeScript language adapter types such a parameter as `readonly unknown[]`.

  The published tree holds the references, not the documents. A site passes a resolver for each collection in `documents` of `hoistGenoa`, and its components receive the resolved documents.

  Breaking: a site on an earlier SDK refuses a page that holds references. Upgrade the site's `@genoacms/sdk` before an author uses the type.

- [#51](https://github.com/GenoaCMS/genoacms/pull/51) [`bd77215`](https://github.com/GenoaCMS/genoacms/commit/bd772155b483a57534148873b3ee1bb31e39e741) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Breaking: every component attribute now carries a qualifying prop name in `attribute.name`, enforced on save (non-empty) and publish (required) for both prebuilt and dynamic components, and required on MCP `update_component` (RFC-0066). The TypeScript language adapter names dynamic component parameters directly from `attribute.name` instead of deriving identifiers from `schema.title`, and removes `identifierFor`. In the SDK, `resolvePage` discriminates `ResolvedNode` by `type` with prebuilt `values` keyed by prop name via `attributeProps`, and `renderPage`/`renderResolved` invoke prebuilt components with a single named props object while dynamic components stay positional.

- [#51](https://github.com/GenoaCMS/genoacms/pull/51) [`2587e32`](https://github.com/GenoaCMS/genoacms/commit/2587e32c84d0269d2d755e7662380f70cc9ad593) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The page editor shows the saved, unpublished page in the consuming site it frames (RFC-0069). The server builds the saved page as building would, signs it as a page draft with the instance's current key, and the editor posts it to the site, which shows it when it calls `genoa.preview({ origin })`. No draft is stored. Every build now records a digest of the contents it built, so the editor sends a draft on opening only when the saved page differs from its publication.

  Breaking: a page's preview URL must be empty, or an `http:` or `https:` URL without a user name or password. The dialog and the agent tool `set_preview_url` refuse any other with `pages/invalid-preview-url:`, and a preview URL stored with another scheme is no longer framed.

- [#53](https://github.com/GenoaCMS/genoacms/pull/53) [`adf7f70`](https://github.com/GenoaCMS/genoacms/commit/adf7f704bd01e82890e4218326dfc0c6f9780655) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Page webhooks: building a page sends a signed `page.built` event to the page's webhook URLs, at most 16, so a site rendered ahead of time learns what to render again (RFC-0065). URLs are set in the page's `Webhooks` dialog, or by an agent with `set_webhook_urls`. A failed delivery never fails the build: it is listed on `/configuration/webhooks`, where it can be sent again or deleted.

  An event is sent only to an origin the security policy lists in `webhookOrigins`, which is empty by default. The configuration accepts `security.webhookOrigins`, and a `webhooks` stanza with `attempts`, `attemptTimeoutSeconds`, `backoffMilliseconds` and `budgetSeconds`; a setting declared there cannot be changed on the screen. The screen requires the new permission `config:webhooks:manage`.

  In the SDK, `verifier.pageEvent` verifies and reads a received event, and `pageTreeDigest` gives the digest to compare with the event's `treeDigest`.

### Patch Changes

- Updated dependencies [[`adf7f70`](https://github.com/GenoaCMS/genoacms/commit/adf7f704bd01e82890e4218326dfc0c6f9780655), [`bd77215`](https://github.com/GenoaCMS/genoacms/commit/bd772155b483a57534148873b3ee1bb31e39e741), [`adf7f70`](https://github.com/GenoaCMS/genoacms/commit/adf7f704bd01e82890e4218326dfc0c6f9780655)]:
  - @genoacms/internal@0.4.0
  - @genoacms/language-adapter-ts@0.3.0
  - @genoacms/config@0.4.0
  - @genoacms/contracts@0.4.1

## 0.7.0

### Minor Changes

- [#43](https://github.com/GenoaCMS/genoacms/pull/43) [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The collection editor no longer writes defaults into an existing document when it is opened: absent keys stay absent, defaults are seeded only when a document or list item is created, and a cleared number is removed rather than saved as `0` (RFC-0058). Validation errors name the field they belong to.

  Breaking: `reference()` from `@genoacms/contracts/schemas` marks the referenced collection with `x-reference` instead of `description`. Schemas written by hand with `description` as the reference must use `x-reference`.

- [#43](https://github.com/GenoaCMS/genoacms/pull/43) [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Components and pages keep their invariants (RFC-0059). A header whose attribute keys and order disagree is refused, building a page refuses a slot with fewer components than its `minItems`, and deleting a component or a page that another draft page uses is refused. Number attributes accept decimals, and `multipleOf: 0` is refused.

  Breaking: the `richText` attribute type is removed. It had no page editor and always built to an empty string; remove it from component headers before upgrading.

- [#43](https://github.com/GenoaCMS/genoacms/pull/43) [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Human principals are keyed by provider, as `<provider>:<subject>`, in `users.json`, in `authorization.assignments`, in access tokens and in activity entries (RFC-0057). The configuration refuses an authentication provider key equal to `agent` or containing `:`, an assignment naming an unconfigured provider, and an assignment naming an undeclared role. Grant caching follows the live `grantCacheSeconds`, and role and account changes take effect at once in the instance that made them. The unused `config:adapters:manage` permission and the `SuperAdmin` guard are removed. A principal holding only `config:users:manage` can manage accounts and agents.

  Before deploying: delete `.genoacms/authorization/users.json`, or migrate its keys to `<provider>:<subject>`, remove any `config:adapters:manage` grant from `roles.json`, and prefix human assignments in `genoa.config` with their provider key. A `users.json` with bare subjects is quarantined and replaced, and sessions issued before the upgrade are renewed on their next request.

- [#43](https://github.com/GenoaCMS/genoacms/pull/43) [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Failed sign-ins are limited before any provider is called (RFC-0031): after `signInFailuresPerPair` failures of one email from one address (default 5), or `signInFailuresPerAddress` failures from one address (default 50), within `signInWindowMinutes` (default 15), sign-in fails with `too-many-attempts`, even with the right password. A successful sign-in clears its email's failures from that address. The limits are part of the security policy and can be changed on the security screen. When the counters cannot be read, new sign-ins fail with `sign-in-unavailable` while existing sessions go on.

- [#43](https://github.com/GenoaCMS/genoacms/pull/43) [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee) Thanks [@Hejtmus](https://github.com/Hejtmus)! - A storage request the provider refuses fails with the new `StorageAccessDeniedError` (`storage/access-denied`) from `@genoacms/contracts/storage`, keeping the provider's error as its `cause` (RFC-0060). The Cloud Storage, S3 and MinIO adapters map their 403 and `AccessDenied` answers, and Cloud Storage its signing denials, to it. Core answers such a denial with 403, and every error page shows an error ID that matches the server log line holding the full cause.

- [#43](https://github.com/GenoaCMS/genoacms/pull/43) [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee) Thanks [@Hejtmus](https://github.com/Hejtmus)! - A storage outage is no longer read as absence (RFC-0056). Authorization manifests, stored agents, the key registry, component headers and publication pointers treat only a missing object as absent; any other storage error propagates instead of creating empty manifests or minting new keys. During an outage, sign-in and grants fall back to the roles declared in the configuration and the strictest security policy. A permission denial answers 403 everywhere.

  Breaking: `publishComponentRemote` now throws `PermissionDeniedError` for a principal without `components:modify` instead of answering a failed result (PUB-6).

### Patch Changes

- [#43](https://github.com/GenoaCMS/genoacms/pull/43) [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The authentication contract and its conformance suite are tightened (RFC-0062). `isRejection` accepts only the contract's rejection reasons, and the conformance suite checks rejections, throttling and token non-disclosure more strictly.

  Breaking: the array authentication adapter refuses options other than `credentials`, a `credentials` value that is not an array, an entry without a non-empty string `subject` or `email` or a string `password`, and a repeated `email` or `subject`, naming the entries by index. Emails and passwords are matched exactly, case included.

- Updated dependencies [[`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee), [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee), [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee), [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee), [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee), [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee), [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee)]:
  - @genoacms/contracts@0.4.0
  - @genoacms/internal@0.3.0
  - @genoacms/language-adapter-ts@0.2.0
  - @genoacms/config@0.3.0

## 0.6.0

### Minor Changes

- [`70476dc`](https://github.com/GenoaCMS/genoacms/commit/70476dcd8418716a3ec9e4d3731c9bf639e7df50) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Core records who changed what, each sign-in and sign-out, and each denied operation as a signed activity entry through the configured logging provider. Recording never blocks the operation: when the provider fails or takes longer than 3 s, the entry is left unrecorded and the reason is written to stderr.

- [`0d2fa49`](https://github.com/GenoaCMS/genoacms/commit/0d2fa496a5890a3227ef8852180ed075286710dd) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The key registry becomes a key manifest, `genoacms.keyRegistry.v2`: it lists each key with the
  SHA-256 of its public key, and each public key moves to a file of its own at
  `.genoacms/keys/public/<keyId>.json`, fetched only by a verifier that needs it. An envelope whose
  algorithm differs from the one its key was registered for is refused before its signature is checked.

  `@genoacms/core` no longer reads a `genoacms.keyRegistry.v1` registry: it refuses one with
  `registry/needs-migration`. Rotating writes the new key's file; revoking deletes the revoked key's
  file.

  `@genoacms/sdk` no longer reads a `genoacms.keyRegistry.v1` registry either. `verifyEnvelope` takes
  `{ alg, publicKey }` in place of a public key, `resolveKey` is removed, and `readKeyFile` and
  `keyFilePath` are added. `new Verifier({ …, minimumRegistrySequence })` takes the instance's secret
  mark and refuses a manifest below it.

- [`15f94f5`](https://github.com/GenoaCMS/genoacms/commit/15f94f50bda7875f06a3715c8d6ec4c103017f87) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The security policy becomes `genoacms.securityPolicy.v2`, with a `sequence` whose highest value is
  kept in the secret `GENOACMS_SECURITY_POLICY_SEQUENCE`, so an older policy put back is refused.

  A policy that cannot be trusted no longer puts the instance on the configured defaults. It is
  damaged: it is left in place, sign-in runs on the strictest token lifetimes and grant cache,
  publishing fails with `security-policy/damaged`, the current key does not rotate when due, and the
  security screen says so until an administrator saves the policy there. A storage error while
  reading the policy now propagates instead of being read as an absent policy.

  A stored `genoacms.securityPolicy.v1` policy is read as damaged; saving the policy on
  _Configuration → Security_ replaces it.

- [`d215483`](https://github.com/GenoaCMS/genoacms/commit/d215483c6e5cc16b899596bd4c5ba9251349f14c) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Signing keeps its copy of the key manifest and the security policy for up to 60 s, and derives each
  signing key from its seed once per process, so a signed write no longer reads the secret store and
  the policy each time. A key rotated or revoked by another instance now reaches this one within 60 s;
  before, an instance whose current key was revoked elsewhere failed every signed write until it
  restarted.

### Patch Changes

- [#36](https://github.com/GenoaCMS/genoacms/pull/36) [`035607d`](https://github.com/GenoaCMS/genoacms/commit/035607d631794dc1ce2c0e89674d586fb7db41a7) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Opening a page, a component's source or registrar entry, the IAM screen and the signing keys reads each stored object once per request and runs independent reads together, so these screens wait for fewer storage round trips. The page editor renders without waiting for the composable components, and its slot picker shows `Loading components...` until they arrive or `Could not load components: <message>` when they cannot be read. Page data sent to the browser no longer carries the page's undo history, changing a page's preview URL no longer reads its components, and listing an internal directory no longer writes a placeholder object when the directory is empty. `/components/pages` opens with `pages:read` alone and offers creating a page only with `components:read`.

- Updated dependencies [[`ab0f382`](https://github.com/GenoaCMS/genoacms/commit/ab0f382117c3451173bbb43a37cd8d501b3e6409), [`dd48346`](https://github.com/GenoaCMS/genoacms/commit/dd4834636e9ff766080b9886528721b9a66ec07a), [`260cf68`](https://github.com/GenoaCMS/genoacms/commit/260cf6815bba942244d7a0bd2a0ec461ff75e082)]:
  - @genoacms/contracts@0.3.0
  - @genoacms/config@0.2.0
  - @genoacms/language-adapter-ts@0.1.5

## 0.5.1

### Patch Changes

- [`dd74c61`](https://github.com/GenoaCMS/genoacms/commit/dd74c619f66d9edbf2382ed0be916b2f9c4f04be) Thanks [@Hejtmus](https://github.com/Hejtmus)! - `genoa build` works again where core is installed: core's Vite config no longer needs a
  devDependency, and core peers on `@sveltejs/kit` so SvelteKit finds its remote functions.

## 0.5.0

### Minor Changes

- [`71a947c`](https://github.com/GenoaCMS/genoacms/commit/71a947c32e019353da45514c80a1ecae813fe50a) Thanks [@Hejtmus](https://github.com/Hejtmus)! - SvelteKit 3 (RFC-0043). Core runs on SvelteKit 3.1, Vite 8 and Node 22.17 or later, and the origin is fixed at build time on every target: a deployment descriptor's `origin(options)` becomes SvelteKit's `paths.origin`, and no deploy sets an `ORIGIN` variable. `@genoacms/config/load` exports `resolveKitTarget`, which returns the adapter and the origin, in place of `resolveKitAdapter`. The Cloud Run Functions adapter 2.0.0 requires SvelteKit 3, bundles in SvelteKit's own server build, installs no polyfills, and refuses to start when `ORIGIN` is set; set `paths.origin` instead. adapter-gcp, adapter-aws and adapter-node require `@sveltejs/adapter-node` 6. Conformance accepts Vitest 4.

### Patch Changes

- Updated dependencies [[`71a947c`](https://github.com/GenoaCMS/genoacms/commit/71a947c32e019353da45514c80a1ecae813fe50a)]:
  - @genoacms/config@0.1.0
  - @genoacms/contracts@0.2.0
  - @genoacms/language-adapter-ts@0.1.4

## 0.4.0

### Minor Changes

- [#25](https://github.com/GenoaCMS/genoacms/pull/25) [`4f67bbf`](https://github.com/GenoaCMS/genoacms/commit/4f67bbf9973ec27a4e70ac13ee1542cf172b98e9) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Agent tools for documents and objects (RFC-0041). MCP gains 16 tools: `list_collections`, `get_collection`, `list_documents`, `get_document`, `create_document`, `update_document`, `delete_document`, `list_buckets`, `list_directory`, `get_object`, `upload_object`, `move_object`, `delete_object`, `create_directory`, `move_directory` and `delete_directory`, all through the permission-checked document service and storage user layer. The document service now validates documents against the collection schema, an update as it will be stored, and an update of a missing document fails with `documents/not-found`. Breaking for the editor: a stored document its schema refuses can no longer be saved until it is valid.

- [#25](https://github.com/GenoaCMS/genoacms/pull/25) [`159aaff`](https://github.com/GenoaCMS/genoacms/commit/159aaffc456e5b4a5200594ca45737d3cfc16711) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The agent tools' audit findings (RFC-0041). `move_object` and `move_directory` refuse an existing destination unless `overwrite` is true, a directory is never moved into itself, and `create_directory` refuses the root. The document service validates a creation and an update as stored, never validates the key field, describes no error under a field the principal may not read, passes only the writable fields of an update to the database, and answers a document gone before the write as `documents/not-found`. The bare `.genoacms` name is the CMS's state.

- [#25](https://github.com/GenoaCMS/genoacms/pull/25) [`9b97ef1`](https://github.com/GenoaCMS/genoacms/commit/9b97ef12e59d47c8a043996a4966d91e3f271b3e) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The database contract (RFC-0042). `getCollection` returns a page, `{ documents, next }`, and filters with typed comparison conditions (`==`, `!=`, `<`, `<=`, `>`, `>=`) compared by JSON type, strings by their UTF-8 bytes. The store assigns every ID, the key is a read-only field of `data` equal to the ID, updating a missing document throws `DocumentNotFoundError`, and a value that is not JSON is refused before any request. `@genoacms/contracts/database` exports the errors and `isDocumentNotFound`, and `@genoacms/contracts/database/query` the helpers adapters share. Breaking for database adapters: `QueryParams` and `getCollection`'s result change, and Firestore and DynamoDB documents now carry the key field in `data`. `runDatabaseConformance` takes `{ collection, prefix }`.

### Patch Changes

- [`c23723e`](https://github.com/GenoaCMS/genoacms/commit/c23723ee3f63cc609d49dc024cb9a9a5943c6526) Thanks [@Hejtmus](https://github.com/Hejtmus)! - A published page tree that cannot be read, such as one that is not JSON, is listed as unreadable when a component is deleted, rather than treated as a page that was never published.

- [#25](https://github.com/GenoaCMS/genoacms/pull/25) [`a878a51`](https://github.com/GenoaCMS/genoacms/commit/a878a51891e0a4efa5b2d42ba47b45915469d319) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Objects the CMS reads as text are decoded whole, as UTF-8 (RFC-0040). A multibyte character split across two chunks of a storage stream was read as U+FFFD, and a page edit wrote the damage back into the entry, growing with each save. Entries already damaged are not repaired; rebuild them from their source.

- Updated dependencies [[`eeabe19`](https://github.com/GenoaCMS/genoacms/commit/eeabe19499974018fc510f84da7e18a7b6b79cf1), [`9b97ef1`](https://github.com/GenoaCMS/genoacms/commit/9b97ef12e59d47c8a043996a4966d91e3f271b3e)]:
  - @genoacms/contracts@0.1.0
  - @genoacms/config@0.0.5
  - @genoacms/language-adapter-ts@0.1.3

## 0.3.0

### Minor Changes

- [`7f69446`](https://github.com/GenoaCMS/genoacms/commit/7f69446f8509938b2fa6a4e3ee43922ba8461b7e) Thanks [@Hejtmus](https://github.com/Hejtmus)! - AI agents control components and pages through an MCP endpoint, `POST /mcp`, with 18 tools. An agent is declared in `authentication.agents` or created on `/configuration/iam`, identifies itself with a bearer token alone, and never holds a configuration permission. Every save of a component header, a component body or a page carries the version it was read at, on the screens and in the tools, and a stale save is refused. The screens now refuse a header saved for an unknown component, a changed component kind, a page name of more than one level, a replaced page, a node of an unpublished component, and a node edit that rewrites a page's structure with only the content permission; a node removed from a slot leaves the page with every node below it.

- [#22](https://github.com/GenoaCMS/genoacms/pull/22) [`813d2b5`](https://github.com/GenoaCMS/genoacms/commit/813d2b5ec6841e155cd697e45dccdb42e7f9c3d0) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The storage browser treats `.genoacms/` in the default bucket as read-only for users, takes typed names as one level, renames and moves only what was chosen, answers denials with 403, reports actions on several items per item, shows long directories a page at a time with `Show more`, keeps the selection across reloads, and names the picker's confirm button `Confirm selection`.

- [#22](https://github.com/GenoaCMS/genoacms/pull/22) [`813d2b5`](https://github.com/GenoaCMS/genoacms/commit/813d2b5ec6841e155cd697e45dccdb42e7f9c3d0) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The storage contract gains `ObjectNotFoundError`: reading or deleting a missing object rejects with `storage/not-found` on every adapter. A directory's name is `''` or ends in `/`, and other names are refused with `storage/not-a-directory`. Listings page with an opaque `next` token, and core and `genoa database` follow every page. `gzip` is removed from `UploadOptions`. The MinIO adapter now serves any S3-compatible server that honours conditional writes (tested against RustFS), and the conformance suite checks the whole storage contract.

### Patch Changes

- Updated dependencies [[`7f69446`](https://github.com/GenoaCMS/genoacms/commit/7f69446f8509938b2fa6a4e3ee43922ba8461b7e), [`813d2b5`](https://github.com/GenoaCMS/genoacms/commit/813d2b5ec6841e155cd697e45dccdb42e7f9c3d0)]:
  - @genoacms/config@0.0.4
  - @genoacms/contracts@0.0.3
  - @genoacms/language-adapter-ts@0.1.2

## 0.2.0

### Minor Changes

- [#20](https://github.com/GenoaCMS/genoacms/pull/20) [`f52ec2c`](https://github.com/GenoaCMS/genoacms/commit/f52ec2c70591368826ab0b5edf075648b6e41684) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Dynamic collections are defined per database and signed: a definition lives at `.genoacms/databases/<database>/collections/<name>` in the default bucket, is served by that database, and must be a `genoacms.collectionDefinition.v1` envelope signed by the instance's subordinate key and bound to its database and name. One that does not verify is still listed, and opening it fails with `collection/unverifiable`. `.genoacms/collections/` is no longer read, and the collections directories are no longer created. A dynamic definition can no longer replace a collection the configuration declares. `genoa database` lists and deletes in the new directories. The host gains `databaseNamed`. The markdown preview in the editors shows its content as soon as the page is interactive.

### Patch Changes

- [#20](https://github.com/GenoaCMS/genoacms/pull/20) [`482fcd4`](https://github.com/GenoaCMS/genoacms/commit/482fcd459a5d8e53c2325c938f7caf95811e707e) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The collection document editor is redesigned. Fields carry a label and a type hint and short fields share a row; list items are collapsible cards with a summary, a drag handle that works over its whole area, and a visible remove button; file and document pickers are labelled and list what is picked, with a link to each referenced document. The document page names its collection and full id, shows whether there are unsaved changes, saves with Ctrl/⌘+S, and asks before leaving with unsaved changes.

- [#20](https://github.com/GenoaCMS/genoacms/pull/20) [`3d48988`](https://github.com/GenoaCMS/genoacms/commit/3d48988b0dbec2584b5a4b1cc13ae119063ae2e6) Thanks [@Hejtmus](https://github.com/Hejtmus)! - The collection listing shows one line per document: the first text field leads each row, long values are cut short with their full text on hover, and each value is shown by its kind — a count for lists, a check mark for booleans, a short summary for objects, plain text for markdown — instead of `[object Object]` or wrapped text. A filter narrows the documents shown, ignoring case and diacritics, and Select all selects the documents shown.

- Updated dependencies [[`f52ec2c`](https://github.com/GenoaCMS/genoacms/commit/f52ec2c70591368826ab0b5edf075648b6e41684)]:
  - @genoacms/config@0.0.3

## 0.1.0

### Minor Changes

- [`7a8ce2a`](https://github.com/GenoaCMS/genoacms/commit/7a8ce2a89b12bd7c99419456e27a670f555b79cb) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Core reads the new config format: the whole config lives in `genoa.config/`, written with `@genoacms/config`'s `defineConfig`, and names its storage, database, authentication, secrets, language and deployment providers by adapter package (RFC-0003 to RFC-0005, RFC-0014, RFC-0018 to RFC-0020). `@genoacms/cloudabstraction` is gone; adapters implement `@genoacms/contracts` (RFC-0016). Sign-in tries each authentication provider in order, sessions are revalidated, and production can sign in with Identity Platform (RFC-0030, RFC-0032). Install core with the CLI, `genoa init`, and run it with `genoa dev`, `genoa build` and `genoa deploy`.

### Patch Changes

- Updated dependencies [[`f85e6ae`](https://github.com/GenoaCMS/genoacms/commit/f85e6ae53a0f23e2cd77291b4527cd1b753138f8)]:
  - @genoacms/contracts@0.0.2
  - @genoacms/config@0.0.2
  - @genoacms/language-adapter-ts@0.1.1
