---
type: rfc
number: 96
title: A component has targets
status: auditing
commits: [1d03b3e6, 7584051c]
audit: []
depends: [95]
architecture: [architecture/contracts/language.md, architecture/contracts/adapter-model.md, architecture/configuration.md, architecture/host.md, architecture/components/publication.md, architecture/components/catalog.md, architecture/agent-access.md, architecture/activity.md, architecture/sdk.md, architecture/language-adapter-liquid.md]
changes: [CONTRACT.LANGUAGE-1 added, CONTRACT.LANGUAGE-2 added, CONTRACT.ADAPTER-1 breaking, CONFIG.LOADER-16 breaking, CONFIG.LOADER-17 compatible, HOST.SERVICE-10 compatible, COMPONENTS.CODE-7 added, COMPONENTS.CODE-8 added, COMPONENTS.PUBLICATION-8 added, COMPONENTS.CODE-1 breaking, COMPONENTS.CODE-2 compatible, COMPONENTS.CODE-3 compatible, COMPONENTS.CODE-4 breaking, COMPONENTS.CATALOG-6 compatible, COMPONENTS.HISTORY-2 compatible, COMPONENTS.PUBLICATION-2 compatible, COMPONENTS.PUBLICATION-3 breaking, COMPONENTS.PUBLICATION-4 breaking, COMPONENTS.PUBLICATION-5 compatible, COMPONENTS.PUBLICATION-6 compatible, AGENT.TOOL-31 added, AGENT.TOOL-3 compatible, AGENT.TOOL-5 breaking, AGENT.TOOL-6 compatible, AGENT.TOOL-17 compatible, ACTIVITY.RECORD-1 compatible, SDK.PUBLICATION-1 breaking, AGENT.ENDPOINT-4 editorial, LIQUID.ADAPTER-1 compatible, LIQUID.ADAPTER-2 compatible, LIQUID.ADAPTER-3 compatible]
written-against: b74b2445
commit-subject: "feat!: a component has targets, each with a body of its own (RFC-0096)"
---

# RFC-0096: A component has targets

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

A dynamic component can be written for several platforms, one body for each, and all are published together. It prepares for components in
WebAssembly (issue #70). It also fixes COMPONENTS.F-52, by which a body saved during a publication was lost. No adapter declares a second platform yet, so an author sees nothing new until the next part.

```text
Component: Ghost skin   typescript
[ web-esmodule ]  [ wasm ]  + add target          only when there is more than one platform
┌ the signature of the chosen target ┐
└ its body                           ┘
```

An adapter declares its platforms, and says of each build whether it needs its platform:

```ts
export default defineLanguageAdapter({ language: 'typescript', platforms: ['web-esmodule'], runtime, validate })

// the runtime's answer to one compilation
{ executableCode, platformBound: true, diagnostics: [] }
```

## Specification

### Where the changes are

Each block names the statements that change in it.

```mermaid
flowchart TB
  contract["Language contract<br/>CONTRACT.LANGUAGE-1, CONTRACT.LANGUAGE-2"]
  descriptor["Adapter descriptor<br/>CONTRACT.ADAPTER-1"]
  config["Config loader and host<br/>CONFIG.LOADER-16, CONFIG.LOADER-17, HOST.SERVICE-10"]
  liquid["Liquid adapter<br/>LIQUID.ADAPTER-1, LIQUID.ADAPTER-2, LIQUID.ADAPTER-3"]
  targets["Targets of a component<br/>COMPONENTS.CODE-7, COMPONENTS.CODE-8"]
  source["Source and registrar<br/>COMPONENTS.CODE-1, COMPONENTS.CODE-2, COMPONENTS.CODE-3,<br/>COMPONENTS.CODE-4, COMPONENTS.CATALOG-6, COMPONENTS.HISTORY-2"]
  publishing["Publishing<br/>COMPONENTS.PUBLICATION-2, COMPONENTS.PUBLICATION-3, COMPONENTS.PUBLICATION-4,<br/>COMPONENTS.PUBLICATION-5, COMPONENTS.PUBLICATION-6"]
  every["Publishing every target<br/>COMPONENTS.PUBLICATION-8"]
  agent["Agent tools<br/>AGENT.TOOL-3, AGENT.TOOL-5, AGENT.TOOL-6, AGENT.TOOL-17, AGENT.ENDPOINT-4"]
  agentTargets["Targets for agents<br/>AGENT.TOOL-31"]
  activity["Activity record<br/>ACTIVITY.RECORD-1"]
  sdk["SDK<br/>SDK.PUBLICATION-1"]
  descriptor -->|platforms| config
  liquid --> descriptor
  liquid --> contract
  config -->|platforms of a language| targets
  source --> targets
  agent --> agentTargets --> targets
  source -->|records| activity
  publishing --> every
  every -->|one body and platform at a time| contract
  every -->|signed publication| sdk
  classDef new stroke:#1a7f37,stroke-width:3px
  classDef changed stroke:#9a6700,stroke-width:3px
  class contract,targets,every,agentTargets new
  class descriptor,config,liquid,source,publishing,agent,activity,sdk changed
```

The full text of the new statements is in the architecture documents. The changes to the others follow below.

| New statement | About |
| :-- | :-- |
| CONTRACT.LANGUAGE-1, CONTRACT.LANGUAGE-2 | The language adapter, and whether a build is bound to its platform |
| COMPONENTS.CODE-7, COMPONENTS.CODE-8 | Targets, and components from before them |
| COMPONENTS.PUBLICATION-8 | Publishing every target |
| AGENT.TOOL-31 | Targets in the tools |

### Decisions

COMPONENTS.D-49 (one body for each target) and CONTRACT.D-29 (the descriptor declares the platforms) hold the main ones. These are about this part.

| Decision | Reason | Cost |
| :-- | :-- | :-- |
| The chosen target stands in the address | Reload and undo keep it, and the unsaved-changes question comes without further code | Changing the target loads the screen's data again |
| A command that saves a body names its target | An agent that forgets it would overwrite the wrong body | Every agent script that saves a source changes |
| An older publication has to be published again | Reading two formats would stay in the SDK and in core for good | A site shows such a component only after publishing it and building its compositions |

### Adapters, config and host

#### CONTRACT.ADAPTER-1 · A service adapter

`LanguageDescriptor` gets a member. A descriptor without it is a type error:

```ts
interface LanguageDescriptor<O extends object> extends AdapterDescriptor<'language', O> {
  readonly language: string
  readonly platforms: readonly string[]   // what it compiles for, at least one; the first is offered first
}
```

#### CONFIG.LOADER-16 · Descriptors load from the project

A language descriptor has one more reason to be invalid, after the one about `language`:
`platforms must be a non-empty array of distinct non-empty strings`.

#### CONFIG.LOADER-17 · The manifest

The record of a language descriptor also holds `platforms`, as declared.

#### HOST.SERVICE-10 · Configured languages

> `platformsOf(language)` answers the platforms its adapter declares, in their order, read from the manifest in the same way. A language that is
> not configured fails with the message of HOST.SERVICE-5 (languages). Reading either constructs no adapter.

#### LIQUID.ADAPTER-1 · Configuring it

The descriptor declares `platforms: ['web-esmodule']`, as that of the TypeScript adapter does.

#### LIQUID.ADAPTER-2 · The module

Every answer of a compilation has `platformBound: true`, as those of the TypeScript adapter have.

#### LIQUID.ADAPTER-3 · The signature

`emitSignature` takes `{ shape, platform }` and answers what it answers today.

### Source and registrar

#### COMPONENTS.CODE-1 · A source definition

> A definition is `{ uid, language, targets }`, where `targets` is COMPONENTS.CODE-7's. A component is created with the `language` of
> COMPONENTS.CODE-6 (a component's language), and for each chosen target an empty `body`, `publishedBody` and `publishedSignature`.
> A stored definition that matches neither this nor COMPONENTS.CODE-8 (components from before targets) fails the read with
> `Invalid component definition: <uid>`.

#### COMPONENTS.CATALOG-6 · Registering a component

`createComponent({ name, type, language, targets })` takes `targets`, a list of distinct non-empty strings that only a `dynamic` component may have:

| `targets` | Outcome |
| :-- | :-- |
| platforms the language's adapter declares | the component gets them |
| absent | it gets the first declared one |
| an empty list | `{ status: 'fail', text }` with `components/target-required: …` |
| one that is not declared | `{ status: 'fail', text }` with `components/unknown-target: <platform>` |

The dialog asks `Targets` with checkboxes when the chosen language has several, the first one checked. `Create` waits for at least one.

#### COMPONENTS.CODE-2 · Opening a component's source

`/components/editor/<uid>` shows the target the address names, its body and its signature. The history depth is the component's, not the target's.

#### COMPONENTS.CODE-3 · The signature preview

The preview is the adapter's `emitSignature` of the header's attributes and the target's platform.

#### COMPONENTS.CODE-4 · Saving a body

`saveComponentRemote({ uid, target, body, version })` writes the body of that target. Two commands change the targets, and all three are
conditional on `version`:

| Call | Answer on success |
| :-- | :-- |
| `saveComponentRemote`, for a target the component has | as today |
| `addComponentTarget({ uid, target, version })` | `{ status: 'success', text: 'Target added', version }` |
| `removeComponentTarget({ uid, target, version })` | `{ status: 'success', text: 'Target removed', version }` |

| Case | Refusal, `{ status: 'fail', text }` |
| :-- | :-- |
| saving or removing a target the component does not have | `components/unknown-target: <platform>` |
| adding a target it already has | `components/target-exists: <platform>`, and its body stays |
| the cases of COMPONENTS.CODE-7 | its messages |

After adding a target the editor shows it, and after removing one it shows the first. Removing asks `Remove the target <platform> and its code?`
first. Both wait until the body shown is saved, as undo and redo do. None of this is shown while the component has one target and no other can be added.
The only target left has no `Remove target`.

#### COMPONENTS.HISTORY-2 · Saves are conditional

Its table's first row names `addComponentTarget` and `removeComponentTarget` too.

### Publishing

#### COMPONENTS.PUBLICATION-2 · No change, no publication

A dynamic component may also be published when its pointer has no `builds`, or when the platforms of `builds` are not those of its targets.
Bodies and signatures are compared target by target.

#### COMPONENTS.PUBLICATION-3 · Analysis and compilation

> For each target, the adapter analyzes `{ body, shape, platform, fetchOrigins }` and compiles
> `{ body, shape, platform, ceilings, fetchOrigins }`.

The refusal of an adapter without a platform goes, since the config does not load with one.

#### COMPONENTS.PUBLICATION-4 · The publication

An executable is COMPONENTS.PUBLICATION-8's `PublishedExecutable`, with `encoding` and `platformBound`. A dynamic component's publication has one for
each target. Building it also refuses an `encoding` other than `text` and `base64`, and a `platformBound` that is not a boolean.

#### COMPONENTS.PUBLICATION-5 · Writing a publication

The pointer of a dynamic component also holds `builds`. The definition gets `publishedBody` and `publishedSignature` for each target that was published and
that it still has. It is read again for this and written on its version, so a body or a target saved while the component was being published stays (COMPONENTS.F-52).
When it keeps changing, those two members are left as they were: the publication stands, and the component can be published once more though nothing changed.

#### COMPONENTS.PUBLICATION-6 · What publishing answers

Each warning is `{ platform?, rule, message, line? }`. `platform` is the target it is about, present when the component has several, and the screen then shows it
before the message.

### Agents, activity and SDK

#### AGENT.TOOL-3 · Creating a component

`create_component({ name, type, language?, targets? })`, with COMPONENTS.CATALOG-6's (registering a component) refusals.

#### AGENT.TOOL-5 · A component's source

`get_component_source({ uid })` and `save_component_source({ uid, version, target, body })` answer and take targets as AGENT.TOOL-31 says. Saving
returns `{ version, signature }`, the signature of that target.

#### AGENT.TOOL-6 · Publishing a component

A warning carries its `platform` as COMPONENTS.PUBLICATION-6 (what publishing answers) says.

#### AGENT.TOOL-17 · Tool permissions

`remove_component_target` needs `components:code`.

#### AGENT.ENDPOINT-4 · Tool results

The refusals of AGENT.TOOL-31 are among those an agent gets in full.

#### ACTIVITY.RECORD-1 · What is recorded

| Action | Target | Operations |
| :-- | :-- | :-- |
| `component.target.add`, `component.target.remove` | `{ component, target }` | COMPONENTS.CODE-4 (saving a body), AGENT.TOOL-31 (targets in the tools) |

An agent that adds a target by saving its body records `component.source.save` alone.

#### SDK.PUBLICATION-1 · Reading a publication

An executable is refused in two more cases, after those of today:

| Rule | Reason |
| :-- | :-- |
| `encoding` is `text` or `base64` | `executable-unknown-encoding` |
| `platformBound` is a boolean | `executable-missing-platform-bound` |

A publication from before has neither, so it is refused with the first. Which build is chosen stays as it is.

### Scenarios

COMPONENTS.J-2d (an author adds a target) is new and stands in the architecture document.

## Non-goals

- A second platform. The WebAssembly target is a later part, and until then only test adapters declare several.
- Which component may stand under which, and refusing an older publication when a composition is edited or built: COMPONENTS.COMPOSITION-25 and COMPONENTS.TREE-7, the next RFC.
- Choosing a build for each node of a composition: SDK.RESOLVE-5.
- Copying a body from one target to another.

## Critique

**Pros**
- With one platform an author sees and does nothing new.
- The registrar and the editor learn the platforms without loading a compiler.
- One publication for all targets keeps a composition's pin as simple as today.

**Cons & trade-offs**
- Every language adapter changes, one of another author too.
- After the update, every dynamic component has to be published again, and every composition built again, before a site with the new SDK shows them.
- A mistake in one target holds back the others.

**Blindspots & missed edge cases**
- Undo goes over all targets. The step undone can be of a target that is not shown, and nothing says so but the depth.
- Undoing the adding of a target removes the body written for it since. Redo brings it back.
- A component with several large bodies has a larger definition and history.
- Until the next RFC, a composition can be built with an older publication, which the site then refuses with a reason.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

**Contract.** `packages/internal/src/components/languageAdapter.d.ts` takes the shape of CONTRACT.LANGUAGE-1: `emitSignature({ shape, platform })`,
`platform` in the request of `analyze`, no `platforms`, `executableCode?: string | Uint8Array` and `platformBound: boolean`. Its long comments that
describe the old shape go. An adapter with a fatal diagnostic still answers `platformBound`.

**Config and host.** `packages/config/src/host/index.ts`:

```ts
interface Host {
  readonly languages: readonly string[]
  /** The platforms the adapter of `language` declares. Constructs nothing. */
  platformsOf: (language: string) => readonly string[]
}
```

`languageEntries` in `host/routing.ts` carries `platforms` from the manifest record. `languageReasons` in `load/descriptors.ts` adds the new reason.

**Core, the definition.** A new pure module `lib/script/components/editor/targets.ts` holds everything about targets:

```ts
interface TargetSource { body: string, publishedBody: string, publishedSignature: string }
type Targets = Record<string, TargetSource>

const emptyTarget = (): TargetSource
const chosenTargets = (requested: readonly string[] | undefined, platforms: readonly string[]): string[]   // CATALOG-6
const targetsInOrder = (targets: Targets, platforms: readonly string[]): string[]                          // CODE-7
const shownTarget = (requested: string | null, ordered: readonly string[]): string
const withTarget = (definition: ComponentDefinition, target: string, platforms: readonly string[]): ComponentDefinition
const withoutTarget = (definition: ComponentDefinition, target: string): ComponentDefinition
const withBody = (definition: ComponentDefinition, target: string, body: string): ComponentDefinition
const definitionFromBefore = (stored: DefinitionFromBefore, platforms: readonly string[]): ComponentDefinition   // CODE-8
```

They throw `ComponentCodeError` with the codes `components/target-required`, `components/unknown-target` and `components/target-exists`. Each looks a
target up with `Object.hasOwn`. The refusals keep their exact messages for agents, as the ones of the language do.

- `editor/io.ts` validates a stored definition against the new schema, then against the old one, and returns the new shape in both cases. The versioned read does the same.
- `getComponentDefinitionHistory` answers an empty history when any change of any step, in `history` or in `future`, has a `path` that does not start with `targets`. That is how a history from before is told, whoever wrote the definition last.
- `editing.server.ts` gets `addTarget`, `removeTarget` and a `target` for `saveComponentBody`. The three share one function that reads, changes, writes conditionally and records the step. Only the tool asks `saveComponentBody` to add a missing target.
- `user.server.ts` checks `components:code` and records the activity. `openUserComponentSource(ctx, reference, requested)` answers `target`, `targets` in order, `addable` and the signature of that target only.
- A target the adapter has ceased to declare gets the signature `{ text: '', diagnostics: [fatal, rule 'unknown-target'] }` from core, with the refusal's message. Publishing it is refused with exactly that message, no platform before it.

**Core, publishing.** `compilation.ts` takes a `platform` in each function. `soleTargetOf` goes. `CompiledComponent` gets `encoding` and `platformBound`: a
`Uint8Array` becomes padded base64, a string stays. In `publication/index.ts`, `build` goes through the targets in order, one after the other, so that the first
refusal is always the same. `advanceDefinition` reads the definition with its version, sets the two published members of the targets both have, and writes on that
version. When it changed meanwhile, it reads and writes again, three times at most, and after a third conflict logs a warning and answers success. Any other error propagates. A small function puts `<platform>: ` before the message of a refusal when there are several targets. `PublishedComponent.builds` is
optional in the type and its schema.

**Screens.** The editor's `load` reads `target` from the address. A new component `TargetBar.svelte` shows a link for each target, a button for each
addable platform, and `Remove target` beside them, disabled while the body is unsaved. It is not rendered with one target and nothing addable. `+page.svelte` keys the
editor by definition and target. `addComponentTarget` and `removeComponentTarget` are commands of a new `targets.remote.ts` beside `save.remote.ts`. Removing asks with `confirmationModal`, as other screens do. `Undo` and `Redo` post to `?/undo&target=<target>`, so that the address keeps it without JavaScript. After removing, the editor goes to
the first target by name and loads the data again. The dialog gets `languages: Array<{ name, platforms }>` and a new `TargetChoice.svelte`, made like `LanguageChoice.svelte`, with checkboxes.

**Tools.** `registry.server.ts` gets `targets` for `create_component`, a required `target` for `save_component_source`, and `remove_component_target`.
`save_component_source` adds the target when the component lacks it, in the same write as the body.

**SDK.** `readExecutable` in `verify/publication.ts` reads the two members. The publications of its tests get them. The shape harness of
`interop.test.ts` fills in `text` and `true` where a vector says nothing, and `generate-conformance.ts` gets a vector for each new reason.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/internal/src/components/languageAdapter.d.ts` | The contract |
| `packages/contracts/src/adapter.d.ts`, `adapter.test-d.ts` | `platforms` in the descriptor |
| `packages/config/src/load/descriptors.ts`, `load/manifest.ts`, `manifest.ts`, `host/index.ts`, `host/routing.ts` | The reason, the record, `platformsOf` |
| `packages/language-adapter-ts/src/index.ts`, `descriptor.ts`, `evidence/harness.ts` | The new shape |
| `packages/language-adapter-liquid/src/index.ts`, `descriptor.ts`, `signature.ts`, `testing/analyze.ts` | The new shape |
| `packages/core/src/lib/script/components/editor/**` | `targets.ts`, and what uses the definition |
| `packages/core/src/lib/script/components/publication/**` | Every target, `builds`, the payload |
| `packages/core/src/lib/script/components/registration.server.ts`, `componentHeader/component/types.ts`, `schemas.ts` | `targets` when registering |
| `packages/core/src/lib/script/mcp/tools/components.server.ts`, `registry.server.ts` | The tools |
| `packages/core/src/lib/script/activity/**` | The two actions, where actions are typed |
| `packages/core/src/routes/(admin)/components/editor/[componentId]/**` | The target bar, the commands, the address |
| `packages/core/src/routes/(admin)/components/registrar/**` | The dialog, and the warnings of publishing |
| `packages/core/demo/site.ts` | The `target` that saving a body now needs |
| `packages/core/src/lib/script/testing/**`, `packages/core/scripts/generate-conformance.ts`, `packages/core/evidence/**` | Definitions, pointers and publications in the new shape |
| `packages/sdk/src/verify/publication.ts`, `packages/sdk/test/**`, `packages/{svelte,react,vue}/test/compositions.ts` | The two members |
| `packages/config/src/testing/fixtures.ts` | Descriptors with `platforms` |
| `packages/docs/src/routes/guide/language-adapters/+page.md`, `guide/adapters/+page.md`, `reference/sdk/documents/+page.md`, `guide/stability/+page.md`, `reference/mcp/+page.md` | The contract, the publication, and what to do when updating |
| The test files below, and every existing test that builds a definition, an executable, a language descriptor or a call that changes, or lists the tools | The tests, and their data in the new shape |
| `.changeset/component-targets.md` | A minor for `internal`, `contracts`, `config`, `core`, `sdk` and both language adapters |

## Tests

Existing tests keep their IDs, steps and number of assertions. Their definitions, publications and calls take the new shape. The tests below are new. A **test
language** is an adapter with the platforms `first` and `second`, whose build is text for `first` and bytes for `second`, and whose `second` is not platform-bound.

### `packages/contracts/src/adapter.test-d.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.ADAPTER-1: a language descriptor without platforms is a type error` | A descriptor with `language` alone | It is type-checked | An error |

### `packages/config/src/load/loader.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONFIG.LOADER-16: a language descriptor needs platforms: $name` | None, an empty list, an empty string in it, one twice, a string | The config loads | `config/descriptor-invalid` with the exact reason |
| `CONFIG.LOADER-16: a language descriptor without its language is refused: absent, and no platforms either` | Neither member | The config loads | Both reasons, the one about `language` first |
| `CONFIG.LOADER-17: the manifest holds a language's platforms` | An adapter with two | The config loads | The record holds both, in their order |

### `packages/config/src/host/host.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `HOST.SERVICE-10: the platforms of a language are read without constructing its adapter` | A runtime that throws when loaded | `host.platformsOf` | The declared ones |
| `HOST.SERVICE-10: the platforms of a language that is not configured` | An unknown language | `host.platformsOf` | `language/not-configured: …`, listing the languages |

### `packages/language-adapter-ts/src/index.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.LANGUAGE-2: a build for web-esmodule is bound to it` | A valid body, and one with a fatal mistake | `compileBundle` | `platformBound` is `true` in both |
| `CONTRACT.LANGUAGE-1: the signature and the analysis are for a platform` | A shape | `emitSignature({ shape, platform })`, `analyze` with `platform` | What they answered before |

### `packages/language-adapter-liquid/src/module.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CONTRACT.LANGUAGE-2: a build for web-esmodule is bound to it` | A valid body, and one with a fatal mistake | `compileBundle` | `platformBound` is `true` in both |
| `CONTRACT.LANGUAGE-1: the signature and the analysis are for a platform` | A shape | `emitSignature({ shape, platform })`, `analyze` with `platform` | What they answered before |

### `packages/core/src/lib/script/components/editor/targets.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.CODE-7, COMPONENTS.CATALOG-6: the targets of a new component: $name` | Absent, one, both in the wrong order, none, an unknown one, `constructor` | `chosenTargets` | Each row of COMPONENTS.CATALOG-6, in the declared order |
| `COMPONENTS.CODE-7: targets stand in the declared order, a dropped one last` | Targets in another order, one no longer declared | `targetsInOrder` | The declared order, then the dropped one |
| `COMPONENTS.CODE-7: the shown target: $name` | Named, absent, one the component lacks | `shownTarget` | That one, or the first |
| `COMPONENTS.CODE-7: changing the targets: $name` | Adding, adding a held one, adding an unknown one, removing, removing the last, removing one it lacks | `withTarget`, `withoutTarget` | The new targets or the exact refusal, and the given definition unchanged |

### `packages/core/src/lib/script/components/editor/editing.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.CODE-7, COMPONENTS.CODE-4: saving one target leaves the other` | Two targets with bodies | The body of one is saved | Only that body changed |
| `COMPONENTS.CODE-2, COMPONENTS.CODE-7: the address names the target shown: $name` | Two targets; the second named, none, `__proto__` | The screen loads | That one with its signature, or the first |
| `COMPONENTS.CODE-7, COMPONENTS.HISTORY-1: undo brings a removed target back with its body` | Two targets, one removed | Undo, then redo | It is back with its body, then gone |
| `COMPONENTS.CODE-7, COMPONENTS.HISTORY-2: changing targets with an old version writes nothing: $name` | A definition saved since | Adding, removing | `conflict/modified-since: …`, and the stored definition is unchanged |
| `COMPONENTS.CODE-8: a definition from before is one target with an empty history` | A stored old definition and its history of three steps | It is opened | One target with the old body, depth 0 both ways |
| `COMPONENTS.CODE-8, COMPONENTS.HISTORY-1: steps from before are never applied, whatever wrote the definition last: $name` | An old definition with its history | It is saved, or published, then undone | Undo reverts only what came after, and no member `body` appears beside `targets` |
| `COMPONENTS.CODE-8, COMPONENTS.HISTORY-1: a step undone before targets existed is not redone` | An old definition whose history has steps in `future` alone | It is opened, then redone | Depth 0, and the definition is unchanged |
| `COMPONENTS.CODE-4: saving a body does not add a target` | One target of two | `saveComponentRemote` with the other | `components/unknown-target: second`, and nothing is written |
| `COMPONENTS.CODE-7: a target the adapter has ceased to declare is shown with its refusal and can be removed` | Targets `first` and `gone` | `gone` is opened, then removed | Its body, a fatal diagnostic with the refusal as signature, no call of the adapter, then `first` alone |
| `COMPONENTS.CODE-1: a definition that is neither is refused: $name` | No targets, an empty `targets`, a target without a body | It is read | `Invalid component definition: <uid>` |

### `packages/core/src/lib/script/components/publication/targets.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.PUBLICATION-8: every target is compiled with its own body, in the declared order` | Two targets, stored in the other order | The component is published | One publication with two executables in order, `text` and `base64`, and the bytes read back equal |
| `COMPONENTS.PUBLICATION-8, COMPONENTS.PUBLICATION-5: the pointer holds the builds` | The same | The pointer is read | `builds` with each platform and flag, in order |
| `COMPONENTS.PUBLICATION-8: a mistake in one target publishes nothing` | A fatal diagnostic in the second | The component is published | The message starts with `second: `, and nothing was written |
| `COMPONENTS.PUBLICATION-8: with one target a refusal is as before` | One target with a fatal diagnostic | The component is published | The message has no platform before it |
| `COMPONENTS.PUBLICATION-2: what counts as a change: $name` | Published; then a target added, removed, one body changed, one signature changed, nothing | The component is published again | Published, but refused with `Nothing has changed …` in the last case |
| `COMPONENTS.CODE-8, COMPONENTS.PUBLICATION-2: a component published before targets can be published again` | A pointer without `builds`, and an unchanged component | It is published | It succeeds, and the pointer has `builds` |
| `COMPONENTS.PUBLICATION-6: a warning names its platform among several: $name` | A warning in the second of two targets, and in the only one | The component is published | `{ platform: 'second', rule, message }`, and `{ rule, message }` |
| `COMPONENTS.CODE-7: a target the adapter has ceased to declare cannot be published` | A definition with a target `gone` | It is published | `components/unknown-target: gone`, and nothing was written |
| `COMPONENTS.PUBLICATION-5: what is saved while publishing stays: $name` | A body saved, a target added, a target removed, each while the adapter compiles | It is published | The saved state stays, with the published members of what was published, and it can be published again |
| `COMPONENTS.PUBLICATION-5: a definition that keeps changing does not fail the publication` | The definition is saved anew before each write | It is published | Success, one publication and its pointer, and the last saved body stays |

### `packages/core/src/lib/script/components/publication/payload.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.PUBLICATION-4: an executable needs a known encoding and a flag: $name` | Another encoding, none, no flag, a text for it | `buildComponentPublication` | Refused |

### `packages/core/src/lib/script/components/language.creation.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.CATALOG-6, COMPONENTS.CODE-7: creating with targets constructs no adapter` | The test language, with a runtime that throws | `createComponent` with both targets | The definition holds both, empty |
| `COMPONENTS.CATALOG-6: refused targets write nothing: $name` | None, an unknown one, one twice, one with `prebuilt` | `createComponent` | The row's answer, or `Invalid data`, and nothing is stored |

### `packages/core/src/lib/script/mcp/tools/components.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `AGENT.TOOL-31, AGENT.TOOL-5: an agent reads every target and what can be added` | One target of two | `get_component_source` | `targets` with body and signature, and `platforms: ['second']` |
| `AGENT.TOOL-31: saving a target the component lacks adds it in one step` | One target | `save_component_source` with `second` | Both are there, the answer has the signature of `second`, the depth grew by one, and one `component.source.save` is recorded |
| `AGENT.TOOL-31: removing a target takes it out in one step` | Two targets | `remove_component_target` | The other one is left, the depth grew by one, and one record is made |
| `AGENT.TOOL-3, AGENT.TOOL-31: a component is created with targets` | The test language | `create_component` with `targets` | The definition holds them, empty |
| `AGENT.TOOL-3, AGENT.TOOL-31: a component is not created with an unknown target` | The same | `create_component` with one it lacks | `isError` with the exact message, and nothing is stored |
| `AGENT.TOOL-31, AGENT.ENDPOINT-4: refusals of targets: $name` | Saving an unknown one, saving without `target`, removing the last, removing one it lacks | The tool | `isError` with the exact message, and nothing is written |
| `AGENT.TOOL-31, AGENT.TOOL-17: removing a target needs components:code` | An agent without it | `remove_component_target` | A denial |

### `packages/core/src/lib/script/activity/services.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `ACTIVITY.RECORD-1: changing targets is recorded: $action` | Two targets | One is added, one removed | The action with `{ component, target }`, on success and on failure |

### `packages/core/src/lib/script/activity/denials.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.CODE-4, ACTIVITY.RECORD-4: %s without components:code writes nothing and records the denial` | A reader | A target is added, one removed | `{ status: 'fail' }`, nothing written, one denial |
| `COMPONENTS.CODE-4: %s refuses arguments of another shape` | No UUID, an empty target, no version | The same commands | `Invalid data` |

### `packages/core/src/routes/(admin)/components/editor/[componentId]/TargetBar.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.CODE-7: with one platform there is nothing to choose` | One declared, and it is held | The editor is shown | No target bar |
| `COMPONENTS.CODE-7, COMPONENTS.CODE-4: a component left with a dropped target can be mended` | `gone` held, `first` declared | The editor is shown | `first` can be added |
| `COMPONENTS.CODE-4: targets cannot be changed while the body is unsaved` | Two targets, one addable, an edited body | The editor is shown | Adding and removing are disabled |
| `COMPONENTS.CODE-7: undo and redo keep the target shown` | Two targets, the second one shown | The editor is shown | Both forms name it |
| `COMPONENTS.CODE-4: the only target left cannot be removed` | One target, another addable | The editor is shown | No `Remove target` |
| `COMPONENTS.CODE-7, COMPONENTS.CODE-4: a target is added, then shown` | `second` can be added | It is added | The command gets uid, target and version, and the address names `second` |
| `COMPONENTS.CODE-7, COMPONENTS.CODE-4: removing asks first` | Two targets, the first one shown | Removing is declined, then confirmed | Nothing, then the command, then the target that is left |

### `packages/core/src/routes/(admin)/components/registrar/CreateComponentHeader.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.CATALOG-6, COMPONENTS.CODE-7: the dialog asks for targets, the first one checked` | A language with two | `Code it here` | Both are offered, the first checked. With none checked `Create` sends nothing, and otherwise the command gets the checked ones |
| `COMPONENTS.CATALOG-6, COMPONENTS.CODE-7: with one platform the dialog does not ask` | A language with one | `Code it here`, then `Create` | No choice, and the command gets no `targets` |

### `packages/core/src/routes/(admin)/components/registrar/[componentId]/PublishComponent.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.PUBLICATION-6: a warning is shown with its platform when it has one` | An answer with one warning that has a `platform`, and one without | It is shown | `second: ` before the first message, nothing before the other |

### `packages/sdk/src/verify/publication.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `SDK.PUBLICATION-1: a build in base64 that is bound to no platform is read as it is` | One in `base64`, its flag `false` | It is read | The executable, unchanged |
| `SDK.PUBLICATION-1: an executable needs its encoding and its flag: $name` | No `encoding`, an unknown one, no `platformBound`, a text for it | It is read | The exact reason |

### `packages/core/e2e/components.test.ts` (e2e)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.CODE-7, COMPONENTS.PUBLICATION-8: a component is published with one build, bound to the web` | A dynamic component, coded in the editor | It is published | The stored definition has `targets`, the publication one executable with `text` and `true`, and the pointer the same `builds` |

Several targets end to end come with the WebAssembly target, as COMPONENTS.J-2d. Until then the level `e2e` of COMPONENTS.CODE-7 is met for one.

## Steps

1. Baseline: the unit tests of the packages in `Files`, their type checks and lint, and `node docs/tools/check-docs.mjs docs`.
2. Tests: the tests above, marked as expected failures, by another agent than the implementer.
3. Code, in this order: contracts and `internal`, `config`, the two adapters, core's definition, core's publishing, the tools, the screens, the SDK. The markers go, and no assertion changes.
4. Documents: the statements in `changes` become current with their tests, the guide for authors of adapters, and this RFC is `auditing`.

## Verification

```bash
pnpm --filter @genoacms/contracts --filter @genoacms/config --filter @genoacms/internal run test
pnpm --filter @genoacms/language-adapter-ts --filter @genoacms/language-adapter-liquid --filter @genoacms/sdk run test
pnpm --filter @genoacms/cli --filter @genoacms/svelte --filter @genoacms/react --filter @genoacms/vue run test
pnpm --filter @genoacms/core run test:unit
GENOA_CONFIG=$PWD/packages/core/genoa.config/test.ts pnpm --filter @genoacms/core run check
pnpm --filter @genoacms/core run lint
node docs/tools/check-docs.mjs docs   # 0 error(s)
```

The end-to-end files `components`, `compositions`, `liquid`, `mcp` and `preview` run against a bucket, so they run once, when the code of RFC-0096 to RFC-0100 is ready.

A falsification audit of the statements, and a scenario audit of COMPONENTS.J-2d, are due (WORKFLOW §6.3). They are deferred with the others.
