---
'@genoacms/language-adapter-liquid': minor
'@genoacms/core': minor
---

Components can be written as Liquid templates. The new package `@genoacms/language-adapter-liquid`
compiles a template into a JavaScript module when the component is published, so a site needs no
change. A misspelled variable, an unclosed element or a script address is refused when publishing.
To use it, add the adapter to `languages.providers` in your config. The code editor colours Liquid.
