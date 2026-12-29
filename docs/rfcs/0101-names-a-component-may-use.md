---
type: rfc
number: 101
title: Names a component may use
status: auditing
commits: [5e6121de, 0a93c15a]
audit: []
depends: [98]
architecture: [architecture/components/publication.md, architecture/components/catalog.md, architecture/wasm.md]
changes: [COMPONENTS.CODE-11 added, COMPONENTS.CODE-12 added, WASM.SOURCE-2 editorial]
written-against: 150231da
commit-subject: "feat!: a component for the web uses only names from a list (RFC-0101)"
---

# RFC-0101: Names a component may use

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

A component in TypeScript for the web may use only browser and language names from one list. Until now the adapter refused names one by one, and missed many that lead
to the same place. This closes finding COMPONENTS.F-56.

```ts
return String(window.location.href)   // refused before, and now
return String(self.location.href)     // published before, refused now
return String(Math.max(size, 1))      // Math is on the list
```

A few ways around the rules are closed with it:

```ts
declare const window: any             // leaves nothing in the build, and hid the name from the rule
return { window }                     // was not seen as a use
passthrough.count++                   // changes what the component was given
Array.prototype.map = other           // changes what every script of the page uses
Array = other                         // the same
const { constructor } = () => 0       // leads to Function
node.ownerDocument                    // leads from a node to the page
```

And one mistake of the rules goes: a body's own functions may change what they are given.

```ts
const add = (list: number[], n: number) => { list.push(n); return list }   // refused before, fine now
```

## Specification

The full text of COMPONENTS.CODE-11 (names a component for the web may use) and COMPONENTS.CODE-12 (what a component may not reach or change) is in the architecture
document. Both are new. WASM.SOURCE-2 (what a body for `wasm` may use) only says that the list is for the web alone.

### Decisions

| Decision | Reason | Cost |
| :-- | :-- | :-- |
| A list of allowed names, not of refused ones | A browser adds names all the time, and nobody adds them to a list of refused ones | A useful name that is missing needs a release of the adapter |
| `Reflect` and `Proxy` are not on it | A component hardly needs them, and `Reflect.get` reads a member without writing its name | A component that uses one has to be changed |
| A misspelled name is refused too | The author learns of it when publishing, and no visitor meets it | None |
| Names put together at run time stay possible (COMPONENTS.D-52) | Refusing them would refuse every `list[key]` | The permission to write such a component means trusting the person with the page |
| `SAST-11` looks at the parameters of the component alone | A helper that fills a list, or a callback of `reduce`, was refused for changing its own value | A helper can change `passthrough` when the body gives it to it. The rules follow no value anyway |
| For `wasm` there is no list | A module imports nothing, and its compiler refuses a name it does not know | Two platforms, two answers for the same name |

### What an author sees

| The body holds | Answer when publishing |
| :-- | :-- |
| `self.location` | `` `self` is not declared here, and is not a name a component may use. A component gets everything else as a parameter. `` |
| `heding`, with an attribute `heading` | the same, for `heding` |
| `fetch(url)` | as before: the data bridge is the way |
| `const e: HTMLElement = …`, `interface Window { … }` | nothing, a type does not run |

A published component keeps running. The list is asked when a component is published the next time.

## Non-goals

- A sandbox. Whoever needs that a component cannot reach the page writes it in Liquid.
- A list each instance can extend.
- Stating the other security rules, `SAST-07` to `SAST-10`, which stay as they are.
- The routes from a placed node to the page that have ordinary names, such as `parentElement` (COMPONENTS.F-24).

## Critique

**Pros**
- One short table says what a component may use, and an author can read it.
- Misspelled names are found before a visitor meets them.
- The four live demo components use only names from the list.

**Cons & trade-offs**
- A component that uses another name cannot be published again until it is changed, even when the use was harmless.
- `ownerDocument`, `defaultView` and `constructor` are refused on any object: an option of the component's own named `defaultView`, and `error.constructor.name`, too.
- The list has to be kept: a new part of the language stays unavailable until somebody adds it.

**Blindspots & missed edge cases**
- A component on a page can still find the window through a browser event: `event.view` is the window itself. The name is too ordinary to refuse.
- `console` and `performance` belong to the whole page. A component can write to the first, and read from the second when other parts of the page loaded.
- `Blob` with `URL.createObjectURL` makes an address on the site itself. A page a component puts there runs with the rights of the site, once a visitor opens it.
- `Object.freeze(Array.prototype)` is not refused, though every script of the page meets it. Nobody writes it by mistake.
- `setTimeout` with a text is refused only when the text is written out. With a variable it still runs text as code.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

**The names.** `sast/names.ts` holds the list of COMPONENTS.CODE-11 as data: a set of names, and the pattern `/^(HTML|SVG)[A-Z][A-Za-z]*Element$/`. `isAllowedName(name)` answers for both.

**A use of a name.** `sast/nodes.ts` gets `freeNames(sourceFile)`: each identifier that is a value, and that nothing in the body declares.

| Identifier | Counted |
| :-- | :-- |
| in a type: an annotation, a type argument, `implements`, `interface`, `type`, `typeof x` as a type | no |
| the expression in the `extends` of a class, without its type arguments | yes. For ts-morph it stands in a type node, so it needs its own case |
| `target` of `new.target`, `meta` of `import.meta` | no |
| the short form in an object, `{ window }` | yes, and the symbol to ask is the value's: `getShorthandAssignmentValueSymbol` of the compiler's own type checker |
| the name of a member: of an object, a class, an enum, an access, or a pattern's `{ name: other }` | no |
| a label, and the name after `break` or `continue` | no |

- A declaration counts only when it leaves something in the build. `declare`, a function without a body, an `interface`, a `type` and an `import type` leave nothing. `resolvesLocally` checks this, so every rule that uses it gains the same.
- A name is compared and reported as it reads, so `\u0073elf` is `self`.
- The other rules find a name the same way, on both platforms: `{ eval }` and `declare const eval` do not hide it.
- The parameters of the signature are declarations, so `dom`, `bridge` and `passthrough` need no entry in the list.

**Which rule answers.** `SAST-01` keeps `eval` and `Function`, `SAST-05` the names of the network, `SAST-04` and `SAST-06` the name `require`. `SAST-02` answers for the rest.

- For `web-esmodule` that is every free name that `isAllowedName` refuses and no other rule answers for. For `wasm` it is the names it refuses today.
- So `scanAssembled` gets the platform, and each rule gets it in one context object beside the shape and the origins.
- The platform is the resolved one: `index.ts` takes a request without a platform for `web-esmodule`, and the rule must do the same.
- A call of `require` is looked for in the assembled source, no longer in the bare body. So an attribute may be named `require`. `import`, `export` and `import()` stay with the bare body.
- The function the adapter declares around the body, `component`, is no declaration of the body, so its name is refused.
- `compileBundle` refuses a call of `require` as before, so it asks for that in the assembled source too.
- `require` that is only mentioned is a name like any other, `SAST-02`.
- `wasm` keeps today's names and today's message.
- The parameters the adapter adds for itself stay declared: `__genoaNet` is emptied before the body runs, and a name of the guards that the body takes gets a suffix.
- `arguments` stays refused: for the web with the new message, for `wasm` with today's.
- The check of `document.cookie` goes: `document` is refused already.

**Reading a member.** `readsOf(sourceFile, name)` in `sast/nodes.ts` finds each of these. A constructor of a class is a declaration, not a read, and a type reads nothing.

- `a.b`, `a['b']`, `` a[`b`] ``, and each with `?.`
- `{ b }`, `{ b: c }`, `{ 'b': c }`, `{ ['b']: c }` and `` { [`b`]: c } ``, in the pattern of a declaration, a parameter, a `catch`, a `for` or an assignment

A read is reported where the access starts, `a` in `a.b`, or where the element of the pattern starts. A default of a parameter is what its pattern reads: `({ setPrototypeOf } = Object) => …`.

`SAST-03` uses it for `constructor` and `__proto__`, and for `setPrototypeOf` when it is read of the `Object` nothing declares. `SAST-02` uses it for `ownerDocument` and `defaultView`.

**Changing a member.** `changesIn(sourceFile)` in `sast/nodes.ts` finds each member access, and each name, that is changed:

- the left side of an assignment operator, and each target inside a pattern there
- the head of `for … of` and `for … in`, also a pattern in it
- the operand of `++`, `--` and `delete`
- the object a method that changes an array is called on, `a.push()` and `a['push']()`
- the first argument of `Object.assign`, `Object.defineProperty` and `Object.defineProperties`, when nothing declares `Object`. Here the name itself counts too, as in `Object.assign(Math, …)`

`SAST-11` takes those that start at a parameter of the entry function, `SAST-03` those that start at an allowed name nothing declares.
A parameter that is set again, `cards = []`, changes nothing that was given, so `SAST-11` leaves it alone. Parentheses, `as`, `<T>a`, `satisfies`, `!` and the last part of `(0, a)` are looked through, everywhere in the chain, and around
the method that is called: `(a.push as any)(1)`. The functions of `Object` are found as `Object.assign`, `Object['assign']`,
`` Object[`assign`] ``, each with `?.`, and with `Object` looked through the same way, also for `setPrototypeOf`. One taken from a pattern is not followed. `a.push.call(a, 1)` is not followed.
Of `a ? b : c`, `b || c`, `b && c` and `b ?? c` each side counts, so `(passthrough.list ?? []).push(1)` is refused. The text given to `setTimeout` is looked at the same way.

**The binding.** `sast/binding.ts` says the new intent for each rule, and spells the list from `names.ts`. The evidence corpus gets the new cases, and the entry `ownerDocument-of-a-node-it-holds` is refused now.

**Docs.** `guide/consumer`, "What this does not protect you from": the analysis is a list of allowed names for the web, what it cannot see, and Liquid as the choice for whoever needs more. `guide/language-adapters` gets "Names a component may use", with the list.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/language-adapter-ts/src/sast/names.ts` | New: the list |
| `packages/language-adapter-ts/src/sast/nodes.ts`, `scan.ts`, `binding.ts` | `freeNames`, `readsOf`, `changesIn`; the platform; the binding |
| `packages/language-adapter-ts/src/sast/rules/dynamicExecution.ts`, `moduleIsolation.ts`, `resourceUse.ts`, `declaredBounds.ts` | The rules, and the context object |
| `packages/language-adapter-ts/src/sast/binding.test.ts` | `SAST-02` is spelled from the list |
| `docs/architecture/components/catalog.md` | COMPONENTS.F-24 says what is left |
| `packages/language-adapter-ts/src/index.ts`, `src/wasm/compile.ts` | The platform for `scanAssembled`. Compiling asks for a call of `require` in the assembled source |
| `packages/language-adapter-ts/evidence/corpus.ts` | The new cases |
| `packages/sdk/src/execute/attacks.test.ts` | Its text says what the ruleset is now. No assertion changes |
| `packages/docs/src/routes/guide/consumer/+page.md`, `guide/language-adapters/+page.md` | The guides |
| `.changeset/allowed-names.md` | `minor` for `@genoacms/language-adapter-ts` |
| The test files below | The tests |

## Tests

### `packages/language-adapter-ts/src/sast/names.test.ts` (unit)

All through `analyze` of the adapter, for `web-esmodule` unless a row says otherwise.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.CODE-11: each name of the list can be used: $name` | Every name of the statement, written out in the test, and `HTMLInputElement`, `SVGPathElement` | A body returns `String(<name>)` | No diagnostic at all |
| `COMPONENTS.CODE-11: any other name is refused: $name` | The names below, and a misspelled one | The same | `SAST-02`, `fatal`, the exact message, line and column |
| `COMPONENTS.CODE-11: the names other rules answer for: $name` | Each name of the first two rows, `require` called with a text, and only mentioned | The same | Only the rules of the row, with the exact message. `SAST-02` for the mention |
| `COMPONENTS.CODE-11: no rule is misled by it: $name` | `eval` and `fetch`, and `window` for `wasm`, each declared with `declare` and in the short form | `analyze` | The rule of the name |
| `COMPONENTS.CODE-11: compiling accepts a parameter named require` | An attribute `require`, called | `compileBundle` for the web | A build, no diagnostic |
| `COMPONENTS.CODE-11: a use is found wherever it stands: $name` | The places below, each with `self` | `analyze` | One `SAST-02` at the place |
| `COMPONENTS.CODE-11: what is no use is left alone: $name` | Each uncounted row of the table above, with the name `self`, also `extends Array<self>`, and `new.target` | `analyze` | No diagnostic |
| `COMPONENTS.CODE-11: a declaration that leaves nothing declares nothing: $name` | `declare const`, `declare function`, `declare class`, `declare enum`, a function without a body, an `interface`, a `type`, each of the name `self` and then used | `analyze` | One `SAST-02`, at the use |
| `COMPONENTS.CODE-11: what the body declares is its own: $name` | `const`, `let`, `var`, a function, a class, an enum, a parameter, a `catch` variable, a loop variable, a name from a pattern, each `self` | It is used in its scope, and in another test outside it | No diagnostic, then `SAST-02` |
| `COMPONENTS.CODE-11: compiling refuses a call of require too: %s` | `require("os")` | `compileBundle`, for the web and for `wasm` | `SAST-04` and `SAST-06`, and no build |
| `COMPONENTS.CODE-11: the parameters need no entry` | An attribute of each type, one named `require` and called, `dom`, `bridge`, `passthrough` | Each is used | No diagnostic |
| `COMPONENTS.CODE-11: each use is reported` | `self` twice on two lines | `analyze` | Two diagnostics, two lines |
| `COMPONENTS.CODE-11: the demo components can be published: $name` | The four bodies of the demo site with their attributes | `analyze` | No fatal diagnostic |
| `COMPONENTS.CODE-11, WASM.SOURCE-2: the list is not for wasm` | Bodies for `wasm` that use `i32` and `U32`, and each name WASM.SOURCE-2 says is refused | `analyze` for `wasm` | No diagnostic, then the rule of the name |
| `COMPONENTS.CODE-11: a request without a platform` | `self`, and no `platform` | `analyze` | `SAST-02` |

The places: `{ self }`, `extends self`, `extends self.Foo`, a default in a pattern, a decorator, a tagged template. Also `typeof self` as a value, a computed key, a static block, `\u0073elf`,
and a function below the `return`. Last, a default in front of a `var` of the same name, `(a = self) => { var self }`.
A link in a comment is no use.

The refused names: `self`, `top`, `parent`, `frames`, `opener`, `location`, `history`, `sessionStorage`, `indexedDB`, `caches`, `cookieStore`, `postMessage`, `open`, `alert`,
`customElements`, `WebAssembly`, `Reflect`, `Proxy`, `Audio`, `arguments`, `window`, `document`, `HTMLelement`, `SVGelement`, `HTMLFoo`, `HTMLInputElementExtra`, `HTML1Element`,
`HTMLaElement`, `HTMLA1Element`, `HTMLA_Element`, `MyHTMLInputElement`.

### `packages/language-adapter-ts/src/sast/reach.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.CODE-12: a member that leads out cannot be read: $name` | Each of the four members, and `setPrototypeOf` of `Object`, read in each way the implementation lists | `analyze` | Its rule, `fatal`, at the place |
| `COMPONENTS.CODE-12: a call is reported once: $name` | `Object.setPrototypeOf({}, null)`, and `Object.defineProperty` of a prototype | `analyze` | One `SAST-03` |
| `COMPONENTS.CODE-12: a declaration that leaves nothing hides no Object` | `declare const Object`, then `Object.assign(Math, {})` | `analyze` | `SAST-03` |
| `COMPONENTS.CODE-12: what only looks like it: $name` | A class with a `constructor`, the text `'constructor'`, a variable named `ownerDocument`, an object written with such a member, a type with one, `setPrototypeOf` of a value of its own | `analyze` | No diagnostic |
| `COMPONENTS.CODE-12: what was given cannot be changed: $name` | A member of `passthrough` and of a slot, in each way the implementation lists, also behind each thing that is looked through | `analyze` | `SAST-11` |
| `COMPONENTS.CODE-12: what every script shares cannot be changed: $name` | `Array.prototype.map`, `Math.random` and `HTMLDivElement.prototype.remove` changed in the same ways, and `Math` given to the three functions of `Object` | `analyze` | `SAST-03` |
| `COMPONENTS.CODE-12: what every script shares cannot be replaced: $name` | `Array`, `Math` and `String` set in each way of changing, `Array.prototype.push(1)` | `analyze` | `SAST-03` |
| `COMPONENTS.CODE-12: a choice hides nothing: $name` | A given value, a built-in, `Object` and `setTimeout`, each behind a comma or as one side of a choice | `analyze` | The rule of the case |
| `COMPONENTS.CODE-12: its own names can be set again: $name` | `cards = []`, a variable named `Array`, a method on what `Object.keys` returned | `analyze` | No diagnostic |
| `COMPONENTS.CODE-12: its own values can be changed: $name` | An object, an array and a counter of the body, a parameter of its own helper and of a callback, a variable of its own named `Math`, and one named `Object` | Each way of changing | No diagnostic |
| `COMPONENTS.CODE-12: comparing changes nothing: $name` | The eight comparisons on a member of `passthrough` | `analyze` | No diagnostic |
| `COMPONENTS.CODE-12: the rules hold for wasm` | One body for each row of the statement, in the language of `wasm` | `analyze` for `wasm` | The rule of the row |
| `COMPONENTS.CODE-12: no value is followed: $name` | The three bodies the statement names | `analyze` | No diagnostic, as the statement says |

In `packages/language-adapter-ts/src/sast/rules/dynamicExecution.test.ts`, three cases that read `ownerDocument` were accepted. They move to the refused ones, and the one with `children` gets a shape that has such a slot. Cases of other rules that use a name outside the list only in passing get one of the list.

## Steps

1. Baseline: the tests of `language-adapter-ts` and `sdk`, and `node docs/tools/check-docs.mjs docs`.
2. Tests: the tests above, marked as expected failures where they fail today, by another agent than the implementer.
3. `names.ts`, then `nodes.ts`, then the rules, then the binding and the corpus. The markers go, and no assertion changes.
4. The guides and the changeset.
5. Documents: both statements become current with their tests, COMPONENTS.F-56 is closed, COMPONENTS.F-24 says what is left of it. This RFC is `auditing`.

## Verification

```bash
pnpm --filter @genoacms/language-adapter-ts run test
pnpm --filter @genoacms/sdk run test          # its attack tests compile with the adapter
pnpm --filter @genoacms/core run test
pnpm run lint
node docs/tools/check-docs.mjs docs           # 0 error(s)
```

A falsification audit of the statements is due (WORKFLOW §6.3). It is deferred with the others.
