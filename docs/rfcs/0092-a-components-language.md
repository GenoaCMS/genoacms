---
type: rfc
number: 92
title: A component's language
status: auditing
commits: [9349a0fb, f2bb81f5]
audit: []
depends: [94]
architecture: [architecture/components/publication.md, architecture/components/catalog.md, architecture/host.md, architecture/agent-access.md]
changes: [COMPONENTS.CODE-6 added, HOST.SERVICE-10 added, COMPONENTS.CODE-1 compatible, COMPONENTS.CATALOG-6 compatible, AGENT.TOOL-3 compatible]
written-against: f608c4bb
commit-subject: "feat(core): a component's language is chosen when it is created (RFC-0092)"
---

# RFC-0092: A component's language

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

A dynamic component can be created in any language the instance has configured. Until now it was always created in
`typescript`, so a second language adapter could be configured but never used (COMPONENTS.F-16). With one language
configured, nothing changes for anybody.

```ts
export const languages = {
  providers: [                                                  // a list: RFC-0094
    languageProvider('@genoacms/language-adapter-ts', {}),
    languageProvider('@genoacms/language-adapter-liquid', {})   // RFC-0093
  ]
}
```

```text
Register a new component
  Component name:  Hero
  ( ) Already coded in my app
  (•) Code it here
        Language:  ( ) typescript   ( ) liquid        only with several languages
```

## Specification

### Decisions

COMPONENTS.D-46 (chosen once) holds the main decision. These are about this part.

| Decision | Reason | Cost |
| :-- | :-- | :-- |
| No language is chosen beforehand when there are several | The choice cannot be changed later, so it should not be made by accident | One more click for each component |
| A language is shown by the name its adapter declares | The agents and the stored component call it so too | `typescript` is written in lowercase |
| The registrar does not ask with one language | Nobody has to learn a choice that has one answer | None |

### `architecture/host.md`

#### HOST.SERVICE-10 · Configured languages

`languages` is the list of the languages the adapters of `languages.providers` declare (HOST.SERVICE-5), in the order of the config,
read from the manifest as HOST.SERVICE-6 (the config's data) says. Reading it constructs no adapter.

### `architecture/components/publication.md`

#### COMPONENTS.CODE-1 · A source definition

Only the sentence after the type changes:

> A dynamic component is created with the `language` of COMPONENTS.CODE-6 and every other field empty.

#### COMPONENTS.CODE-6 · A component's language

Registering a dynamic component (COMPONENTS.CATALOG-6) takes its `language`, one of the languages the host has configured
(HOST.SERVICE-10). Nothing changes it afterwards. `createComponent({ name, type, language })` and the agent
tool `create_component` (AGENT.TOOL-3) take it alike:

| `type` | `language` | Outcome |
| :-- | :-- | :-- |
| `dynamic` | a configured one | the definition is created with it (COMPONENTS.CODE-1) |
| `dynamic` | absent, and one is configured | that one |
| `dynamic` | absent, and none is configured | refused with `language/not-configured: No language adapters are configured at all.` |
| `dynamic` | absent, and several are configured | refused with `components/language-required: choose one of <names, comma-separated>.` |
| `dynamic` | one that is not configured | refused with the message of `language/not-configured` (HOST.SERVICE-5) |
| `dynamic` | the empty text | refused as an invalid argument |
| `prebuilt` | any | refused as an invalid argument |

Checking it constructs no adapter. A refusal writes nothing, and to an agent it is a refusal, not an unexpected failure
(AGENT.ENDPOINT-4). The dialog that creates a dynamic component offers the languages to choose from when several
are configured, with none chosen beforehand, and does not ask when there is one. The code editor shows the component's
language.

### `architecture/components/catalog.md`

#### COMPONENTS.CATALOG-6 · Registering a component

Its first paragraph becomes this one. The table of answers gets one row:

> The remote command `createComponent({ name, type, language })` validates its argument: `name` a non-empty string, `type`
> `prebuilt` or `dynamic`, `language` a non-empty string that only a `dynamic` one may have, nothing else. It creates a header with a
> new random UUID, the given name and type, no attributes and an empty `attributeOrder`. A dynamic component also gets a source
> definition in its language (COMPONENTS.CODE-1, COMPONENTS.CODE-6).

| Case | Result |
| :-- | :-- |
| a language refused by COMPONENTS.CODE-6 | `{ status: 'fail', text }` with its message |

### `architecture/agent-access.md`

#### AGENT.TOOL-3 · Creating a component

`create_component({ name, type, language? })` registers a component as COMPONENTS.CATALOG-6 (registering a component) does, and
returns `{ uid, version }`. A refused language answers the message of COMPONENTS.CODE-6 (a component's language).

### Scenarios

COMPONENTS.J-1a (registering a component) names COMPONENTS.CODE-6 too, and its first two steps become these:

```mermaid
sequenceDiagram
  actor U as User
  participant R as Registrar
  participant S as Default bucket
  U->>R: createComponent name, type, and a language when there are several (COMPONENTS.CATALOG-6, COMPONENTS.CODE-6)
  R->>S: write the header, and a source definition when dynamic (COMPONENTS.CATALOG-1, COMPONENTS.CODE-1)
  R-->>U: Component created, uid
```

## Non-goals

- The Liquid adapter: RFC-0093.
- Changing the language of a component that exists.
- A default language in the config. It can be added later without breaking anything.
- `genoa init` asking for a language.

## Critique

**Pros**
- It is small, and useful to any adapter that is not ours.
- The refusal lists the languages, so an agent can correct itself without another tool.

**Cons & trade-offs**
- An agent or a script that creates dynamic components without a language stops working on the day a second language is configured. Adding the language is an operator's choice, and the refusal says what to do.
- Whoever picks the wrong language has to create the component again.

**Blindspots & missed edge cases**
- A language that is taken out of the config leaves its components in place. They cannot be edited or published until it is back, as today.
- An adapter whose runtime is for another language than it declares is accepted here, and fails when the signature is first emitted (HOST.SERVICE-5).
- The end-to-end run has one language until RFC-0093, so only unit tests cover the choice between several until then.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

`packages/config/src/host/index.ts`:

```ts
interface Host {
  /** The languages the configured adapters declare, in config order. Constructs nothing: `language(name)` does. */
  readonly languages: readonly string[]
}

/** HOST.SERVICE-5; without a language, only what is configured. */
export function languageNotConfigured (language: string | undefined, configured: readonly string[]): HostError
```

`languageNotConfigured` exists and is private. It takes `undefined` now, which leaves its first sentence out, and is exported from
`@genoacms/config/host`, so that core gives the same message without a copy of it.

Core, under `packages/core/src/`. The choice is one pure function in a new module, `lib/script/components/editor/languageChoice.ts`:

```ts
// COMPONENTS.CODE-6
export function chosenLanguage (requested: string | undefined, configured: readonly string[]): string
```

It throws `ComponentCodeError` with the code `language/not-configured` or `components/language-required`. That class is already a
refusal to an agent, and `createComponent` already answers it with `fail`.

- `registerUserComponent` passes the creation's `language` to `createUserComponent(ctx, name, language)`. That one asks for the permission first, then calls `chosenLanguage(language, host.languages)`, and only then writes.
- `createComponent(name, language)` and `createComponentDefinition(uid, language)` in `editor/index.ts` take the language. `'typescript'` is gone from there.
- `ComponentHeaderCreation` becomes a union: `{ name, type: 'prebuilt' }` or `{ name, type: 'dynamic', language?: string }`. `componentHeaderCreationSchema` is a `oneOf` of the same two.
- `create_component` keeps a plain object as its input schema, with `language` optional and non-empty, because MCP clients refuse a `oneOf` at the top. Its handler refuses a language with `prebuilt` as `ToolRefusal('tools/invalid-arguments', 'tools/invalid-arguments: a prebuilt component has no language')`.
- The registrar's `load` answers `languages: [...host.languages]`, and its page hands them to the dialog as the prop `languages`.
- `create.remote.ts` reads its argument as `ComponentHeaderCreation`, which it has validated.
- `LanguageChoice.svelte` is new beside `ComponentTypeChoice.svelte`, and made like it: a `fieldset` with the legend `Language`, one required radio button per language, none checked. It is shown for `dynamic` when there are several.
- The dialog sends `language` only when it was asked for. Switching to `prebuilt` forgets it.
- `ComponentBodyEditor.svelte` shows `definition.language` beside the name, as small text.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/config/src/host/index.ts` | `languages`, and the exported message |
| `packages/core/src/lib/script/components/editor/languageChoice.ts` | New: the choice |
| `packages/core/src/lib/script/components/editor/index.ts`, `editor/user.server.ts`, `registration.server.ts` | They pass the language |
| `packages/core/src/lib/script/components/componentHeader/component/types.ts`, `schemas.ts` | The union |
| `packages/core/src/lib/script/mcp/tools/registry.server.ts`, `components.server.ts` | The tool |
| In `packages/core/src/routes/(admin)/components/registrar/`: `+page.server.ts`, `+page.svelte`, `create.remote.ts`, `CreateComponentHeader.svelte`, `LanguageChoice.svelte` | `load`, the page, the command, the dialog and the choice |
| `packages/core/src/routes/(admin)/components/editor/[componentId]/ComponentBodyEditor.svelte` | The language is shown |
| `packages/docs/src/routes/guide/language-adapters/+page.md` | How a component gets its language |
| The test files below | The tests below |
| `.changeset/component-language.md` | A minor for `core` and `config` |

## Tests

### `packages/config/src/host/host.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `HOST.SERVICE-10: languages are what the adapters declare, in the order of the config, and reading them constructs nothing` | Two languages | `host.languages` | Both in the order of the config, and no runtime was loaded |
| `HOST.SERVICE-10: a changed manifest shows at the next read` | A host | A provider is added to the manifest | `host.languages` has it |

### `packages/core/src/lib/script/components/editor/languageChoice.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.CODE-6: the language of a new component: $name` | One, none and several configured; a configured one, an absent one, and an unknown one asked for | `chosenLanguage` | Each `dynamic` row of the table with its exact message |
| `COMPONENTS.CODE-6: a name every object has is not a language: $name` | `constructor` and `__proto__` | `chosenLanguage` | `language/not-configured` |

### `packages/core/src/lib/script/components/language.creation.test.ts` (unit)

The host has the languages `typescript` and `other`. `other` has a runtime that throws when it is loaded.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.CODE-6, COMPONENTS.CODE-1: the definition is stored with the chosen language, and no adapter is constructed` | — | `createComponent` with `other` | The stored definition has `language: 'other'` and three empty fields |
| `COMPONENTS.CODE-6, COMPONENTS.CATALOG-6: a refused language writes nothing: $name` | Absent, and unknown | `createComponent` | `{ status: 'fail', text }` with the message, and no component object is stored |
| `COMPONENTS.CATALOG-6: an argument with a wrong language is invalid: $name` | `''`, a number, and one with `prebuilt` | `createComponent` | `Invalid data`, and nothing is stored |
| `COMPONENTS.CODE-6, COMPONENTS.CATALOG-11: the permission comes before the language` | A user who may not register | `createComponent` with an unknown language | `PermissionDeniedError` |
| `COMPONENTS.CODE-6: saving and publishing keep the language` | A stored component in `typescript` | Its body is saved and it is published | The definition still has its language |

### `packages/core/src/lib/script/mcp/tools/components.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `AGENT.TOOL-3, COMPONENTS.CODE-6: an agent creates a component in a language` | Two languages | `create_component` with one | `get_component_source` answers that language |
| `AGENT.TOOL-3, AGENT.ENDPOINT-4, COMPONENTS.CODE-6: an empty language is a refusal` | `''` | `create_component` | `tools/invalid-arguments`, and nothing is written |
| `AGENT.TOOL-3, AGENT.ENDPOINT-4, COMPONENTS.CODE-6: a refused language is a refusal: $name` | Absent with two languages, unknown, and one with `prebuilt` | `create_component` | `isError` with the exact message, without a reference, and nothing is logged as a failure |

### `packages/core/src/routes/(admin)/components/registrar/CreateComponentHeader.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.CODE-6: with several languages the dialog asks, with none chosen` | Two languages | `Code it here` is chosen | Both are offered, none is checked, and `Create` sends nothing until one is |
| `COMPONENTS.CODE-6: the chosen language is sent` | Two languages, one chosen | `Create` | The command gets the name, `dynamic` and the language |
| `COMPONENTS.CODE-6: with one language the dialog does not ask` | One language | `Code it here`, then `Create` | No choice is shown, and the command gets no language |
| `COMPONENTS.CODE-6, COMPONENTS.CATALOG-6: a prebuilt component has no language` | A language was chosen | `Already coded in my app`, then `Create` | The choice is gone, and the command gets no language |

### `packages/core/src/routes/(admin)/components/editor/[componentId]/ComponentBodyEditor.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.CODE-6: the code editor shows the component's language` | A definition in `other` | It is shown | `other` stands beside the name |

### `packages/core/e2e/components.test.ts` (e2e)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.J-1a, COMPONENTS.CODE-6: the code editor shows the language a component was created in` | A dynamic component, registered in the dialog | Its code is opened | The editor shows `typescript` |

## Steps

1. Baseline: the unit tests of `config` and `core`, and `node docs/tools/check-docs.mjs docs`.
2. Tests: the tests above, marked as expected failures where they fail today. The test that saving keeps the language, and the one of the dialog with one language, may hold already. Another agent than the implementer writes them.
3. Code: the host, then core's service, then the tool, then the pages. The markers go, and no assertion changes.
4. Documents: the five statements become current, COMPONENTS.F-16 is closed, and this RFC is `auditing`.

## Verification

```bash
pnpm --filter @genoacms/config run test
pnpm --filter @genoacms/core run test:unit
GENOA_CONFIG=$PWD/packages/core/genoa.config/test.ts pnpm --filter @genoacms/core run check
pnpm --filter @genoacms/core run lint
node docs/tools/check-docs.mjs docs   # 0 error(s)
```

`components.test.ts` runs against a bucket, so it runs once, when the code is ready.

A falsification audit of the five statements, and a scenario audit of COMPONENTS.J-1a, are due (WORKFLOW §6.3). They are deferred with
the others.
