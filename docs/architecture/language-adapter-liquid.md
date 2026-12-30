---
type: architecture
title: Liquid language adapter
namespace: LIQUID
codes: [ADAPTER, TEMPLATE, VALUE, OUTPUT, FILTER]
verified: 7584051c
---

# Liquid language adapter

## Overview

With this adapter, a dynamic component is written as a **template** in Liquid: HTML with values and simple
logic in it, and no JavaScript.

```liquid
<section class="hero {% if dark %}hero--dark{% endif %}">
  <h1>{{ title | upcase }}</h1>
  {{ intro }}
  <ul>
    {% for card in cards %}<li>{{ card }}</li>{% else %}<li>Nothing yet</li>{% endfor %}
  </ul>
</section>
```

`@genoacms/language-adapter-liquid` translates the template into a JavaScript module when the component is
published. The module is signed like any other, and the consumer runs it. No Liquid reaches the browser.

```mermaid
flowchart LR
  author[Author] -->|template| publish[Publishing]
  subgraph adapter [Liquid language adapter]
    parse["Parse Liquid and HTML<br/>as one tree (TEMPLATE)"] --> check["Check names, tags,<br/>filters, attributes"]
    check --> emit["Write the module<br/>(ADAPTER-2)"]
  end
  publish -->|body, attributes, ceilings| parse
  check -.->|"diagnostics, with their line"| publish
  emit -->|JavaScript| publish
  publish -->|signed publication| consumer["Consumer: the SDK runs it"]
  click publish "components/publication.md"
  click consumer "sdk.md"
```

A template shows values. It has no event handlers, no requests and no scripts: a component that needs one is
written in TypeScript. It is for new components, and does not aim to run templates written for Shopify.

Out of scope, and specified elsewhere: publishing, and the signature shown above a body
([`components/publication.md`](components/publication.md) COMPONENTS.CODE-3, COMPONENTS.PUBLICATION-3); choosing
a component's language (COMPONENTS.CODE-6); running a module and its DOM facade ([`sdk.md`](sdk.md)
SDK.RENDER-2); the ceilings ([`signing.md`](signing.md) SIGNING.POLICY-1).

### Use cases

```mermaid
flowchart LR
  author[Author]
  site[Consuming site]
  subgraph liquid [Liquid language adapter]
    J-1([Write a component as a template])
  end
  author --- J-1
  J-1 --- site
```

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| J-1 | Write a component as a template | Author, Consuming site | |

### Open findings

None.

## Specification

### The adapter

#### LIQUID.ADAPTER-1 · Configuring it

```ts
import { languageProvider } from '@genoacms/config'

export const languages = {
  providers: [
    languageProvider('@genoacms/language-adapter-liquid', {})
  ]
}
```

The adapter declares the `language` `liquid` (`contracts/adapter-model.md` CONTRACT.ADAPTER-1), and `platforms: ['web-esmodule']`. It takes no option: one that is
given is refused with `unknown option '<key>'`.

- Test: `packages/language-adapter-liquid/src/descriptor.test.ts`
- Level: unit

#### LIQUID.ADAPTER-2 · The module

Compiling a template without a fatal diagnostic gives one ES module of ECMAScript 2020. It imports nothing. Its
default export is a function that SDK.RENDER-2 can call: the attributes' values in `attributeOrder`, the
request function and the empty place after it, which it ignores, the DOM facade, and `passthrough`. It
returns the node OUTPUT-5 describes, built with the facade.

The same template, attributes and ceilings give the same bytes with the same version of the adapter. Compiling for
another platform gives no code and the fatal diagnostic `unsupported-platform`: `The Liquid adapter compiles
for 'web-esmodule', not '<platform>'`. Every answer has `platformBound: true` (`contracts/language.md` CONTRACT.LANGUAGE-2).

- Test: `packages/language-adapter-liquid/src/module.test.ts`, `packages/language-adapter-liquid/src/properties.test.ts`, `packages/sdk/src/execute/liquid.test.ts`, `packages/core/e2e/liquid.test.ts`
- Level: unit, integration, e2e

#### LIQUID.ADAPTER-3 · The signature

`emitSignature({ shape, platform })` answers a `doc` tag that names the variables, attributes first, in `attributeOrder`:

```liquid
{% doc %}
  @param {string} title
  @param {markdown} intro
  @param {boolean} dark
  @param {nodes} cards
  @param {object} passthrough
{% enddoc %}
```

| Attribute type | Written as |
| :-- | :-- |
| `boolean`, `number`, `string`, `markdown` | itself |
| `text` | `string` |
| `link`, `storageResource` | `url[]` |
| `documentReference` | `object[]` |
| `components` | `nodes` |

A variable's name is the attribute's prop name, unchanged. A name that is empty, of invalid syntax, reserved by
COMPONENTS.CATALOG-15 or taken by an earlier attribute gets no line and the diagnostic of COMPONENTS.CODE-3. So does
a word of Liquid: `and`, `blank`, `contains`, `empty`, `false`, `forloop`, `in`, `nil`, `null`, `or`, `true`. Its
`rule` is `reserved-parameter-name`, its message `The prop name "<name>" is a reserved word in Liquid and cannot
name a variable. Choose another prop name.`

Every other name is allowed, such as `class`, `dom` and `bridge`.

- Test: `packages/language-adapter-liquid/src/signature.test.ts`
- Level: unit

#### LIQUID.ADAPTER-4 · Diagnostics

Analyzing and compiling report the diagnostics of ADAPTER-3, which have no line, and when there is none, those of
the template. These have a line and column, from 1: where the tag, element or attribute at fault starts. For
`unknown-variable`, `misplaced-child` and the rules of filters, it is where the name starts. A `syntax` diagnostic of the parser is reported alone.
Otherwise all faults are, in the order of the template. Those of `type` `language-rule` are `fatal`:

| `rule` | Reported for | `message` |
| :-- | :-- | :-- |
| `syntax` | what a statement calls `syntax`, and any other malformed Liquid or HTML | what was expected or found |
| `unsupported-tag` | a tag outside TEMPLATE-1 | `The tag "<name>" is not supported.` |
| `unknown-variable` | TEMPLATE-3 | `There is no variable "<name>" here.` |
| `reserved-variable` | TEMPLATE-3 | `"<name>" is reserved and cannot be assigned.` |
| `unknown-filter` | a filter that no statement below has | `There is no filter "<name>".` |
| `filter-arguments` | FILTER-1 | `The filter "<name>" does not take these arguments.` |
| `date-format` | FILTER-6 | `The date format "<format>" is not supported.` |
| `unsupported-element` | TEMPLATE-4 | `A template cannot build <<name>>.` |
| `refused-attribute` | OUTPUT-4 | `The attribute "<name>" is not allowed in a template.` |
| `script-url` | OUTPUT-4 | `The attribute "<name>" may not hold a script address.` |
| `misplaced-child` | OUTPUT-3 | `"<name>" holds child components, which can stand only between elements.` |

For the tags `render`, `include` and `section`, the message goes on: ` Give this component a slot, and choose its
children in the composition.`

- Test: `packages/language-adapter-liquid/src/signature.test.ts`, `packages/language-adapter-liquid/src/refusals.test.ts`, `packages/language-adapter-liquid/src/properties.test.ts`, `packages/core/e2e/liquid.test.ts`
- Level: unit, e2e

#### LIQUID.ADAPTER-5 · Ceilings

The ceilings of the compilation are in the module, and hold for one call of it:

| Ceiling | Spent by |
| :-- | :-- |
| `fuel` | 1 for each turn of a `for`, and for each item of a list that an output, a filter or a comparison reads |
| `fuel` | for `sort`, the number of items times the digits that number has in binary, instead |
| `allocation` | 1 for each element, and 1 for each item of a list a filter makes |
| `allocation` | the length of each text put in the page, or made by a filter, `capture` or attribute, and of the text a filter makes of a list it gets |
| `allocation` | the length of the HTML of each formatted text (OUTPUT-2) |
| `depth` | 1 for each list in a list that an output or a filter goes into, given back on leaving it |

Reading a text is not counted, however long it is: its `size`, a comparison, `contains`, or its plain text.

What would pass a ceiling is not made. The module throws the error COMPONENTS.PUBLICATION-3's guards are
recognized by: `name` `GuardExhausted`, with `guard` the ceiling and `limit` its value (SDK.RENDER-1). A list
that holds itself therefore ends with an error too.

- Test: `packages/language-adapter-liquid/src/ceilings.test.ts`, `packages/sdk/src/execute/liquid.test.ts`
- Level: unit, integration

#### LIQUID.ADAPTER-6 · The security rules

Of the rules every language adapter answers for (`SAST-01` to `SAST-11`), a template can break one, `SAST-07`. A
`number` attribute that is a bound of a range in a `for` needs a limit in its schema. The first bound needs `minimum`, and the
second `maximum`. Without it, the diagnostic is `fatal`, of `type` `security-rule`. Its message is `"<name>" decides how often a
loop runs, so its attribute needs a <minimum or maximum>.` `<name>` is that of the attribute, and the place that of the bound.
It is found also through `assign`. Through `capture`, or a filter, as what it gets or as an argument, it
needs both limits. Each missing limit is one diagnostic. A bound from `passthrough` is a `warning` of the same rule: `A value of passthrough decides how often a loop runs,
and nothing limits it.`

The others have nothing to refuse, because no template can express what they forbid: running text as code, reaching
the environment, importing, requesting, looping without end, or changing what it was given.

- Test: `packages/language-adapter-liquid/src/bounds.test.ts`
- Level: unit

### Templates

#### LIQUID.TEMPLATE-1 · Tags

| Tag | Does |
| :-- | :-- |
| `if`, `elsif`, `else` | the first branch whose condition is true (VALUE-3) |
| `unless`, `elsif`, `else` | as `if`, with the first condition reversed |
| `case`, `when`, `else` | every `when` equal to the value, which is read once, or else the `else`. A `when`'s values are separated by `,` or `or` |
| `for`, `else`, `break`, `continue` | VALUE-4 |
| `assign` | gives a name to a value, with filters |
| `capture` | gives a name to the text of its content, which holds no element |
| `raw` | its content as text, with `{{` and `{%` in it |
| `comment`, `doc`, `#` | nothing |

Tag names are lowercase. These are `syntax`:

- a `break` or `continue` outside a `for`, and an element inside `capture`;
- an `elsif`, `else` or `when` that is not in its tag, or stands after the `else`;
- anything but white space before the first `when`.

- Test: `packages/language-adapter-liquid/src/refusals.test.ts`, `packages/language-adapter-liquid/src/values.test.ts`
- Level: unit

#### LIQUID.TEMPLATE-2 · Whole elements

A template is HTML whose elements are all closed, except the void ones (`br`, `img`, `input` and the others HTML
names). An element that is opened in a branch or a loop is closed in it:

```liquid
{% if boxed %}<div>{% endif %}…{% if boxed %}</div>{% endif %}   refused
```

What is written is what is built: no element is added or moved, as an HTML parser would inside a `table`. `/>` ends only a
void element. Names of
elements and attributes are written out, never computed, and are read as lowercase. An element's name is a letter, then letters,
digits or `-`. An attribute's is a letter or `_`, then letters, digits, `_`, `-`, `.` or `:`. Letters are those of ASCII. HTML comments are left
out. These are `syntax`:

- a doctype, a front matter (`---`), and a comment without an end;
- a missing or stray closing tag, and one written in another case than its opening tag, such as `<p></P>`;
- any other name, and anything else in a tag, such as `<a =x>`;
- a value without quotes that a Liquid tag follows directly, such as `title=a{% if b %}c{% endif %}`;
- an expression that is not valid Liquid;
- elements, tags, conditions and lookups inside one another more than 500 deep, or too deep for the parser.

- Test: `packages/language-adapter-liquid/src/refusals.test.ts`
- Level: unit

#### LIQUID.TEMPLATE-3 · Variables

A template knows these names: each attribute's prop name, `passthrough`, every name an earlier `assign` or
`capture` gives, and inside a `for` its loop variable and `forloop`. Any other name is `unknown-variable`.

The name given by `assign`, `capture` or a `for` is an ASCII letter or `_`, then ASCII letters, digits or `_`. Any other is `syntax`.

An assigned name is known in the rest of the template, also outside the branch or loop that assigns it, and is
nil until that ran. Assigning a name again replaces its value, and an attribute's name MAY be assigned. A loop
variable hides an equal name inside its loop, where assigning that name changes the loop variable until the next turn. `passthrough` and
the words of ADAPTER-3 cannot be assigned, captured or used as a loop variable: `reserved-variable`, or `syntax` for `and`,
`contains` and `or`.

- Test: `packages/language-adapter-liquid/src/refusals.test.ts`, `packages/language-adapter-liquid/src/values.test.ts`
- Level: unit

#### LIQUID.TEMPLATE-4 · Elements a template cannot build

The elements SDK.RENDER-2 refuses are `unsupported-element`, and so are `svg`, `math` and `template`, with everything in them.

- Test: `packages/language-adapter-liquid/src/refusals.test.ts`
- Level: unit

### Values

#### LIQUID.VALUE-1 · What a variable holds

| Attribute type | Value in the template |
| :-- | :-- |
| `boolean`, `number`, `string`, `text` | the value |
| `markdown` | the formatted text: OUTPUT-2 |
| `link`, `storageResource` | a list of URLs, as text |
| `documentReference` | the list of the documents referenced, whole |
| `components` | the list of the children, rendered |

`passthrough` is the object the consumer grants (SDK.INIT-2). Nothing a template does changes any of them.

- Test: `packages/language-adapter-liquid/src/values.test.ts`, `packages/sdk/src/execute/liquid.test.ts`
- Level: unit, integration

#### LIQUID.VALUE-2 · Lookups

`a.b`, `a["b"]` and `a[b]` read one member:

| `a` | Member | Gives |
| :-- | :-- | :-- |
| a list | an integer | the item, from 0; a negative one counts from the end |
| a list | `size`, `first`, `last` | the number of items, the first, the last |
| a text | `size` | the number of its characters (FILTER-2) |
| an object | a name | its own property of that name |

An own property that is a function, a property an object inherits, a member of a child component or of anything else, and
a member that is absent all give nil. A lookup in nil gives nil.

- Test: `packages/language-adapter-liquid/src/values.test.ts`
- Level: unit

#### LIQUID.VALUE-3 · Conditions

Only `false` and nil are false: `0` and an empty text are true. The operators are `==`, `!=`, `<`, `>`, `<=`, `>=`
and `contains`. `and` and `or` are read from the right, so `a and b or c` is `a and (b or c)`. There are no
parentheses. Operators stand only in a condition, and `empty` and `blank` only beside `==` or `!=` or in a `when`. Elsewhere they
are `syntax`.

| Comparison | Is true |
| :-- | :-- |
| `==` | for two equal texts, numbers or booleans, or two nil. A text never equals a number |
| `<`, `>`, `<=`, `>=` | between two numbers, or two texts by their UTF-16 units. Otherwise it is false |
| `contains` | when a text holds the other text, or a list an equal item |
| `== empty` | for an empty text or list, and an object without own properties, but never for a `Date` or a child component |
| `== blank` | for those, nil, `false` and a text of white space |

- Test: `packages/language-adapter-liquid/src/refusals.test.ts`, `packages/language-adapter-liquid/src/values.test.ts`
- Level: unit

#### LIQUID.VALUE-4 · Loops

`for x in y` runs for each item of the list `y`, or each integer of a range `(a..b)`, both ends included. Anything
else, an empty list and a range that ends before it starts run `else`. A bound of a range that is not an integer is rounded
down, and one that is not a number is 0.

`offset: n` skips, then `limit: n` keeps, then `reversed` reverses. A negative `n` is 0, as is one that is not a number,
and one that is not an integer is rounded down. `else` runs too when nothing is left, and `forloop` counts what is left.
`reversed` is written before the other two.
`offset: continue`, any other argument, and a range outside a `for` are `syntax`.

`forloop` has `index` (from 1), `index0`, `rindex`, `rindex0`, `first`, `last`, `length`, and `parentloop`, the
`forloop` of the loop around it, or nil.

- Test: `packages/language-adapter-liquid/src/refusals.test.ts`, `packages/language-adapter-liquid/src/ceilings.test.ts`, `packages/language-adapter-liquid/src/values.test.ts`
- Level: unit

### Output

#### LIQUID.OUTPUT-1 · Between elements

`{{ value }}` between elements puts there:

| Value | Output |
| :-- | :-- |
| a text | a text node: markup in it is shown, never built |
| a number, a boolean | its text, as JavaScript writes it |
| nil, an object, a function | nothing |
| a list | each item, by this table, with nothing between |
| a child component | the child, in its place |

A child stands once in the page: placed again, it moves to the later place.

```liquid
{{ cards }}                                              all children, in order
{% for card in cards %}<li>{{ card }}</li>{% endfor %}   each one wrapped
```

- Test: `packages/language-adapter-liquid/src/output.test.ts`, `packages/language-adapter-liquid/src/properties.test.ts`, `packages/sdk/src/execute/liquid.test.ts`, `packages/core/e2e/liquid.test.ts`
- Level: unit, integration, e2e

#### LIQUID.OUTPUT-2 · Formatted text

`{{ intro }}` between elements builds the HTML of its value, which the CMS sanitized and signed (COMPONENTS.TREE-3), when all
of these hold:

- `intro` is a `markdown` attribute;
- no filter follows;
- no `assign`, `capture` or loop variable anywhere in the template has that name.

The elements SDK.RENDER-2 refuses, and `template`, are left out of it, with everything in them. Handlers and script addresses
are gone already, because COMPONENTS.TREE-3 removes them before the value is signed.

Everywhere else, a `markdown` attribute is its plain text: in a filter, a condition, `assign`, `capture` or an
attribute. So `{{ intro | truncate: 100 }}` is a plain excerpt. The plain text is that of the same HTML, with a space at
both ends of each element but `a`, `b`, `code`, `del`, `em`, `i`, `s`, `span`, `strong`, `sub` and `sup`. Each run of white space is then
one space, and none stands at the ends.

Nothing else in a template builds HTML from a value.

- Test: `packages/language-adapter-liquid/src/output.test.ts`, `packages/sdk/src/execute/liquid.test.ts`
- Level: unit, integration

#### LIQUID.OUTPUT-3 · In an attribute

An attribute's value is its written text, with character references decoded, and the text of each output in it, as OUTPUT-1
words it. A child component has no text. `if`, `unless`, `case`
and `for` MAY stand inside a value. `if`, `unless` and `case` MAY also stand around whole attributes. An `assign` or `capture` in a value, and a `for` around attributes, are `syntax`:

```liquid
<input value="{{ name }}" {% if off %}disabled{% endif %}>
```

An attribute without a value is set to the empty text. When a name is set twice, the later one holds. Child components
are `misplaced-child` in an attribute, in `capture`, and in a filter other than `size`, `first`, `last` and `reverse`. That is a slot, one
of its items, a loop variable over it, what those last three filters give of it, and a name that any `assign` gives to one of these.

- Test: `packages/language-adapter-liquid/src/refusals.test.ts`, `packages/language-adapter-liquid/src/output.test.ts`, `packages/language-adapter-liquid/src/properties.test.ts`
- Level: unit

#### LIQUID.OUTPUT-4 · Attributes that could run a script

An attribute whose name starts with `on`, and `srcdoc`, are `refused-attribute`. Case never matters, in these names or below
(TEMPLATE-2).

`href`, `src`, `action` and `formaction` hold no script address. That is one that starts with `javascript:` or `vbscript:`
once every white space and control character (U+0000 to U+0020, U+007F to U+00A0) is taken out. Character references are decoded
in what the template writes out, and never in a value, where a browser does not decode them either. Written out in the template, it is `script-url`, when any branch and
any number of turns of its loops could write it. When it comes from a value, also of `{{ 'a text' }}`, the attribute is left out of the
element, and the rest is rendered.

- Test: `packages/language-adapter-liquid/src/refusals.test.ts`, `packages/language-adapter-liquid/src/output.test.ts`, `packages/language-adapter-liquid/src/properties.test.ts`, `packages/sdk/src/execute/liquid.test.ts`
- Level: unit, integration

#### LIQUID.OUTPUT-5 · White space, and what is returned

Text stands as it is written, with HTML's character references decoded (`&amp;`, `&nbsp;`). `{%-`, `-%}`, `{{-` and
`-}}` take away the white space written on their side, which `&nbsp;` is not.

The module returns the one element, when what was built is one element written in the template, with nothing beside it but white
space. Otherwise it returns a fragment, which may be empty.

- Test: `packages/language-adapter-liquid/src/module.test.ts`, `packages/sdk/src/execute/liquid.test.ts`
- Level: unit, integration

### Filters

#### LIQUID.FILTER-1 · Applying filters

Filters apply from left to right. Each takes the arguments its table lists, and those in brackets MAY be left out. Other
arguments, and one named twice, are `filter-arguments`. An argument that is nil is given, not left out. One that counts
characters, words or digits is rounded down. What a filter gets is first made into the kind it works on:

| Kind | Made from |
| :-- | :-- |
| text | a text as it is; a number or boolean as OUTPUT-1; a list, the text of its items with nothing between; otherwise empty |
| number | a number but `NaN`; a text that, without white space at its ends, is only a decimal number such as `-5` or `3.14`; otherwise 0 |
| list | a list; nil, an empty one; otherwise a list of the one value |

- Test: `packages/language-adapter-liquid/src/refusals.test.ts`, `packages/language-adapter-liquid/src/filters.test.ts`
- Level: unit

#### LIQUID.FILTER-2 · Text

| Filter | Gives |
| :-- | :-- |
| `append: t`, `prepend: t` | the text with `t` after it, before it |
| `capitalize`, `downcase`, `upcase` | the first character in uppercase and the rest in lowercase; all lowercase; all uppercase. No locale is used |
| `strip` | without white space at both ends |
| `replace: a, b`, `remove: a` | every `a` replaced by `b`, or taken out. An empty `a` changes nothing |
| `slice: from, [length]` | `length` characters, 1 by default. A negative `from` counts from the end. Empty when `from` is outside the text, or `length` below 1 |
| `split: t` | the list of the parts between each `t`; every character when `t` is empty. An empty text has no parts |
| `truncate: n, [end]` | at most `n` characters, `end` included when it was cut; `end` is `...` by default. When `end` alone is longer than `n`, it is `end` |
| `truncatewords: n, [end]` | the first `n` words, at least 1, with one space between, and `end` when it was cut; `end` is `...` by default |
| `url_encode` | the text encoded for one part of a URL, as `encodeURIComponent` does, with U+FFFD for half of a surrogate pair |

A character is a Unicode code point. White space is what JavaScript's `trim` takes off.

- Test: `packages/language-adapter-liquid/src/filters.test.ts`
- Level: unit

#### LIQUID.FILTER-3 · Numbers

| Filter | Gives |
| :-- | :-- |
| `plus: n`, `minus: n`, `times: n` | the sum, difference, product |
| `divided_by: n` | the quotient, rounded down when both are integers, so -7 by 2 is -4; nil when `n` is 0 |
| `modulo: n` | the remainder, with the sign of `n`; nil when `n` is 0 |
| `round: [digits]`, `floor`, `ceil`, `abs` | rounded to `digits` decimals, 0 by default, halves away from 0, as the number is written, so `1.005` to 2 is `1.01`; rounded down; rounded up; without its sign |
| `at_least: n`, `at_most: n` | the larger, the smaller of both |

A result with no finite value is `Infinity`, `-Infinity` or `NaN`, as JavaScript calculates it.

- Test: `packages/language-adapter-liquid/src/filters.test.ts`
- Level: unit

#### LIQUID.FILTER-4 · Lists

| Filter | Gives |
| :-- | :-- |
| `size` | the number of items, or of characters of a text; 0 for anything else |
| `first`, `last` | the first, the last item, or nil |
| `join: [t]` | the items as text with `t` between, a space by default |
| `reverse`, `uniq` | in reverse order; without items equal (`==`) to an earlier one |
| `sort: [key]` | in ascending order, by the member `key` when given. Numbers come first, then texts, both as `<` compares them (VALUE-3), then the rest, `NaN` too, and equals keep their order |
| `map: key` | the member `key` (VALUE-2) of each item, nil included |
| `where: key, [value]` | the items whose member `key` equals `value`, or is true (VALUE-3) without one |

- Test: `packages/language-adapter-liquid/src/filters.test.ts`
- Level: unit

#### LIQUID.FILTER-5 · A default

`default: v` gives `v` for nil, `false`, an empty text and an empty list, and otherwise what it got. With
`allow_false: true`, `false` is kept.

- Test: `packages/language-adapter-liquid/src/filters.test.ts`
- Level: unit

#### LIQUID.FILTER-6 · Dates

`date: format` writes a moment:

| It gets | Written in |
| :-- | :-- |
| an ISO 8601 text, `2026-12-25` or `2026-12-25T20:30` | the time as it stands |
| an ISO 8601 text with `Z` or an offset | the time as it stands, never converted |
| a number of seconds since 1970, a `Date` | UTC |
| `'now'`, `'today'` | the moment of rendering, in UTC |

Seconds and their fraction MAY follow the minutes, and the fraction is ignored. An offset is written `+01`, `+0100` or `+01:00`. A date without a time is at 00:00:00. Anything else, and a day that does not exist, such as `2026-02-31`, is given back
unchanged. No output depends on the time zone or language of the visitor.

`format` is a text written out in the template. Its directives are `%Y`, `%y`, `%m`, `%d`, `%e`, `%j`, `%H`, `%I`, `%M`,
`%S`, `%p`, `%A`, `%a`, `%B`, `%b` and `%%`, as `strftime` has them, with English names. `-` after `%` leaves out the leading zeros or
space of a number: `%-d. %-m. %Y`. Before a name, `%p` or `%%` it is `date-format`. Another directive, and a format that is computed, are `date-format`.

- Test: `packages/language-adapter-liquid/src/refusals.test.ts`, `packages/language-adapter-liquid/src/filters.test.ts`
- Level: unit

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-1 | A template is translated to JavaScript when it is published, never interpreted by the consumer | ADAPTER-2 | [why](language-adapter-liquid.background.md#d-1) |
| D-2 | A package of its own, which depends on no other language adapter | ADAPTER-2, ADAPTER-5 | [why](language-adapter-liquid.background.md#d-2) |
| D-3 | A template builds nodes, never a string of HTML | TEMPLATE-2, OUTPUT-1, OUTPUT-5 | [why](language-adapter-liquid.background.md#d-3) |
| D-4 | Only a `markdown` attribute is output as formatted HTML | OUTPUT-2 | [why](language-adapter-liquid.background.md#d-4) |
| D-5 | A template cannot run a script; TypeScript is for that | OUTPUT-4 | [why](language-adapter-liquid.background.md#d-5) |
| D-6 | Children come through slots, and no template names another component | TEMPLATE-1, OUTPUT-1 | [why](language-adapter-liquid.background.md#d-6) |
| D-7 | A mistake is refused when publishing, not printed as nothing | ADAPTER-4, TEMPLATE-3 | [why](language-adapter-liquid.background.md#d-7) |
| D-8 | A date is written as it stands, never in the visitor's time zone | FILTER-6 | [why](language-adapter-liquid.background.md#d-8) |
| D-9 | Shopify's parser reads the template | TEMPLATE-2 | [why](language-adapter-liquid.background.md#d-9) |

## Scenarios

### LIQUID.J-1a · An author writes a template, and a site renders it

COMPONENTS.CODE-6, COMPONENTS.CODE-3, COMPONENTS.PUBLICATION-3, ADAPTER-2, OUTPUT-1, SDK.RENDER-2.

```mermaid
sequenceDiagram
  actor A as Author
  participant C as GenoaCMS
  participant L as Liquid adapter
  actor S as Consuming site
  A->>C: a new dynamic component, in Liquid (COMPONENTS.CODE-6)
  C->>L: emitSignature of its attributes (ADAPTER-3)
  C-->>A: the variables, above the template (COMPONENTS.CODE-3)
  A->>C: save the template, then publish
  C->>L: analyze, then compile with the ceilings (COMPONENTS.PUBLICATION-3)
  L-->>C: one JavaScript module (ADAPTER-2)
  C-->>A: Component published
  S->>S: verify the publication, run the module (SDK.RENDER-2)
  S-->>S: the page, with the values as text and the children in place (OUTPUT-1)
```

### LIQUID.J-1b · Publishing refuses a template with a mistake

ADAPTER-4, COMPONENTS.PUBLICATION-3. A misspelled variable is refused with `There is no variable "titel" here. (line 2,
column 10)`, and nothing is published.
