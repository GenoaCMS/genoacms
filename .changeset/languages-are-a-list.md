---
'@genoacms/contracts': minor
'@genoacms/config': minor
'@genoacms/core': minor
'@genoacms/cli': minor
'@genoacms/language-adapter-ts': minor
---

`languages.providers` is now a list, and each language adapter declares which language it is for. A config of the old form does not load any more: change it.

```ts
// before
export const languages = {
  providers: { typescript: languageProvider('@genoacms/language-adapter-ts', { target: 'es2020' }) }
}

// after
export const languages = {
  providers: [languageProvider('@genoacms/language-adapter-ts', { target: 'es2020' })]
}
```

For language adapters: the descriptor needs `language`, such as `'typescript'`. Update the adapter together with `@genoacms/config`.
