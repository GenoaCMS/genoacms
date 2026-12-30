# @genoacms/language-adapter-liquid

## 0.1.0

### Minor Changes

- [#83](https://github.com/GenoaCMS/genoacms/pull/83) [`7584051`](https://github.com/GenoaCMS/genoacms/commit/7584051ceecf36516e29d343a2a00bef9ed340ac) Thanks [@Hejtmus](https://github.com/Hejtmus)! - A dynamic component has targets: one body for each platform it is written for, all published together.

  Breaking: publish every dynamic component again and build every composition again, because the SDK refuses a publication made before. A language adapter declares `platforms` in its descriptor, takes a `platform` in every method and answers `platformBound`. The agent tool `save_component_source` takes `target`. A body saved while its component is being published is no longer lost.

- [#81](https://github.com/GenoaCMS/genoacms/pull/81) [`a9c61c0`](https://github.com/GenoaCMS/genoacms/commit/a9c61c098c60bd10f5b52a9cbf879c1bb3ba143f) Thanks [@Hejtmus](https://github.com/Hejtmus)! - Components can be written as Liquid templates. The new package `@genoacms/language-adapter-liquid`
  compiles a template into a JavaScript module when the component is published, so a site needs no
  change. A misspelled variable, an unclosed element or a script address is refused when publishing.
  To use it, add the adapter to `languages.providers` in your config. The code editor colours Liquid.

### Patch Changes

- Updated dependencies [[`b3cddaf`](https://github.com/GenoaCMS/genoacms/commit/b3cddaf9928401ee7fa3c3b6b58985090dbca6b2), [`7584051`](https://github.com/GenoaCMS/genoacms/commit/7584051ceecf36516e29d343a2a00bef9ed340ac), [`ea57a18`](https://github.com/GenoaCMS/genoacms/commit/ea57a18cf4985809e64ba217077608a6f9fa1398), [`556abbd`](https://github.com/GenoaCMS/genoacms/commit/556abbd315a77339ab474707bd5be1db5e712729), [`ec9203e`](https://github.com/GenoaCMS/genoacms/commit/ec9203e537bbd864ab497de6cbd399cc63229721), [`9b9854d`](https://github.com/GenoaCMS/genoacms/commit/9b9854dc4747ec34ef0f36ebce8283851edf8621)]:
  - @genoacms/contracts@0.5.0
  - @genoacms/internal@0.5.0
