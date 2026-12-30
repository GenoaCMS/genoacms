---
type: background
---

# Liquid language adapter: background

Why [`language-adapter-liquid.md`](language-adapter-liquid.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-1

**A template is translated to JavaScript when it is published, never interpreted by the consumer (ADAPTER-2).**
*Why:* the consumer needs nothing new. The module has the shape SDK.RENDER-2 already runs, and what is signed is the
code that runs. An interpreter would be downloaded by every visitor, and it writes a string of HTML, which
would then need a sanitizer of its own.
*Cost:* the language is the part of Liquid specified here. A template that relies on more of it is refused.

### D-2

**A package of its own, which depends on no other language adapter (ADAPTER-2, ADAPTER-5).**
*Why:* adapters stay independent: an instance installs only the languages it uses, and a change of the TypeScript
adapter cannot change what a template compiles to. A first proposal translated templates to TypeScript and handed
them to that adapter, and the author declined it (U-1).
*Cost:* the adapter counts fuel and allocation itself. It charges its own few helpers, so it does not inherit the
shapes the TypeScript adapter misses (COMPONENTS.F-23).

### D-3

**A template builds nodes, never a string of HTML (TEMPLATE-2, OUTPUT-1, OUTPUT-5).**

```js
const h1 = dom.element('h1')            // <h1>{{ title }}</h1>
h1.append(dom.text(title))              // a title of "<img onerror=…>" is shown as those characters
```

*Why:* a value cannot become markup, so no author has to remember to escape one. That is why there is no `escape`
filter, and no way to switch it off.
*Cost:* elements have to be whole in each branch, which a template that joins strings does not need. The SDK's
facade makes HTML elements only, so inline `svg` is refused rather than built as something no browser draws. A template with
several elements at its top returns a fragment, which carries no mark, so the preview cannot select it by a
click (SDK.RENDER-1).

### D-4

**Only a `markdown` attribute is output as formatted HTML (OUTPUT-2).**
*Why:* its value is already HTML when it reaches the component, and the CMS sanitized it. Shown as text, it would
print its tags. The attribute's type says so, and the author does not have to.
*Cost:* the same name means formatted text in one place and plain text in others. HTML from any other source cannot be shown. The facade
parses no HTML, so the module sets it on an inert element the facade made, and takes out the refused elements itself,
because a composition built before RFC-0091 may still hold a `style` (COMPONENTS.F-51).

### D-5

**A template cannot run a script; TypeScript is for that (OUTPUT-4).**
*Why:* a link's address is written by a content editor, who may not write code. Without the check, a `javascript:`
address on a page would run for every visitor. The TypeScript adapter leaves handlers open by decision (SDK.D-17), for authors who
need them.
*Cost:* a template has no click handlers. An address that is refused while rendering leaves a link that does nothing, and says nothing.

### D-6

**Children come through slots, and no template names another component (TEMPLATE-1, OUTPUT-1).**
*Why:* a slot already places any component in another, of any language, and the composition pins the version of each. With
`render`, a component would depend on another one's version, and deleting or publishing the child would have to
take that into account.
*Cost:* a child that is always the same has to be added on every composition.

### D-7

**A mistake is refused when publishing, not printed as nothing (ADAPTER-4, TEMPLATE-3).**
*Why:* the attributes are known, so a misspelled name is certain to be a mistake. Liquid itself prints nothing for
one, and the author finds out from the page.
*Cost:* only names are checked. A misspelled member of a document or of `passthrough` still gives nil, because
nothing says what they hold.

### D-8

**A date is written as it stands, never in the visitor's time zone (FILTER-6).**
*Why:* `2026-12-25T23:30Z` is another day in another zone, so one page would show two dates. Names of months in the
visitor's language would mix languages on a page.
*Cost:* `now` is in UTC, so around midnight it can be another day than the visitor's. Names of months and days are English, so another
language needs numbers.

### D-9

**Shopify's parser reads the template (TEMPLATE-2).** `@shopify/liquid-html-parser`, MIT.
*Why:* it reads Liquid and HTML as one tree, so that a branch around an attribute and an element left open in a branch are
both seen. `liquidjs`, the common alternative, takes HTML as plain text.
*Cost:* it accepts more than this document does (S-1, S-3), so the adapter checks its tree and refuses the rest.

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-1 | 2026-12-25: templates are compiled to JavaScript that the consumer runs, by a package of its own. Adapters are not mixed. | D-1, D-2 |
| U-2 | 2026-12-25: a `markdown` attribute is output as its formatted HTML, and nothing else is. | D-4 |
| U-3 | 2026-12-25: `on…` attributes and script addresses are refused. Whoever needs more uses the TypeScript adapter. | D-5 |
| U-4 | 2026-12-25: no `render`, since slots place children. | D-6 |
| U-5 | 2026-12-25: `date` is included, written as it stands. | D-8 |
| U-6 | 2026-12-25: it is for new components. It has no link to Shopify's themes. | the Overview |
| U-7 | 2026-12-26: `case`, `date`, `where`, `sort` and `map` stay in the first version. | TEMPLATE, FILTER |
| U-8 | 2026-12-26: our own deployment gets the adapter with its first version. | ADAPTER-1 |

## Verification

- **S-1, the parser, 2026-12-25.** By experiment, `@shopify/liquid-html-parser` 2.13.0 on Node.js, with 42 small
  templates. It refuses an unclosed or stray element and an unclosed tag, with line and column. It reads `if` and `case` around attributes
  and inside values. It accepts these without an error: an element opened in one branch and closed in another, an unknown
  tag, an invalid expression, which it leaves as text, and a computed element name. It drops the white space at both ends of a text, also inside
  `pre`, so the adapter takes texts from the template by their position.
- **S-2, an independent check of the draft, 2026-12-25.** Another model read the document against the contracts it names. It found
  ways past the ceilings (long texts in a loop, lists that hold themselves, a range without a lower limit), attribute names in capitals that escaped
  OUTPUT-4, `style` in formatted text, and values two implementers would have read differently. The statements were corrected.
- **S-3, the parser again, 2026-12-26.** By experiment, with the same version and about 90 more templates, for RFC-0093. It also accepts without an
  error: `<div/>`, a comment without an end, a front matter, characters it drops from a tag (`<a =x>`), a second `else`, an `elsif` after
  it, text before the first `when`, and a comparison in an output. It leaves `limit: 2 reversed` as text. 3000 nested elements overflow its stack.
  TEMPLATE-1, TEMPLATE-2, TEMPLATE-3, VALUE-3 and VALUE-4 now say what becomes of each.
- **S-4, an independent check of RFC-0092 and RFC-0093, 2026-12-26.** Another model read both drafts and ran the parser. It found that `sort` cost
  less than it did, and two dozen places where two implementers would have differed. The statements were corrected. In Chromium, an address set
  from a value is not decoded, so `&#106;avascript:` runs nothing there.
- **S-5, independent checks of the code, 2026-12-26.** Another model tried to break each part before it was committed: reading and checking, the module, the
  filters, and what core, the SDK and the guide make of them. It found no way to run a script. It found texts made before they were counted, script addresses put together
  over `break` and `continue` that were not refused, harmless ones that were, and cases the statements left open. All are fixed, with tests. Random
  templates, about 19 000 renders a time, ended in nothing but a page or a spent ceiling. These checks do not replace the falsification audit, which is due.
