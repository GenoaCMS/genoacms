---
type: rfc
number: 93
title: The Liquid language adapter
status: auditing
commits: [6132594a, f7cdc50e, b4c76a01, 579e9700, 11263ea2, a9c61c09, 95080e1c]
audit: []
depends: [92, 94]
architecture: [architecture/language-adapter-liquid.md]
changes: [LIQUID.ADAPTER-1 added, LIQUID.ADAPTER-2 added, LIQUID.ADAPTER-3 added, LIQUID.ADAPTER-4 added, LIQUID.ADAPTER-5 added, LIQUID.ADAPTER-6 added, LIQUID.TEMPLATE-1 added, LIQUID.TEMPLATE-2 added, LIQUID.TEMPLATE-3 added, LIQUID.TEMPLATE-4 added, LIQUID.VALUE-1 added, LIQUID.VALUE-2 added, LIQUID.VALUE-3 added, LIQUID.VALUE-4 added, LIQUID.OUTPUT-1 added, LIQUID.OUTPUT-2 added, LIQUID.OUTPUT-3 added, LIQUID.OUTPUT-4 added, LIQUID.OUTPUT-5 added, LIQUID.FILTER-1 added, LIQUID.FILTER-2 added, LIQUID.FILTER-3 added, LIQUID.FILTER-4 added, LIQUID.FILTER-5 added, LIQUID.FILTER-6 added]
written-against: f608c4bb
commit-subject: "feat(language-adapter-liquid): components written as Liquid templates (RFC-0093)"
---

# RFC-0093: The Liquid language adapter

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

A component can be written as a Liquid template: HTML with values and simple logic in it, and no JavaScript. The new package
`@genoacms/language-adapter-liquid` translates the template into a signed JavaScript module when the component is published, so a
site needs nothing new to show it. A misspelled variable, an unclosed element or a script address is refused when publishing.

```liquid
<section class="hero {% if dark %}hero--dark{% endif %}">
  <h1>{{ title | upcase }}</h1>
  {{ intro }}
  <ul>
    {% for card in cards %}<li>{{ card }}</li>{% else %}<li>Nothing yet</li>{% endfor %}
  </ul>
</section>
```

## Specification

### Where the changes are

Green is new, amber is changed, and the rest stays as it is.

```mermaid
flowchart LR
  author[Author] -->|template| editor["Code editor<br/>colours Liquid"]
  editor --> publish["Publishing<br/>COMPONENTS.PUBLICATION-3"]
  subgraph adapter ["@genoacms/language-adapter-liquid"]
    configure["Configuration and signature<br/>LIQUID.ADAPTER-1, LIQUID.ADAPTER-3"]
    check["Reading and checking<br/>LIQUID.TEMPLATE, LIQUID.ADAPTER-4, LIQUID.ADAPTER-6"]
    write["Writing the module<br/>LIQUID.ADAPTER-2"]
    helpers["What a module carries<br/>LIQUID.VALUE, LIQUID.OUTPUT, LIQUID.FILTER, LIQUID.ADAPTER-5"]
  end
  editor -->|attributes| configure
  publish -->|body, attributes, ceilings| check
  check --> write
  helpers -->|only what the template uses| write
  write -->|JavaScript| publish
  publish -->|signed publication| site["Consuming site<br/>SDK.RENDER-2"]
  classDef new stroke:#1a7f37,stroke-width:3px
  classDef changed stroke:#9a6700,stroke-width:3px
  class configure,check,write,helpers new
  class editor changed
```

### Decisions

`language-adapter-liquid.md` holds the decisions of the whole, LIQUID.D-1 (translated when published) to LIQUID.D-9 (Shopify's
parser). These are about how it is built.

| Decision | Reason | Cost |
| :-- | :-- | :-- |
| A module carries only the helpers its template uses | Every visitor downloads it, and most templates need two or three filters | `esbuild` runs at each publication, as for TypeScript |
| Three dependencies: Shopify's parser, `entities` for character references, `esbuild` | Each does a job that is easy to get wrong by hand. All three are fixed to one version, so that the output is too | Their updates are made by hand |
| The code editor colours Liquid with `@codemirror/lang-liquid` | A template coloured as TypeScript is hard to read | One more dependency of core, loaded in the browser with the editor |

### `architecture/language-adapter-liquid.md`

All 25 statements are new.

#### LIQUID.ADAPTER-1 · Configuring it

```ts
import { languageProvider } from '@genoacms/config'

export const languages = {
  providers: [
    languageProvider('@genoacms/language-adapter-liquid', {})
  ]
}
```

The adapter declares the `language` `liquid` (`contracts/adapter-model.md` CONTRACT.ADAPTER-1), and its only platform is `web-esmodule`. It takes no option: one that is
given is refused with `unknown option '<key>'`.

#### LIQUID.ADAPTER-2 · The module

Compiling a template without a fatal diagnostic gives one ES module of ECMAScript 2020. It imports nothing. Its
default export is a function that SDK.RENDER-2 can call: the attributes' values in `attributeOrder`, the
request function and the empty place after it, which it ignores, the DOM facade, and `passthrough`. It
returns the node LIQUID.OUTPUT-5 describes, built with the facade.

The same template, attributes and ceilings give the same bytes with the same version of the adapter. Compiling for
another platform gives no code and the fatal diagnostic `unsupported-platform`: `The Liquid adapter compiles
for 'web-esmodule', not '<platform>'`.

#### LIQUID.ADAPTER-3 · The signature

`emitSignature` answers a `doc` tag that names the variables, attributes first, in `attributeOrder`:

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

#### LIQUID.ADAPTER-4 · Diagnostics

Analyzing and compiling report the diagnostics of LIQUID.ADAPTER-3, which have no line, and when there is none, those of
the template. These have a line and column, from 1: where the tag, element or attribute at fault starts. For
`unknown-variable`, `misplaced-child` and the rules of filters, it is where the name starts. A `syntax` diagnostic of the parser is reported alone.
Otherwise all faults are, in the order of the template. Those of `type` `language-rule` are `fatal`:

| `rule` | Reported for | `message` |
| :-- | :-- | :-- |
| `syntax` | what a statement calls `syntax`, and any other malformed Liquid or HTML | what was expected or found |
| `unsupported-tag` | a tag outside LIQUID.TEMPLATE-1 | `The tag "<name>" is not supported.` |
| `unknown-variable` | LIQUID.TEMPLATE-3 | `There is no variable "<name>" here.` |
| `reserved-variable` | LIQUID.TEMPLATE-3 | `"<name>" is reserved and cannot be assigned.` |
| `unknown-filter` | a filter that no statement below has | `There is no filter "<name>".` |
| `filter-arguments` | LIQUID.FILTER-1 | `The filter "<name>" does not take these arguments.` |
| `date-format` | LIQUID.FILTER-6 | `The date format "<format>" is not supported.` |
| `unsupported-element` | LIQUID.TEMPLATE-4 | `A template cannot build <<name>>.` |
| `refused-attribute` | LIQUID.OUTPUT-4 | `The attribute "<name>" is not allowed in a template.` |
| `script-url` | LIQUID.OUTPUT-4 | `The attribute "<name>" may not hold a script address.` |
| `misplaced-child` | LIQUID.OUTPUT-3 | `"<name>" holds child components, which can stand only between elements.` |

For the tags `render`, `include` and `section`, the message goes on: ` Give this component a slot, and choose its
children on the page.`

#### LIQUID.ADAPTER-5 · Ceilings

The ceilings of the compilation are in the module, and hold for one call of it:

| Ceiling | Spent by |
| :-- | :-- |
| `fuel` | 1 for each turn of a `for`, and for each item of a list that an output, a filter or a comparison reads |
| `fuel` | for `sort`, the number of items times the digits that number has in binary, instead |
| `allocation` | 1 for each element, and 1 for each item of a list a filter makes |
| `allocation` | the length of each text put in the page, or made by a filter, `capture` or attribute, and of the text a filter makes of a list it gets |
| `allocation` | the length of the HTML of each formatted text (LIQUID.OUTPUT-2) |
| `depth` | 1 for each list in a list that an output or a filter goes into, given back on leaving it |

Reading a text is not counted, however long it is: its `size`, a comparison, `contains`, or its plain text.

What would pass a ceiling is not made. The module throws the error COMPONENTS.PUBLICATION-3's guards are
recognized by: `name` `GuardExhausted`, with `guard` the ceiling and `limit` its value (SDK.RENDER-1). A list
that holds itself therefore ends with an error too.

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

#### LIQUID.TEMPLATE-1 · Tags

| Tag | Does |
| :-- | :-- |
| `if`, `elsif`, `else` | the first branch whose condition is true (LIQUID.VALUE-3) |
| `unless`, `elsif`, `else` | as `if`, with the first condition reversed |
| `case`, `when`, `else` | every `when` equal to the value, which is read once, or else the `else`. A `when`'s values are separated by `,` or `or` |
| `for`, `else`, `break`, `continue` | LIQUID.VALUE-4 |
| `assign` | gives a name to a value, with filters |
| `capture` | gives a name to the text of its content, which holds no element |
| `raw` | its content as text, with `{{` and `{%` in it |
| `comment`, `doc`, `#` | nothing |

Tag names are lowercase. These are `syntax`:

- a `break` or `continue` outside a `for`, and an element inside `capture`;
- an `elsif`, `else` or `when` that is not in its tag, or stands after the `else`;
- anything but white space before the first `when`.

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

#### LIQUID.TEMPLATE-3 · Variables

A template knows these names: each attribute's prop name, `passthrough`, every name an earlier `assign` or
`capture` gives, and inside a `for` its loop variable and `forloop`. Any other name is `unknown-variable`.

The name given by `assign`, `capture` or a `for` is an ASCII letter or `_`, then ASCII letters, digits or `_`. Any other is `syntax`.

An assigned name is known in the rest of the template, also outside the branch or loop that assigns it, and is
nil until that ran. Assigning a name again replaces its value, and an attribute's name MAY be assigned. A loop
variable hides an equal name inside its loop, where assigning that name changes the loop variable until the next turn. `passthrough` and
the words of LIQUID.ADAPTER-3 cannot be assigned, captured or used as a loop variable: `reserved-variable`, or `syntax` for `and`,
`contains` and `or`.

#### LIQUID.TEMPLATE-4 · Elements a template cannot build

The elements SDK.RENDER-2 refuses are `unsupported-element`, and so are `svg`, `math` and `template`, with everything in them.

#### LIQUID.VALUE-1 · What a variable holds

| Attribute type | Value in the template |
| :-- | :-- |
| `boolean`, `number`, `string`, `text` | the value |
| `markdown` | the formatted text: LIQUID.OUTPUT-2 |
| `link`, `storageResource` | a list of URLs, as text |
| `documentReference` | the list of the documents referenced, whole |
| `components` | the list of the children, rendered |

`passthrough` is the object the consumer grants (SDK.INIT-2). Nothing a template does changes any of them.

#### LIQUID.VALUE-2 · Lookups

`a.b`, `a["b"]` and `a[b]` read one member:

| `a` | Member | Gives |
| :-- | :-- | :-- |
| a list | an integer | the item, from 0; a negative one counts from the end |
| a list | `size`, `first`, `last` | the number of items, the first, the last |
| a text | `size` | the number of its characters (LIQUID.FILTER-2) |
| an object | a name | its own property of that name |

An own property that is a function, a property an object inherits, a member of a child component or of anything else, and
a member that is absent all give nil. A lookup in nil gives nil.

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

#### LIQUID.OUTPUT-3 · In an attribute

An attribute's value is its written text, with character references decoded, and the text of each output in it, as LIQUID.OUTPUT-1
words it. A child component has no text. `if`, `unless`, `case`
and `for` MAY stand inside a value. `if`, `unless` and `case` MAY also stand around whole attributes. An `assign` or `capture` in a value, and a `for` around attributes, are `syntax`:

```liquid
<input value="{{ name }}" {% if off %}disabled{% endif %}>
```

An attribute without a value is set to the empty text. When a name is set twice, the later one holds. Child components
are `misplaced-child` in an attribute, in `capture`, and in a filter other than `size`, `first`, `last` and `reverse`. That is a slot, one
of its items, a loop variable over it, what those last three filters give of it, and a name that any `assign` gives to one of these.

#### LIQUID.OUTPUT-4 · Attributes that could run a script

An attribute whose name starts with `on`, and `srcdoc`, are `refused-attribute`. Case never matters, in these names or below
(LIQUID.TEMPLATE-2).

`href`, `src`, `action` and `formaction` hold no script address. That is one that starts with `javascript:` or `vbscript:`
once every white space and control character (U+0000 to U+0020, U+007F to U+00A0) is taken out. Character references are decoded
in what the template writes out, and never in a value, where a browser does not decode them either. Written out in the template, it is `script-url`, when any branch and
any number of turns of its loops could write it. When it comes from a value, also of `{{ 'a text' }}`, the attribute is left out of the
element, and the rest is rendered.

#### LIQUID.OUTPUT-5 · White space, and what is returned

Text stands as it is written, with HTML's character references decoded (`&amp;`, `&nbsp;`). `{%-`, `-%}`, `{{-` and
`-}}` take away the white space written on their side, which `&nbsp;` is not.

The module returns the one element, when what was built is one element written in the template, with nothing beside it but white
space. Otherwise it returns a fragment, which may be empty.

#### LIQUID.FILTER-1 · Applying filters

Filters apply from left to right. Each takes the arguments its table lists, and those in brackets MAY be left out. Other
arguments, and one named twice, are `filter-arguments`. An argument that is nil is given, not left out. One that counts
characters, words or digits is rounded down. What a filter gets is first made into the kind it works on:

| Kind | Made from |
| :-- | :-- |
| text | a text as it is; a number or boolean as LIQUID.OUTPUT-1; a list, the text of its items with nothing between; otherwise empty |
| number | a number but `NaN`; a text that, without white space at its ends, is only a decimal number such as `-5` or `3.14`; otherwise 0 |
| list | a list; nil, an empty one; otherwise a list of the one value |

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

#### LIQUID.FILTER-3 · Numbers

| Filter | Gives |
| :-- | :-- |
| `plus: n`, `minus: n`, `times: n` | the sum, difference, product |
| `divided_by: n` | the quotient, rounded down when both are integers, so -7 by 2 is -4; nil when `n` is 0 |
| `modulo: n` | the remainder, with the sign of `n`; nil when `n` is 0 |
| `round: [digits]`, `floor`, `ceil`, `abs` | rounded to `digits` decimals, 0 by default, halves away from 0, as the number is written, so `1.005` to 2 is `1.01`; rounded down; rounded up; without its sign |
| `at_least: n`, `at_most: n` | the larger, the smaller of both |

A result with no finite value is `Infinity`, `-Infinity` or `NaN`, as JavaScript calculates it.

#### LIQUID.FILTER-4 · Lists

| Filter | Gives |
| :-- | :-- |
| `size` | the number of items, or of characters of a text; 0 for anything else |
| `first`, `last` | the first, the last item, or nil |
| `join: [t]` | the items as text with `t` between, a space by default |
| `reverse`, `uniq` | in reverse order; without items equal (`==`) to an earlier one |
| `sort: [key]` | in ascending order, by the member `key` when given. Numbers come first, then texts, both as `<` compares them (LIQUID.VALUE-3), then the rest, `NaN` too, and equals keep their order |
| `map: key` | the member `key` (LIQUID.VALUE-2) of each item, nil included |
| `where: key, [value]` | the items whose member `key` equals `value`, or is true (LIQUID.VALUE-3) without one |

#### LIQUID.FILTER-5 · A default

`default: v` gives `v` for nil, `false`, an empty text and an empty list, and otherwise what it got. With
`allow_false: true`, `false` is kept.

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

### Scenarios

LIQUID.J-1a (writing a template) and LIQUID.J-1b (a mistake is refused) are new, as the document has them.

```mermaid
sequenceDiagram
  actor A as Author
  participant C as GenoaCMS
  participant L as Liquid adapter
  actor S as Consuming site
  A->>C: a new dynamic component, in Liquid (COMPONENTS.CODE-6)
  C->>L: emitSignature of its attributes (LIQUID.ADAPTER-3)
  C-->>A: the variables, above the template (COMPONENTS.CODE-3)
  A->>C: save the template, then publish
  C->>L: analyze, then compile with the ceilings (COMPONENTS.PUBLICATION-3)
  L-->>C: one JavaScript module (LIQUID.ADAPTER-2)
  C-->>A: Component published
  S->>S: verify the publication, run the module (SDK.RENDER-2)
  S-->>S: the page, with the values as text and the children in place (LIQUID.OUTPUT-1)
```

## Non-goals

- Running templates written for Shopify, and its objects, tags and filters.
- `render`, `include`, `echo`, `liquid`, `cycle`, `tablerow`, `increment` and `decrement`.
- Event handlers, requests and inline `svg`. A component that needs one is written in TypeScript.
- A preview of the template in the code editor. The page preview shows it once it is published.
- An option for older browsers. The output is ECMAScript 2020.
- `genoa init` adding the adapter. It is one line in the config.

## Critique

**Pros**
- Somebody who knows HTML can write a component, and cannot open a hole with it: text stays text, and script addresses do not run.
- The consumer, the signature and the SDK stay as they are.
- It is the second implementation of the contract of language adapters, and needs no change of it.

**Cons & trade-offs**
- It is a compiler of our own. My estimate is 1500 lines, and as many of tests.
- The smallest version would leave out `case`, `date`, `where`, `sort` and `map`. I estimate that it saves a fifth, and sends authors to TypeScript for ordinary lists and dates.
- It is a part of Liquid. Somebody who copies a template from elsewhere may have it refused, with a message that says what is missing.
- The rules for ceilings are written twice, once for each language.

**Blindspots & missed edge cases**
- Misspelled members, such as `post.titel`, give nothing and no message, because nothing says what a document holds.
- A text that holds a number can decide how often a loop runs, through a filter such as `plus`. LIQUID.ADAPTER-6 (security rules) looks at `number` attributes only, as the rule does for TypeScript. The fuel ceiling ends such a loop.
- A site whose content security policy demands trusted types refuses the formatted text of LIQUID.OUTPUT-2 (formatted text), and the component fails.
- Formatted text is trusted as the CMS signed it. A site that calls a module itself, with a text of its own, has to sanitize it.
- An address refused while rendering leaves a link without an address, and tells nobody.
- An error message of the parser is Shopify's wording, and may change with its version.
- The first publication of a new package on npm needs its trusted publisher set up by hand.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

Paths without a package are under `packages/language-adapter-liquid/src/`.

### The package

`package.json` follows that of `packages/language-adapter-ts`: the same exports (`.` is the descriptor, `./runtime` the host's entry
point), `"files": ["dist"]`, version `0.0.0`. Its script `check` checks the types of the helpers. Its dependencies:

```json
{
  "@genoacms/contracts": "workspace:^",
  "@genoacms/internal": "workspace:^",
  "@shopify/liquid-html-parser": "2.13.0",
  "entities": "7.0.1",
  "esbuild": "0.28.2"
}
```

It never imports `@genoacms/language-adapter-ts` (LIQUID.D-2). The descriptor loads none of the last three.

### The way of a template

```ts
// read.ts — only it and the modules of read/ import the parser
export function readTemplate (source: string): { template: Content[], diagnostics: Located[] }
// check/index.ts
export function checkTemplate (template: Content[], shape: ComponentShape): Located[]
// write/index.ts
export function writeModule (template: Content[], shape: ComponentShape, ceilings: GuardBudgets): Promise<string>

/** A diagnostic with its place in the template, from which `line` and `column` are counted. */
interface Located { offset: number, diagnostic: Diagnostic }
```

- `analyze` gives the diagnostics of the signature. When there is none, it gives those of `readTemplate`, or, if the template could be read, of both functions sorted by `offset`.
- `compileBundle` checks the platform first, then does the same as `analyze`, and writes the module only when nothing is `fatal`. It passes the warnings on.
- Each `rule` and its message are one record in `diagnostics.ts`, `Record<LiquidRule, (name: string) => string>`. No message is written elsewhere.

### The template, read

The rest of the package knows only these types, never the parser's:

```ts
type Content =
  | { kind: 'text', text: string }
  | { kind: 'output', offset: number, value: Filtered }
  | { kind: 'element', offset: number, name: string, attributes: AttributeContent[], children: Content[] }
  | Choice<Content>
  | Case<Content>
  | Loop
  | { kind: 'assign', offset: number, name: string, value: Filtered }
  | { kind: 'capture', offset: number, name: string, children: Content[] }
  | { kind: 'break' | 'continue' }

type AttributeContent =
  | { kind: 'attribute', offset: number, name: string, value: Content[] }
  | Choice<AttributeContent>
  | Case<AttributeContent>

/** `if` and `unless`: the first branch that is true. One without a condition is the `else`. */
interface Choice<Child> { kind: 'choice', branches: Array<{ condition?: Condition, children: Child[] }> }

/** `case`: every branch with an equal value, and `otherwise` when there was none. */
interface Case<Child> {
  kind: 'case', value: Expression
  branches: Array<{ values: Array<Expression | 'empty' | 'blank'>, children: Child[] }>
  otherwise: Child[]
}

interface Loop {
  kind: 'loop', offset: number, variable: string
  items: Expression | { from: Expression, to: Expression }
  reversed: boolean, limit?: Expression, skip?: Expression
  children: Content[], otherwise: Content[]
}

type Expression =
  | { kind: 'literal', value: string | number | boolean | null }
  | { kind: 'lookup', offset: number, name: string, members: Expression[] }

interface Filtered { expression: Expression, filters: Filter[] }
interface Filter { offset: number, name: string, positional: Expression[], named: Array<{ name: string, value: Expression }> }

type Condition =
  | { kind: 'and' | 'or', left: Condition, right: Condition }
  | { kind: 'not', condition: Condition }
  | { kind: 'compare', operator: Operator, left: Expression, right: Expression | 'empty' | 'blank' }
  | { kind: 'truthy', expression: Expression }
```

`unless` becomes a `not`. The value of a `case` is read into a constant before the first `when`, so a branch that assigns to it changes nothing.

### What the parser does not check

`toLiquidHtmlAST(source, { mode: 'tolerant', allowUnclosedDocumentNode: false })`. Its `LiquidHTMLASTParsingError` is one `syntax`
diagnostic at `loc.start`, with its first line as message. A `RangeError` is one at line 1: `The template is nested too deeply.`
Any other error is a fault of ours and is thrown on. These it accepts, and `read.ts` has to refuse:

| In the parser's tree | Outcome |
| :-- | :-- |
| `markup` is a string where a tag or an output has an expression, or is empty | `syntax`: `"<markup>" is not valid Liquid.` |
| an `HtmlElement` whose `blockEndPosition` is empty, and an `HtmlDanglingMarkerClose` | `syntax` |
| an `HtmlSelfClosingElement` that is not void | `syntax` |
| an `HtmlComment` whose source does not end in `-->`; `YAMLFrontmatter`; `HtmlDoctype` | `syntax` |
| anything but white space and a last `/` in a tag's source, outside its name and attributes | `syntax`. The parser drops `=`, `"` and `'` there |
| a name of more than one node, or with a Liquid node in it | `syntax` |
| `BooleanExpression` and `Range` outside their places, the comparator `<>` | `syntax` |
| `else`, `elsif`, `when`, `break` and `continue` as a `LiquidTag` out of place, a branch after the `else` | `syntax` |
| `assign` and `capture` in an attribute, `for` around whole attributes | `syntax` |
| `HtmlRawNode` | `unsupported-element`, except when its name is allowed: then its body is read as a template |
| any other `LiquidTag` or `LiquidRawTag` | `unsupported-tag` |

**Texts come from the source, not from the tree**, because the parser takes the white space at their ends away. The text between two
neighbours is the source between the end of the first and the start of the second. The first text of a parent starts, and its last one
ends, where this table says:

| Parent | Starts at, and its dash | Ends at, and its dash |
| :-- | :-- | :-- |
| the template | 0, none | its length, none |
| an element | `blockStartPosition.end`, none | `blockEndPosition.start`, none |
| an attribute's value | `attributePosition.start`, none | `attributePosition.end`, none |
| `capture`, `raw` | `blockStartPosition.end`, the tag's `whitespaceEnd` | `blockEndPosition.start`, the tag's `delimiterWhitespaceStart` |
| the first branch, whose `name` is `null` | its `blockStartPosition.end`, the **tag's** `whitespaceEnd` | as the next row |
| any other branch | its `blockStartPosition.end`, its own `whitespaceEnd` | the next branch's `blockStartPosition.start` and `whitespaceStart`; for the last one, the tag's `blockEndPosition.start` and `delimiterWhitespaceStart` |

A neighbour's dash is its `whitespaceStart` before it. After it, it is `delimiterWhitespaceEnd` when it has a closing tag, and
`whitespaceEnd` otherwise. An element has none. A dash is the text `-`. It takes white space away before the character references are decoded:
`decodeHTML` for texts, `decodeHTMLAttribute` for attributes, and nothing for the body of `raw`. This table was tried on 2026-12-26 on
17 templates, and gave the text of each.

### Checks

| Module | Statements |
| :-- | :-- |
| `check/names.ts` | LIQUID.TEMPLATE-3. The names assigned are collected as the template is walked, in its order |
| `check/filters.ts` | LIQUID.FILTER-1, LIQUID.FILTER-6. One table, `FILTERS: Record<FilterName, FilterRule>`, says what each takes |
| `check/attributes.ts`, `check/addresses.ts` | LIQUID.OUTPUT-4. An address made of text and outputs is checked by the text before its first output, through each branch and loop. What is left open is decided when it is rendered |
| `check/children.ts` | LIQUID.OUTPUT-3 |
| `check/bounds.ts` | LIQUID.ADAPTER-6 |
| `check/flow.ts` | Which attributes can reach a name, for the last two |

`check/flow.ts` links the names, and carries on along the links what reaches one, until nothing is added. So an `assign` at the end of a loop
counts at its start. For `check/bounds.ts` that is each `number` attribute, with or without a filter or `capture` on the way, and `passthrough`.

### The module

For the template of the Summary, about this is written, before `esbuild` drops the helpers it does not use:

```js
export default function ($title = null, h1, $dark = null, $cards = null, _fetch, _none, dom, $passthrough = null) {
  const run = begin(dom, { fuel: 1000000, depth: 100, allocation: 5000000 })
  const e1 = element(run, run.root, 'section')
  let t2 = ''
  t2 += spent(run, 'hero ')
  c3: {
    if (truthy($dark)) {
      t2 += spent(run, 'hero--dark')
      break c3
    }
  }
  attribute(run, e1, 'class', t2)
  const e4 = element(run, e1, 'h1')
  let v5 = $title
  v5 = upcased(run, v5)
  output(run, e4, v5)
  formatted(run, e1, h1)
  const e6 = element(run, e1, 'ul')
  const l7 = slice(listItems($cards), 0, Infinity, false)
  for (let i8 = 0; i8 < l7.length; i8++) {
    spend(run, 'fuel', 1)
    const forloop9 = forloopOf(l7.length, i8, null)
    let $card = l7.item(i8)
    const e10 = element(run, e6, 'li')
    output(run, e10, $card)
  }
  if (l7.length === 0) { /* the else */ }
  return finish(run)
}
```

- A name of the template becomes `$` and the name, so it can meet no helper and no word of JavaScript. Assigned names are declared at the top, with `null`, unless they are parameters.
- Texts, names and formats are written with `JSON.stringify`, with U+2028 and U+2029 escaped. Nothing of the template gets into the module any other way.
- A lookup is `member(value, key)`. It reads own properties only, with `Object.prototype.hasOwnProperty.call`, and gives `null` for functions.
- A parameter that is not given is `null`, so no helper takes its own default for it.
- `slice` counts from the bounds, `offset`, `limit` and `reversed`, and one `forloop` is made at a time. `(1..1000000000)` costs nothing until a turn runs.
- A filter works out the length of its result, and spends it, before it makes the result. `replace` counts the matches first.
- `map`, `where` and `sort` read their key with `member`, as a lookup does. No filter builds a regular expression from a value.
- A chain of filters is written as statements, and `break c3` leaves an `if`, so neither nests.
- A `capture` or an attribute that holds `break` or `continue` keeps its text in a `finally`.
- What `esbuild` refuses is the fatal diagnostic `compilation-failed`, as in the TypeScript adapter.
- `begin` throws for a ceiling that is not a positive finite number, as the guards of TypeScript do.
- `formatted` sets `innerHTML` of a `div` of the facade, which belongs to a document without a window, removes the refused elements, and moves the rest. Its plain text comes from the same `div`.
- `finish` knows the elements that `element` made, so formatted text and children never count as the one element of LIQUID.OUTPUT-5.
- The rules of LIQUID.OUTPUT-4 are applied twice: in `check/attributes.ts` and in the helper `attribute`. The refused elements and address names are one list, in `rules.ts`, which is written into the helpers.

### The helpers

The helpers are TypeScript in `src/helpers/`, one file per topic, one small function per filter, and no state at the top of a file:

| File | Holds |
| :-- | :-- |
| `run.ts` | a call of the module and its ceilings |
| `values.ts`, `conditions.ts`, `loops.ts` | lookups and kinds, comparisons, ranges and `forloop` |
| `nodes.ts`, `formatted.ts`, `attributes.ts` | output between elements, formatted text, attributes |
| `textFilters.ts`, `numberFilters.ts`, `listFilters.ts`, `defaults.ts`, `dates.ts` | the filters |

A module needs them as JavaScript text. `scripts/join-helpers.mjs` joins the files with `esbuild`, which removes the types, and takes the exports
away. `scripts/embed-helpers.mjs` writes the result into `src/write/helpers.ts` as one string, which is committed, so the bytes of a module follow the
source and not how the package was built. `pnpm run build` embeds first and checks the types of both. No two helpers share a name.

```ts
await transform(`${HELPERS}\n${code}`, { loader: 'js', format: 'esm', target: 'es2020', treeShaking: true })
```

Checked on 2026-12-26 with esbuild 0.28.2: it drops unused functions, classes and literals. It keeps `Object.freeze(…)`, so no helper uses it.

### Core, the SDK and the runs

- `genoa.config/languages.ts` lists the adapter after the one of TypeScript, so development, end-to-end and production have it. `genoa.config/test.ts` lists only TypeScript's, because the unit tests create components without a language.
- The end-to-end helper that registers a dynamic component chooses `typescript`. The run through MCP gives it. So do `demo/site.ts` and `demo/demo.ts`, which fill a development instance.
- `CodeEditor.svelte` and `Editor.svelte` know `liquid`, with `liquid()` of `@codemirror/lang-liquid`. A language they do not know is coloured as TypeScript, as before.
- `scripts/test-level.mjs`: `@genoacms/sdk` gets the integration test `src/execute/liquid.test.ts`, left out of its unit run.
- `e2e/consumingSite.ts` starts a server on `127.0.0.1`. It serves a page, the SDK bundled by Vite with `write: false`, and under `/bucket/` the objects of the test bucket, 404 for one that is absent.
- That page hoists the SDK with the root public key it is given, renders the page it is asked for, and writes failures into `window.failures`.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/language-adapter-liquid/` | New: the package, with a README |
| `packages/core/package.json` | `@codemirror/lang-liquid`, the adapter as a development dependency, and in the script `adapters` |
| `packages/core/genoa.config/languages.ts`, `test.ts`, `packages/core/demo/site.ts`, `demo.ts` | As above |
| `packages/core/src/lib/components/ui/CodeEditor.svelte`, `packages/core/src/routes/(admin)/components/editor/[componentId]/Editor.svelte` | The colours |
| `packages/core/e2e/consumingSite.ts`, `components.test.ts`, `pages.test.ts`, `mcp.test.ts` | New: the site. The others choose a language |
| `packages/sdk/package.json`, `scripts/test-level.mjs` | The integration test |
| `packages/internal/src/components/languageAdapter.d.ts`, `packages/language-adapter-ts/README.md` | They no longer say that there is one implementation |
| `packages/docs/src/routes/guide/` | New: `liquid/+page.md`, for authors. `language-adapters/`, `adapters/` and the navigation name it |
| `pnpm-lock.yaml` | The new dependencies |
| The test files below | The tests below |
| `.changeset/liquid-adapter.md` | A minor for `@genoacms/language-adapter-liquid` and `core` |

## Tests

The unit tests go through `analyze`, `emitSignature` and `compileBundle` only. A helper `testing/render.ts` compiles a template, loads the
module from a `data:` address and calls it with a facade over JSDOM. Titles with `$name` have one run per case.

### `packages/language-adapter-liquid/src/descriptor.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `LIQUID.ADAPTER-1: the adapter is configured without options` | `{}`, and `{ target: 'es5' }` | It is validated | No reason, and `unknown option 'target'` |
| `LIQUID.ADAPTER-1: it is the adapter of liquid for web-esmodule` | The descriptor, and the runtime's instance | They are compared | `language` is `liquid` in both, and `platforms` is `['web-esmodule']` |

### `packages/language-adapter-liquid/src/signature.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `LIQUID.ADAPTER-3: the signature names each attribute in order, with its type` | One attribute of every type | `emitSignature` | The exact `doc` tag, `passthrough` last |
| `LIQUID.ADAPTER-3: a component without attributes has passthrough only` | No attribute | `emitSignature` | The `doc` tag with one line |
| `LIQUID.ADAPTER-3: a name that cannot name a variable is refused: $name` | An empty, an invalid, a reserved and a doubled one, and each word of Liquid | `emitSignature` | No line for it, and the one diagnostic with its rule and message |
| `LIQUID.ADAPTER-3: a word of JavaScript can name a variable` | Attributes named `class`, `dom`, `bridge`, `document` and `fragment` | It is rendered | Each value in its place, and a line for each in the signature |
| `LIQUID.ADAPTER-3, LIQUID.ADAPTER-4: a wrong shape is reported alone` | A reserved name, and a template with a fault | `analyze` and `compileBundle` | Only the diagnostic of the name, without a line, and no code |

### `packages/language-adapter-liquid/src/refusals.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `LIQUID.ADAPTER-4: each rule has its message and place: $name` | One template for each row of the table, the fault on line 2 | `analyze` | Its exact rule, message, line and column, `fatal` |
| `LIQUID.ADAPTER-4: every fault is reported, in the order of the template` | An unknown filter, a variable and a tag | `analyze` | Three diagnostics in that order |
| `LIQUID.ADAPTER-4: a fault of the parser is reported alone` | An unclosed element and an unknown variable before it | `analyze` | One `syntax` |
| `LIQUID.ADAPTER-4: a tag that places a component says what to do: $name` | `render`, `include`, `section` | `analyze` | The message with its second sentence |
| `LIQUID.TEMPLATE-1: a tag out of place is refused: $name` | Each case the statement and LIQUID.OUTPUT-3 list, a second `else`, and `{% IF x %}` alone | `analyze` | `syntax`, and `unsupported-tag` for the last |
| `LIQUID.TEMPLATE-2: a template that is not whole is refused: $name` | Each case the statement lists, an element opened in one branch and closed in another, `<div/>`, `<p>a<p>b` | `analyze` | `syntax` at the fault |
| `LIQUID.TEMPLATE-2: what the parser drops from a tag is refused: $name` | `<a =x>`, `<a "y">`, `<a b="1" = c>`, `<a / b>` | `analyze` | `syntax` |
| `LIQUID.TEMPLATE-2: a tag may be written closely or widely: $name` | Dashes, no space, line breaks | `analyze` | None |
| `LIQUID.TEMPLATE-2: 500 deep is accepted, and one more is not: $name` | Elements, and members of members | `analyze` | None, then one `syntax` |
| `LIQUID.TEMPLATE-2: 3000 nested elements are refused, not thrown` | Such a template | `analyze` | One `syntax` |
| `LIQUID.TEMPLATE-3: a name is known where the statement says: $name` | Before and after `assign`, after the branch and the loop, the loop variable and `forloop` inside and outside | `analyze` | None, or `unknown-variable` |
| `LIQUID.TEMPLATE-3: a reserved name cannot be given: $name` | `passthrough` and `forloop`, by `assign`, `capture` and `for` | `analyze` | `reserved-variable` |
| `LIQUID.TEMPLATE-4: an element that cannot be built is refused, in any case: $name` | Every refused element, `svg`, `math`, `template`, and `<SCRIPT>` | `analyze` | `unsupported-element` once, and nothing about what is in it |
| `LIQUID.VALUE-3, LIQUID.VALUE-4: an expression out of place is refused: $name` | `{{ a == b }}`, `{{ (1..3) }}`, `assign x = blank`, `<>`, parentheses, `offset: continue`, `limit: 2 reversed` | `analyze` | `syntax` |
| `LIQUID.OUTPUT-3: a child outside its place is refused: $name` | A slot, an item, `first`, a loop variable, an assigned name, each in an attribute, a filter and `capture`; `cards \| first \| upcase` | `analyze` | `misplaced-child` |
| `LIQUID.OUTPUT-4: an attribute that could run a script is refused: $name` | `onclick`, `ONCLICK`, `onfoo`, `srcdoc` | `analyze` | `refused-attribute` |
| `LIQUID.OUTPUT-4: a script address written out is refused: $name` | Each attribute; capitals, `&#106;`, `&Tab;`, a line break, a space before, `vbscript:`, and text before an output | `analyze` | `script-url` |
| `LIQUID.OUTPUT-4: a script address that nothing writes is accepted` | One cut by `break`, one after a `case` and a loop whose `else` writes too | `analyze` | None |
| `LIQUID.TEMPLATE-3: a word of Liquid cannot be given: $word` | Each word, by `assign`, `capture` and `for` | `analyze` | `reserved-variable`, or `syntax` for `and`, `contains` and `or` |
| `LIQUID.OUTPUT-4, LIQUID.TEMPLATE-2: an address in 400 nested loops is checked in under a second` | A harmless one, and one that is not | `analyze` | None, then `script-url` |
| `LIQUID.FILTER-1: arguments that a filter does not take are refused: $name` | Each filter with one too many, one too few where it needs one, and an unknown name | `analyze` | `filter-arguments` |
| `LIQUID.FILTER-1, LIQUID.ADAPTER-4: an argument named twice is one fault: $name` | A known filter, and an unknown one | `analyze` | One `filter-arguments`, and one `unknown-filter` |
| `LIQUID.FILTER-6: a format that is not supported is refused: $name` | `%Z`, `%-`, a single `%`, a variable | `analyze` | `date-format` |

### `packages/language-adapter-liquid/src/bounds.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `LIQUID.ADAPTER-6: a number that bounds a loop needs its limit: $name` | Either bound, with each limit, with both and with none | `analyze` | None, or the `fatal` `SAST-07` that names the missing limit |
| `LIQUID.ADAPTER-6: a bound is found on its way: $name` | Through `assign`, two of them, a filter, a filter's argument, `capture`, and an `assign` later in a loop | `analyze` | `SAST-07`, both limits needed after a filter, one diagnostic for each |
| `LIQUID.ADAPTER-6: a bound from passthrough is a warning: $name` | Either bound, and through `assign` | `analyze`, then `compileBundle` | One `warning` with its message, and code |
| `LIQUID.ADAPTER-6: a number that bounds no loop needs no limit` | It is shown, compared, and used in `limit:` | `analyze` | None |

### `packages/language-adapter-liquid/src/module.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `LIQUID.ADAPTER-2: the module has one default export and imports nothing` | The template of the Summary | It is compiled | One default export, no `import`, and it parses as ECMAScript 2020 |
| `LIQUID.ADAPTER-2: values arrive in attributeOrder` | An order that is not that of the record | It is rendered | Each value in its place |
| `LIQUID.ADAPTER-2: the same request gives the same bytes` | Two adapters | Both compile | Equal text |
| `LIQUID.ADAPTER-2: a module carries only the helpers it uses` | A template without a filter, and one with `date` | Both are compiled | Names of months are in the second one only |
| `LIQUID.ADAPTER-2: another platform is refused` | `platform: 'other'` | It is compiled | No code, and the exact message |
| `LIQUID.OUTPUT-5: one written element is returned itself, anything else as a fragment: $name` | One element with white space beside it, two, a text beside it, one from a loop, only formatted text, only a child, nothing | It is rendered | The element, or a fragment |
| `LIQUID.OUTPUT-5: white space stands as written, but for a dash: $name` | Around elements, in `pre`, each dash, `&nbsp;` beside a dash | It is rendered | The exact text |
| `LIQUID.ADAPTER-2: the embedded helpers are those of the source` | The files of `src/helpers/` | They are joined and compared with `src/write/helpers.ts` | Equal |

### `packages/language-adapter-liquid/src/ceilings.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `LIQUID.ADAPTER-5: what a ceiling allows is rendered, and one more is not: $name` | Each row of the table, at its exact ceiling and one below | It is rendered | The page, and then a `GuardExhausted` with `guard` and `limit` |
| `LIQUID.ADAPTER-5: a list that holds itself ends with an error: $name` | Such a list from `passthrough`, in an output, in `join` and in `append` | It is rendered | `GuardExhausted` |
| `LIQUID.ADAPTER-5: each call has its own ceilings` | A module near its ceiling | It is called twice | Both succeed |
| `LIQUID.ADAPTER-5: what is too much is never made: $name` | `append` of itself in 100 turns, `replace` of 10 000 letters by 10 000 each, `sort` of 100 000 items, `(1..1000000000)` | It is rendered | `GuardExhausted` in under a second |
| `LIQUID.ADAPTER-5, LIQUID.VALUE-4: a long range costs only the turns it runs: $name` | `(1..1000000000)` with `break`, and with `limit: 1` | It is rendered with little fuel | One turn |

### `packages/language-adapter-liquid/src/values.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `LIQUID.TEMPLATE-1: each tag does what the table says: $name` | A template per tag, with values for each branch, two equal `when`, a `when` that assigns to the value | It is rendered | The expected text |
| `LIQUID.TEMPLATE-3: an assigned name holds its value: $name` | Before it ran, after a branch not taken, an attribute's name, a hidden loop name | It is rendered | The expected text |
| `LIQUID.VALUE-1: a template changes nothing it was given` | Frozen and unfrozen values, every filter | It is rendered | The values are as before |
| `LIQUID.VALUE-2: a lookup gives what the table says: $name` | Every row, a negative and a missing index, `constructor`, `__proto__`, `toString`, a getter, a function, a child | It is rendered | The value, or nothing |
| `LIQUID.VALUE-3: a condition is true when the table says so: $name` | Every row with every kind of value, `0`, `''`, `a and b or c` | It is rendered | The branch |
| `LIQUID.VALUE-4: a loop runs over what the statement says: $name` | Lists, ranges, texts, nil, bounds that are not integers, each argument with negative, fractional and too large values | It is rendered | The items, or the `else` |
| `LIQUID.VALUE-4: forloop counts what is left: $name` | Each member, `offset` and `limit`, a loop in a loop | It is rendered | The expected numbers |

### `packages/language-adapter-liquid/src/output.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `LIQUID.OUTPUT-1: a value is put between elements as the table says: $name` | Every row, lists in lists, `<b>` in a text | It is rendered | The exact nodes. Markup in a text is text |
| `LIQUID.OUTPUT-1: a child of several nodes moves whole when it is placed twice` | A child that is a fragment, two outputs | It is rendered | All its nodes are in the second one only |
| `LIQUID.OUTPUT-1: a child placed twice stands in the later place` | One child, two outputs | It is rendered | It is in the second one only |
| `LIQUID.OUTPUT-2: a markdown attribute is built as HTML only where the statement says: $name` | Alone, with a filter, in an attribute, a condition, `assign`, and with an equal name assigned elsewhere | It is rendered | Elements, or the plain text |
| `LIQUID.OUTPUT-2: refused elements are left out of formatted text: $name` | Each of them, nested, and `style` in an `svg` | It is rendered | Neither the element nor what is in it |
| `LIQUID.OUTPUT-2: the plain text separates blocks and joins words: $name` | Two paragraphs, `<b>a</b>b`, a list, `br`, white space | `intro` in an attribute | The exact text |
| `LIQUID.OUTPUT-3: an attribute gets its text: $name` | Outputs, `if`, `case` and `for` in a value, around attributes, no value, a name twice, `&quot;`, a list | It is rendered | The exact attributes |
| `LIQUID.OUTPUT-4: an address from a value that runs a script leaves the attribute out: $name` | Each attribute; capitals, tabs, line breaks and control characters in it, `vbscript:`, a value in two outputs | It is rendered | The element without the attribute, and the rest |
| `LIQUID.OUTPUT-4: a value is not decoded` | `&#106;avascript:x` | It is `href` | The attribute holds just that text |

### `packages/language-adapter-liquid/src/filters.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `LIQUID.FILTER-1: what a filter gets is made into its kind: $name` | Every row of the table | A filter of each kind | The expected value |
| `LIQUID.FILTER-1: an attribute without a value is nil as an argument` | One given as the `end` of `truncate` | It is applied | No `end`, not the default one |
| `LIQUID.FILTER-2: $name` | Each text filter, with an emoji, an empty text, negative and too large numbers | It is applied | The expected text |
| `LIQUID.FILTER-3: $name` | Each number filter, negative numbers, 0, halves on both sides of 0 | It is applied | The expected number, or nothing |
| `LIQUID.FILTER-4: $name` | Each list filter, an empty list, mixed kinds, equal keys, nil, and the keys `constructor`, `toString` and `__proto__` | It is applied | The expected list. Such a key gives nil |
| `LIQUID.FILTER-5: $name` | nil, `false`, an empty text and list, `0`, each with `allow_false` | `default` | The default, or the value |
| `LIQUID.FILTER-6: $name` | Every row, every directive with and without `-`, `2026-02-31`, the first and last day of a year, 0:30 and 12:30 | `date` | The expected text |
| `LIQUID.FILTER-6: no time zone changes a date` | The process in `Pacific/Kiritimati` and in `America/Adak` | The same template is rendered in both | Equal text |

### `packages/language-adapter-liquid/src/properties.test.ts` (unit)

With `fast-check`, at most 300 runs each.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `LIQUID.ADAPTER-4: any text is compiled or refused, never thrown` | Any text, and texts put together from pieces of templates | It is compiled | Code, or a `fatal` whose line and column are in the template |
| `LIQUID.OUTPUT-1, LIQUID.OUTPUT-3: no text becomes markup` | Any text as value | It stands between elements and in an attribute | The number of elements and attributes is the same for all, and the text is whole |
| `LIQUID.OUTPUT-4: an address that is set is no script address` | Texts put together from `javascript:`, white space and control characters | It is `href` | It is absent, or `new URL` gives another protocol |
| `LIQUID.ADAPTER-2: nothing of a template becomes code` | A module, and any text in a literal, a format, an attribute and a text | It is compiled | It parses, and gives that text back |

### `packages/sdk/src/execute/liquid.test.ts` (integration)

The modules are compiled by the adapter and run by `renderResolved` over JSDOM.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `LIQUID.ADAPTER-2, LIQUID.OUTPUT-1, SDK.RENDER-2: a template shows its values and children` | The template of the Summary with two children, one in each language | It is rendered | The exact HTML, the children in place |
| `LIQUID.VALUE-1, SDK.RESOLVE-3: a template reads documents and passthrough` | Two resolved documents and a grant | It is rendered | Their members |
| `LIQUID.OUTPUT-2, COMPONENTS.TREE-3: formatted text holds no refused element` | A value with a `script`, a `style` and a `template` around a text | It is rendered | None of them, and the rest of the text |
| `LIQUID.OUTPUT-4: a script address on a page is left out` | `javascript:` as a link | It is rendered | A link without `href`, and no failure |
| `LIQUID.OUTPUT-5, SDK.RENDER-1: the preview can mark a component of one element` | A node with a `nodeUid` | It is rendered | The element has `data-genoa-node` |
| `LIQUID.ADAPTER-5, SDK.RENDER-1: a spent ceiling is a node's failure` | A loop over the fuel | It is rendered | `guard-exhausted: fuel (limit <n>)`, and the rest of the page |

### `packages/core/e2e/liquid.test.ts` (e2e)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `LIQUID.J-1a, COMPONENTS.CODE-6: with two languages the author chooses one` | The dialog | `Code it here` | Both are offered, none is chosen, and choosing `liquid` creates the component |
| `LIQUID.J-1a, LIQUID.ADAPTER-2, LIQUID.OUTPUT-1, COMPONENTS.CODE-3, COMPONENTS.PUBLICATION-3: a published template is rendered by a site` | A component with a text and a slot, a page with it | It is written, published, the page built, and the site opened | The editor shows the `doc` tag. The site shows the values as text and the child in place, and no failure |
| `LIQUID.J-1b, LIQUID.ADAPTER-4, COMPONENTS.PUBLICATION-3: a misspelled variable is refused with its place` | `  <h1>{{ titel }}</h1>` on line 2 | `Publish` | `There is no variable "titel" here. (line 2, column 10)`, and nothing is published |

## Steps

1. Baseline: the unit tests of `core`, `sdk` and `language-adapter-ts`, and `node docs/tools/check-docs.mjs docs`.
2. The package with its manifest, the descriptor, and an adapter that refuses everything, so that the tests can be written against it.
3. Tests: the tests above, marked as expected failures. Another agent than the implementer writes them.
4. Code, in four commits, each of which takes the markers of its own tests away and passes everything:
   1. reading, checking and the signature: `refusals`, `bounds`, `signature`, but for the two tests in them that need a module;
   2. the module: `module`, `ceilings`, `values`, `output`, `properties`;
   3. the filters: `filters`;
   4. core, the SDK's integration test, the site and the guide.
5. Documents: the 25 statements become current, `docs/README.md` names the package, the integration test and the language, and this RFC is `auditing`.

## Verification

```bash
pnpm install
pnpm --filter @genoacms/language-adapter-liquid run test
pnpm --filter @genoacms/language-adapter-liquid run check
pnpm --filter @genoacms/sdk run test
pnpm --filter @genoacms/core run test:unit
GENOA_CONFIG=$PWD/packages/core/genoa.config/test.ts pnpm --filter @genoacms/core run check
pnpm --filter @genoacms/core run lint
node scripts/test-level.mjs integration
node docs/tools/check-docs.mjs docs   # 0 error(s)
```

The end-to-end files `liquid`, `components`, `pages` and `mcp` run against a bucket, once, when the code is ready. By hand: a template
with every tag in the code editor, in both modes, and its page in the preview.

A falsification audit of the 25 statements and a scenario audit of LIQUID.J-1a and LIQUID.J-1b are due (WORKFLOW §6.3). They are
deferred with the others.
