# @genoacms/language-adapter-ts

## 0.3.1

### Patch Changes

- Updated dependencies [[`b3cddaf`](https://github.com/GenoaCMS/genoacms/commit/b3cddaf9928401ee7fa3c3b6b58985090dbca6b2), [`ec9203e`](https://github.com/GenoaCMS/genoacms/commit/ec9203e537bbd864ab497de6cbd399cc63229721), [`9b9854d`](https://github.com/GenoaCMS/genoacms/commit/9b9854dc4747ec34ef0f36ebce8283851edf8621)]:
  - @genoacms/contracts@0.5.0

## 0.3.0

### Minor Changes

- [#53](https://github.com/GenoaCMS/genoacms/pull/53) [`adf7f70`](https://github.com/GenoaCMS/genoacms/commit/adf7f704bd01e82890e4218326dfc0c6f9780655) Thanks [@Hejtmus](https://github.com/Hejtmus)! - A component attribute can reference documents of a collection (RFC-0064). The new attribute type `documentReference` holds a list of `{ collection, id }`, and may limit the collections it accepts and how many documents it holds. The page editor picks documents from the collection listing, and saving checks that each reference added names an accepted, existing collection the author may read. Agents set references with `set_values`. The TypeScript language adapter types such a parameter as `readonly unknown[]`.

  The published tree holds the references, not the documents. A site passes a resolver for each collection in `documents` of `hoistGenoa`, and its components receive the resolved documents.

  Breaking: a site on an earlier SDK refuses a page that holds references. Upgrade the site's `@genoacms/sdk` before an author uses the type.

- [#51](https://github.com/GenoaCMS/genoacms/pull/51) [`bd77215`](https://github.com/GenoaCMS/genoacms/commit/bd772155b483a57534148873b3ee1bb31e39e741) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Breaking: every component attribute now carries a qualifying prop name in `attribute.name`, enforced on save (non-empty) and publish (required) for both prebuilt and dynamic components, and required on MCP `update_component` (RFC-0066). The TypeScript language adapter names dynamic component parameters directly from `attribute.name` instead of deriving identifiers from `schema.title`, and removes `identifierFor`. In the SDK, `resolvePage` discriminates `ResolvedNode` by `type` with prebuilt `values` keyed by prop name via `attributeProps`, and `renderPage`/`renderResolved` invoke prebuilt components with a single named props object while dynamic components stay positional.

### Patch Changes

- Updated dependencies [[`adf7f70`](https://github.com/GenoaCMS/genoacms/commit/adf7f704bd01e82890e4218326dfc0c6f9780655), [`bd77215`](https://github.com/GenoaCMS/genoacms/commit/bd772155b483a57534148873b3ee1bb31e39e741), [`adf7f70`](https://github.com/GenoaCMS/genoacms/commit/adf7f704bd01e82890e4218326dfc0c6f9780655)]:
  - @genoacms/internal@0.4.0
  - @genoacms/contracts@0.4.1

## 0.2.0

### Minor Changes

- [#43](https://github.com/GenoaCMS/genoacms/pull/43) [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Components and pages keep their invariants (RFC-0059). A header whose attribute keys and order disagree is refused, building a page refuses a slot with fewer components than its `minItems`, and deleting a component or a page that another draft page uses is refused. Number attributes accept decimals, and `multipleOf: 0` is refused.

  Breaking: the `richText` attribute type is removed. It had no page editor and always built to an empty string; remove it from component headers before upgrading.

### Patch Changes

- Updated dependencies [[`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee), [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee), [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee), [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee), [`2fe1129`](https://github.com/GenoaCMS/genoacms/commit/2fe1129e578b6ba2548deba11cc1b10bcff85cee)]:
  - @genoacms/contracts@0.4.0
  - @genoacms/internal@0.3.0

## 0.1.5

### Patch Changes

- Updated dependencies [[`ab0f382`](https://github.com/GenoaCMS/genoacms/commit/ab0f382117c3451173bbb43a37cd8d501b3e6409), [`260cf68`](https://github.com/GenoaCMS/genoacms/commit/260cf6815bba942244d7a0bd2a0ec461ff75e082)]:
  - @genoacms/contracts@0.3.0

## 0.1.4

### Patch Changes

- Updated dependencies [[`71a947c`](https://github.com/GenoaCMS/genoacms/commit/71a947c32e019353da45514c80a1ecae813fe50a)]:
  - @genoacms/contracts@0.2.0

## 0.1.3

### Patch Changes

- Updated dependencies [[`eeabe19`](https://github.com/GenoaCMS/genoacms/commit/eeabe19499974018fc510f84da7e18a7b6b79cf1), [`9b97ef1`](https://github.com/GenoaCMS/genoacms/commit/9b97ef12e59d47c8a043996a4966d91e3f271b3e)]:
  - @genoacms/contracts@0.1.0

## 0.1.2

### Patch Changes

- Updated dependencies [[`813d2b5`](https://github.com/GenoaCMS/genoacms/commit/813d2b5ec6841e155cd697e45dccdb42e7f9c3d0)]:
  - @genoacms/contracts@0.0.3

## 0.1.1

### Patch Changes

- Updated dependencies [[`f85e6ae`](https://github.com/GenoaCMS/genoacms/commit/f85e6ae53a0f23e2cd77291b4527cd1b753138f8)]:
  - @genoacms/contracts@0.0.2
