---
'@genoacms/language-adapter-ts': minor
---

**Breaking.** A component in TypeScript for the web may use only its parameters, what it declares itself, and a list of browser and language names, such as `Math`, `Intl`, `setTimeout` or `HTMLInputElement`. The list is in the guide "Adding a language".

Refused now: any other name, such as `self`, `location`, `Reflect` or a misspelled one, also when `declare` or `{ self }` hid it. Reading `ownerDocument` or `defaultView`. Changing a built-in such as `Array.prototype`. For every platform, reading `constructor`, `__proto__` or `Object.setPrototypeOf` from a pattern, and changing a parameter by `++`, `delete`, a pattern or `Object.assign`.

Accepted now: a function of your own may change what it is given, `Object.defineProperty` may change a prototype of your own class, and an attribute named `require` can be called.

Published components keep running. The rules are asked when a component is published the next time.
