# `@genoacms/language-adapter-liquid`

The Liquid implementation of GenoaCMS's `LanguageAdapter`. A component is written as a template:
HTML with values and simple logic in it, and no JavaScript. The adapter checks the template and
compiles it into a JavaScript module when the component is published. A site needs nothing new to
show it.

```ts
import { languageProvider } from '@genoacms/config'
import type {} from '@genoacms/language-adapter-liquid'

export const languages = {
  providers: [
    languageProvider('@genoacms/language-adapter-liquid', {})
  ]
}
```

It takes no option, and compiles for `web-esmodule` only. It can stand beside
[`@genoacms/language-adapter-ts`](https://github.com/GenoaCMS/genoacms/tree/main/packages/language-adapter-ts#readme) in the same list.

It is not Shopify's Liquid. It has no `render` or `include`, and only its own tags and filters. The
guide at [genoacms.js.org/guide/liquid](https://genoacms.js.org/guide/liquid/) lists them.
