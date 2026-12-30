---
title: The attribute vocabulary
---

An **attribute** is one value a component accepts. This page is the vocabulary: what an attribute
declares, what a value may be, and which of it a consumer is expected to read.

It is a contract **between three packages** — a language adapter emits these shapes by reading a
component's source, the CMS validates, stores and signs them, and a client SDK reads them to render.
That is why it is defined once, in `@genoacms/internal`, rather than in any one of them.

## An attribute is a meta-schema

```ts
interface Attribute {
  uid: string        // stable identity, preserved across re-analysis
  name: string       // derived from the component's parameter name
  type: AttributeType
  schema: MetaSchema // everything about the value, in JSON Schema terms
}
```

Everything about the value lives **inside `schema`, and nothing beside it**. Earlier revisions
carried flat siblings — a `maxLength` next to `schema.maxLength`, a `maxComponents` next to
`maxItems` — which is two places for one fact.

:::caution[Inside a signed payload, two places for one fact is a correctness hazard]
The two can disagree, and the signature attests to both. There is then no way to say which one the
publisher meant.
:::

## An unset constraint is an absent key

Optional constraints are **omitted** when unset — never `null`, never `undefined`, never an empty
value.

Payloads are signed over their RFC 8785 canonical form, and `{"minimum":null}` and `{}` canonicalize
to different bytes. Two producers disagreeing about which to write make the same component sign two
ways, and neither signature is wrong.

## The types

| `type` | Value in a composition's `data` | Schema |
| :--- | :--- | :--- |
| `boolean` | `boolean` | `BooleanMetaSchema` |
| `number` | `number` | `NumberMetaSchema` |
| `string` | `string` | `StringMetaSchema` |
| `text` | `string` | `StringMetaSchema` |
| `markdown` | `string` | `StringMetaSchema` |
| `link` | `string[]` | `LinksMetaSchema` |
| `storageResource` | `string[]` | `StorageResourcesMetaSchema` |
| `documentReference` | `DocumentReference[]` | `DocumentReferenceMetaSchema` |
| `components` | `ReadableCompositionNode[]` | `ComponentsAttributeMetaSchema` |

`string`, `text` and `markdown` share one schema and differ in how the CMS **edits** them — a
single line, a textarea, a markdown editor. To a consumer all three arrive as a string, and what
differs is what is inside it.

Every schema carries `title`, `description` and `required`.

### `title` is the name a composition's data is keyed by

This is the field that matters most to a consumer, and it is easy to miss.

```js
node.data[publication.attributes[uid].schema.title]
```

Not `attribute.name`, which is the attribute's **prop name**: the key a prebuilt component receives
the value under, and the parameter name of a dynamic one. `attributeNames(publication)` answers the
composition-data keys of a dynamic component in parameter order, `attributeProps(publication)` answers the
`{ name, key }` pairs of a prebuilt one, and `genoa.composition` goes further and hands back the values
themselves already bound.

### Numbers

```ts
interface NumberMetaSchema {
  type: 'number'
  title: string
  description: string
  minimum?: number
  maximum?: number
  multipleOf?: number
  decimalPlaces?: number
  required: boolean
  default?: number
}
```

`decimalPlaces` is a **non-standard keyword, kept deliberately**. It is not a duplicate of
`multipleOf`: that constrains the *value*, while this is display precision. A component may accept
any real number and still wish to render two decimals, so a step of `0.01` and a precision of `2` are
different statements that can legitimately disagree. Deriving one from the other would silently
change rendering for any component that set a step without a precision.

JSON Schema permits unknown keywords and JCS canonicalizes any JSON, so nothing downstream is harmed.

### Strings

```ts
interface StringMetaSchema {
  type: 'string'
  title: string
  description: string
  minLength?: number
  maxLength?: number
  pattern?: string
  format?: string
  required: boolean
  default?: string
}
```

### Links

A link is either external or internal, and the discriminant is explicit:

```ts
type LinkAttributeValue =
  | { isExternal: true, url: string }
  | { isExternal: false, compositionName: string }
```

Stated rather than inferred from which field is present, so a link with neither is malformed rather
than quietly external.

### Storage resources

```ts
interface StorageResourceValue {
  bucket: string
  name: string
}
```

Declared structurally rather than imported from `@genoacms/contracts`, which depends on this
package — importing back would be a cycle.

### Document references

Documents of your own database, chosen by the author. The value in a composition's `data` names them and
holds none of their contents:

```ts
interface DocumentReference {
  collection: string
  id: string
}

interface DocumentReferenceMetaSchema {
  type: 'array'
  title: string
  description: string
  items: {
    type: 'object'
    properties: {
      collection: { type: 'string', minLength: 1, enum?: string[] }
      id: { type: 'string', minLength: 1 }
    }
    required: ['collection', 'id']
    additionalProperties: false
  }
  uniqueItems: true
  minItems?: number
  maxItems?: number
  required: boolean
}
```

`items.properties.collection.enum`, when present, is the set of collections the attribute accepts.

A component is handed the **documents**, not the references: you give `hoistGenoa` one resolver per
collection, and the SDK calls it. See
[compositions that reference documents](/guide/consumer/#Compositions-that-reference-documents).

### Components

A slot. The value in a composition's `data` is an **array of nested composition nodes**, each with its own pin, and
the SDK resolves them depth first: a parent is handed its slot already rendered.

```ts
interface ComponentsAttributeMetaSchema {
  type: 'array'
  title: string
  description: string
  items: { type: 'string', enum?: string[] }
  default?: string[]
  minItems?: number
  maxItems?: number
  required: boolean
}
```

`items.enum`, when present, is the set of component names this slot accepts.

## What a consumer is expected to read, and what it is not

A consumer reads each attribute's **title**, which keys a composition's data, and its **prop name** — and,
if it wants to describe the component in its own interface, `description`.

It is **not** expected to re-check constraints. `minLength`, `maximum`, `pattern` and the rest are
the CMS's validation vocabulary, enforced when a value is authored. A renderer receives values that
have already been resolved, and re-checking a constraint the CMS enforced would be a second opinion
nobody asked for — one that would reject a composition for a rule that changed after it was published.

The SDK reflects this: `readPublication` reads attributes only far enough to find their names, and
passes over everything else.

## Attributes and renaming

`uid` is what survives a rename: re-analysing a component keeps the uid, so compositions that already store
values under the old arrangement keep working.

The **title** is what a composition's data is keyed by, which is why the CMS refuses to save two attributes
with the same title. `attributeNames` and `attributeProps` enforce the same rule at read time and
refuse a publication with a duplicate title, an attribute with no title, or an `attributeOrder`
entry naming an attribute that is not described.

`attributeProps` also refuses a prop name that does not qualify: it must start with an ASCII letter,
contain only ASCII letters, digits or `_`, be unique in the component, and not be reserved.
