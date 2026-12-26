---
'@genoacms/core': minor
'@genoacms/config': minor
---

A component written in the CMS can be created in any language the instance has configured. With several languages, the register dialog asks for one, and the agent tool `create_component` takes a `language` argument. The code editor shows the component's language. With one language nothing changes.

An agent or a script that creates dynamic components without a language is refused once a second language is configured. The refusal lists the names to choose from.

For code that uses `@genoacms/config/host`: the host has `languages`, and `languageNotConfigured` is exported.
