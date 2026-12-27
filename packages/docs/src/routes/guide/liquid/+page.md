---
title: Components in Liquid
---

A component can be written as a **Liquid template**: HTML with values and simple logic in it, and no
JavaScript. GenoaCMS translates the template into a JavaScript module when you publish the component,
and signs it like any other. A consuming site needs nothing new to show it, and no Liquid reaches the
browser.

A template shows values. It has no event handlers, no requests and no scripts. A component that needs
one is written in TypeScript.

## Setting it up

Install `@genoacms/language-adapter-liquid` and add it to `languages.providers`. The list can hold
TypeScript too:

```ts
// genoa.config/languages.ts
import { languageProvider } from '@genoacms/config'
import type {} from '@genoacms/language-adapter-ts'
import type {} from '@genoacms/language-adapter-liquid'

export const languages = {
  providers: [
    languageProvider('@genoacms/language-adapter-ts', { target: 'es2020' }),
    languageProvider('@genoacms/language-adapter-liquid', {})
  ]
}
```

The Liquid adapter takes no option.

With two languages, every new component written in the CMS must say which one it is in. The register
dialog asks, and the agent tool `create_component` needs its `language` argument. A component coded in
your app has no language here.

## Your first component

**1. Register it.** Under **Components**, register a component, choose **Code it here**, and choose
`liquid`. The language cannot be changed later.

**2. Add attributes** in the registrar, and save. The **prop name** of an attribute is the name of its
variable:

| Prop name | Type |
| :--- | :--- |
| `title` | String |
| `intro` | Markdown |
| `dark` | Boolean |
| `cards` | Components |

A prop name cannot be a word of Liquid: `and`, `blank`, `contains`, `empty`, `false`, `forloop`, `in`,
`nil`, `null`, `or` or `true`.

**3. Write the template.** Open the component's code. Above it, the editor lists the variables you
have:

```liquid
{% doc %}
  @param {string} title
  @param {markdown} intro
  @param {boolean} dark
  @param {nodes} cards
  @param {object} passthrough
{% enddoc %}
```

Type the template below that list, and save:

```liquid
<section class="hero {% if dark %}hero--dark{% endif %}">
  <h1>{{ title | upcase }}</h1>
  {{ intro }}
  <ul>
    {% for card in cards %}<li>{{ card }}</li>{% else %}<li>Nothing yet</li>{% endfor %}
  </ul>
</section>
```

**4. Publish it.** A mistake is reported here, with its line and column, and nothing is published. For
example:

```
There is no variable "titel" here. (line 2, column 10)
```

**5. Put it on a composition.** In the composition editor, create a composition with this component, fill in the values and
add children to `cards`. Then **Build** the composition.

With the title `Summer sale`, the intro `Some *text*`, `dark` on and two children, a site renders:

```html
<section class="hero hero--dark">
  <h1>SUMMER SALE</h1>
  <p>Some <em>text</em></p>
  <ul>
    <li><article>Sun hat</article></li><li><article>Towel</article></li>
  </ul>
</section>
```

See [rendering compositions in your app](/guide/consumer/) for the site.

## Variables

A template knows each attribute by its prop name, `passthrough`, the names you `assign` or `capture`,
and, inside a `for`, the loop variable and `forloop`. Any other name is refused.

| Attribute type | What the variable holds |
| :--- | :--- |
| Boolean, Number, String, Text | the value |
| Markdown | the formatted text. See [formatted text](#Formatted-text) |
| Link, Storage resource | a list of URLs, as text |
| Document reference | a list of the documents, whole |
| Components | a list of the children, already rendered |

`passthrough` is the object the consuming site grants. Nothing in a template changes any of these.

Read one member with a dot or brackets:

```liquid
{{ post.title }}            a property of a document
{{ post["title"] }}         the same
{{ posts[0].title }}        the first document; -1 is the last
{{ posts.size }}            also .first and .last
{{ buttons.first }}         the first URL of a link attribute
```

A member that is not there is nil, and nothing is reported. So a misspelled `post.titel` shows
nothing.

## Tags

| Tag | What it does |
| :--- | :--- |
| `if`, `elsif`, `else` | the first branch whose condition is true |
| `unless`, `elsif`, `else` | as `if`, with the first condition reversed |
| `case`, `when`, `else` | every `when` equal to the value; `when` values are separated by `,` or `or` |
| `for`, `else`, `break`, `continue` | a loop. `else` runs when there is nothing to loop over |
| `assign` | gives a name to a value |
| `capture` | gives a name to the text inside it. It holds no HTML element |
| `raw` | shows its content as text, with `{{` and `{%` in it |
| `comment`, `doc`, `#` | nothing |

In a condition, only `false` and nil are false. `0` and an empty text are true. The operators are
`==`, `!=`, `<`, `>`, `<=`, `>=` and `contains`, joined by `and` and `or`. These are read from the
right, and there are no parentheses. A text never equals a number.

```liquid
{% if posts == empty %}<p>No posts.</p>{% endif %}
{% if title != blank %}<h2>{{ title }}</h2>{% endif %}
```

`empty` matches an empty text, an empty list and an object without members. `blank` also matches nil,
`false` and a text of only white space. So test a member that may be missing with `blank`. Both can stand
only beside `==` or `!=`, or in a `when`.

A loop can run over a list or over a range of numbers. It takes `limit:`, `offset:` and `reversed`,
with `reversed` written first. They always apply in this order: `offset` skips, then `limit` keeps, then
`reversed` turns the rest around:

```liquid
<ol>{% for i in (1..5) reversed limit: 3 offset: 1 %}<li>{{ i }}</li>{% endfor %}</ol>
```

```html
<ol><li>4</li><li>3</li><li>2</li></ol>
```

Inside a loop, `forloop` has `index` (from 1), `index0`, `rindex`, `rindex0`, `first`, `last`,
`length` and `parentloop`.

A `number` attribute that is an end of a range needs a limit, so that nobody can ask for a billion
turns. Set **Minimum value** for the first end and **Maximum value** for the second one, in the
registrar. If a filter or a `capture` is on the way, both are needed.

## Elements

Close every element, except the void ones such as `br`, `img` and `input`. An element that opens inside
a branch or a loop must close inside it. What you write is what is built: no element is added or moved.
HTML comments are left out. `{%-`, `-%}`, `{{-` and `-}}` remove the white space beside them.

## Output

### Text

A value between elements becomes text. Markup inside a text is shown, never built:

```liquid
<p>{{ title }}</p>
```

With the title `<b>bold</b>` the composition shows those characters:

```html
<p>&lt;b&gt;bold&lt;/b&gt;</p>
```

A number or a boolean is written as JavaScript writes it. Nil, an object and a function show nothing. A
list shows each of its items, with nothing between.

### Formatted text

`{{ intro }}` between elements builds the HTML of a Markdown attribute, when no filter follows it and no
`assign`, `capture` or loop uses the same name. Scripts, styles and frames are left out.

Everywhere else, in a filter, a condition, `assign`, `capture` or an attribute, a Markdown attribute is
its plain text. So a short excerpt is safe:

```liquid
<p>{{ intro | truncate: 9 }}</p>
```

With the intro `Some *text*`:

```html
<p>Some text</p>
```

### Children

`{{ cards }}` shows all children in order. A loop wraps each one:

```liquid
<ul>{% for card in cards %}<li>{{ card }}</li>{% endfor %}</ul>
```

Children can stand only between elements: not in an attribute, not in `capture`, and in no filter except
`size`, `first`, `last` and `reverse`. A child is placed once: show it again and it moves.

### Attributes

Write values inside attributes. `if`, `unless` and `case` can also wrap whole attributes:

```liquid
<input value="{{ title }}" {% if dark %}disabled{% endif %}>
```

With the title `Say "hi"` and `dark` on:

```html
<input value="Say &quot;hi&quot;" disabled="">
```

## Filters

Filters apply from left to right. A filter with the wrong arguments is refused. Arguments in brackets can
be left out.

### Text

| Filter | Gives |
| :--- | :--- |
| `append: t`, `prepend: t` | the text with `t` after it, before it |
| `capitalize`, `downcase`, `upcase` | first letter uppercase and the rest lowercase; all lowercase; all uppercase |
| `strip` | without white space at both ends |
| `replace: a, b`, `remove: a` | every `a` replaced by `b`, or taken out |
| `slice: from, [length]` | `length` characters, 1 by default. A negative `from` counts from the end |
| `split: t` | the parts between each `t`, as a list |
| `truncate: n, [end]` | at most `n` characters. A text that was cut ends with `end` (`...`), which counts too |
| `truncatewords: n, [end]` | the first `n` words, at least 1. A text that was cut ends with `end` (`...`) |
| `url_encode` | encoded for one part of a URL |

```liquid
<p>{{ 'sun hats on sale' | truncatewords: 2 }}</p>
<a href="/search?q={{ 'sun & sand' | url_encode }}">Search</a>
```

```html
<p>sun hats...</p>
<a href="/search?q=sun%20%26%20sand">Search</a>
```

### Numbers

| Filter | Gives |
| :--- | :--- |
| `plus: n`, `minus: n`, `times: n` | the sum, difference, product |
| `divided_by: n` | the quotient, rounded down when both are whole numbers; nothing when `n` is 0 |
| `modulo: n` | the remainder; nothing when `n` is 0 |
| `round: [digits]`, `floor`, `ceil`, `abs` | rounded to `digits` decimals; rounded down; rounded up; without the sign |
| `at_least: n`, `at_most: n` | the larger, the smaller of the two |

```liquid
<p>{{ 7 | divided_by: 2 }} and {{ 1.005 | round: 2 }}</p>
```

```html
<p>3 and 1.01</p>
```

A text that is not a plain number, such as `5 €`, counts as 0.

### Lists

| Filter | Gives |
| :--- | :--- |
| `size` | the number of items, or of characters of a text |
| `first`, `last` | the first or last item |
| `join: [t]` | the items as text with `t` between, a space by default |
| `reverse`, `uniq` | reversed order; without repeated items |
| `sort: [key]` | ascending, by the member `key` when given. Numbers come before texts |
| `map: key` | the member `key` of each item |
| `where: key, [value]` | the items whose `key` equals `value`, or is true without one |

```liquid
<p>{{ 'towel,hat,towel' | split: ',' | uniq | sort | join: ', ' }}</p>
```

```html
<p>hat, towel</p>
```

With documents in `posts`:

```liquid
<ul>{% assign shown = posts | where: "public" | sort: "title" %}{% for post in shown %}<li>{{ post.title }}</li>{% endfor %}</ul>
```

### A default

`default: v` gives `v` for nil, `false`, an empty text and an empty list. With `allow_false: true`,
`false` stays.

```liquid
<p>{{ title | default: "Untitled" }}</p>
```

With an empty title:

```html
<p>Untitled</p>
```

## Dates

`date: format` accepts:

- an ISO 8601 text such as `2026-12-25` or `2026-12-25T20:30`;
- the same with `Z` or an offset. The time is shown as written, never converted;
- a number of seconds since 1970, or a JavaScript `Date`, shown in UTC;
- `'now'` or `'today'`, the moment the composition is rendered, in UTC.

Anything else, and a day that does not exist, such as `2026-02-31`, is shown unchanged. The output never
depends on the visitor's time zone or language.

The format is written in the template. It takes `%Y`, `%y`, `%m`, `%d`, `%e`, `%j`, `%H`, `%I`, `%M`,
`%S`, `%p`, `%A`, `%a`, `%B`, `%b` and `%%`, with English names. A `-` after `%` drops the leading zero or
space of a number.

```liquid
<p>{{ '2026-12-25T20:30+01:00' | date: '%-d. %-m. %Y %H:%M' }}</p>
<p>{{ '2026-12-25' | date: '%A, %B %-d' }}</p>
```

```html
<p>25. 12. 2026 20:30</p>
<p>Friday, December 25</p>
```

## What is refused when publishing

| Refused | Message |
| :--- | :--- |
| Broken Liquid or HTML, such as an unclosed element | what was expected or found |
| A tag not in the list above | `The tag "<name>" is not supported.` |
| A name the template does not know | `There is no variable "<name>" here.` |
| Assigning `passthrough` or a word of Liquid | `"<name>" is reserved and cannot be assigned.` |
| A filter not in the tables above | `There is no filter "<name>".` |
| A filter with the wrong arguments | `The filter "<name>" does not take these arguments.` |
| A date format not listed | `The date format "<format>" is not supported.` |
| `script`, `iframe`, `object`, `embed`, `link`, `base`, `meta`, `frame`, `frameset`, `style`, `svg`, `math`, `template` | `A template cannot build <<name>>.` |
| An attribute starting with `on`, and `srcdoc` | `The attribute "<name>" is not allowed in a template.` |
| `javascript:` or `vbscript:` written in `href`, `src`, `action` or `formaction` | `The attribute "<name>" may not hold a script address.` |
| Children outside their place | `"<name>" holds child components, which can stand only between elements.` |

Two more are described above: a prop name that is a word of Liquid, and a range whose end is a `number`
attribute without a limit.

A script address that comes from a value cannot be seen when publishing. That attribute is left out
when the composition is rendered, and the rest of the element stays.

## Ceilings

Each published component has limits, set by your instance's
[security configuration](/guide/config/services/#Authorization-and-security). They hold for one render
of the component.

| Ceiling | Spent by |
| :--- | :--- |
| fuel | each turn of a `for`, each list item an output, a filter or a comparison reads, and more for `sort` |
| depth | each list inside a list that is shown or filtered |
| allocation | each element, each list item a filter makes, and the length of text and formatted text produced |

A component that reaches a ceiling fails alone. The rest of the composition renders, and the site is told
`guard-exhausted`.

## Differences from Shopify's Liquid

This is Liquid for new components. Templates from a Shopify theme do not run as they are.

- There is no `render`, `include` or `section`. Give the component a Components attribute, and choose its
  children on the composition.
- Only the tags and filters on this page exist. `echo`, `liquid`, `cycle`, `tablerow`, `increment` and
  `decrement` are refused.
- There are no Shopify objects such as `product` or `shop`.
- A `limit` or `offset` that is not a number is 0.
- A date is shown as written. It is never converted to another time zone.
- `'' | split: ','` gives an empty list.
