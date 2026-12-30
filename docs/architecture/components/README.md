---
type: architecture-index
title: Components and compositions
namespace: COMPONENTS
codes: []
verified: ea57a18c
---

# Components and compositions

## Overview

Components and compositions are GenoaCMS's composed content. A **component** is a named, typed description
of the values it accepts, its **attributes**. A **prebuilt** component's code lives in the consuming
application. A **dynamic** component's code is written in the CMS, as the body of a function, and
compiled by a language adapter. A **composition** is a tree of component nodes, each holding a value for
every attribute of its component. It can be a page of a website, a part of one, or the content of a program that
is no website (D-48). Publishing a component signs its description, and its compiled
code when it has some. Building a composition signs a tree that pins, for every node, the publication of
its component current at that moment. A consumer, through `@genoacms/sdk`, verifies both and renders.

```mermaid
flowchart LR
  user[User] & agent[Agent] --> catalog & compositions
  subgraph composed [Components and compositions]
    catalog["Component catalog<br/>what a component accepts"]
    publication["Code and publication<br/>dynamic code, undo, signed releases"]
    compositions["Compositions and the composition editor<br/>trees of component nodes"]
    build["Building and previewing<br/>signed trees, live drafts"]
  end
  catalog --> publication
  publication -->|published components| compositions
  compositions --> build
  publication -->|pinned publications| build
  build -->|signed documents, drafts| site[Consuming site]
  publication -->|a body, for its code| liquid[Liquid language adapter]
  publication -->|a body, for wasm| wasm[WebAssembly target]
  publication -->|signed code| site
  liquid -.->|modules that run there| site
  click catalog "catalog.md"
  click publication "publication.md"
  click compositions "compositions.md"
  click build "build-and-preview.md"
  click agent "../agent-access.md"
  click site "../sdk.md"
  click liquid "../language-adapter-liquid.md"
  click wasm "../wasm.md"
```

### Documents

| Document | Covers | Statements |
| :-- | :-- | :-- |
| [Component catalog](catalog.md) | CATALOG | 15 |
| [Component code and publication](publication.md) | CODE, HISTORY, PUBLICATION | 17 |
| [Compositions and the composition editor](compositions.md) | COMPOSITION | 25 |
| [Building and previewing a composition](build-and-preview.md) | TREE, PREVIEW | 11 |

### Use cases

```mermaid
flowchart LR
  user[User]
  site[Consuming site]
  subgraph core [GenoaCMS core]
    J-1([Describe a component])
    J-2([Code a dynamic component])
    J-3([Publish a component])
    J-4([Delete a component])
    J-5([Put a composition together])
    J-6([Build a composition])
    J-7([Delete compositions])
    J-8([Set a composition's webhooks])
    J-9([Preview a saved composition])
    J-10([Organize a composition's node tree])
  end
  user --- J-1 & J-2 & J-3 & J-4 & J-5 & J-6 & J-7 & J-8 & J-9 & J-10
  J-6 --- site
  J-9 --- site
  J-3 --- site
  J-5 -. includes .-> J-3
```

| # | Use case | Actors | Ways it runs |
| :-- | :-- | :-- | :-- |
| J-1 | Describe a component | User | [J-1a](catalog.md#componentsj-1a--a-user-registers-a-component-and-gives-it-attributes) A user registers a component and gives it attributes<br/>[J-1b](catalog.md#componentsj-1b--a-user-undoes-and-redoes-a-change-of-the-header) A user undoes and redoes a change of the header<br/>[J-1c](catalog.md#componentsj-1c--a-user-limits-a-document-reference-to-some-collections) A user limits a document reference to some collections<br/>[J-1d](catalog.md#componentsj-1d--a-user-sets-prop-names-on-a-component) A user sets prop names on a component |
| J-2 | Code a dynamic component | User | [J-2a](publication.md#componentsj-2a--a-user-codes-a-dynamic-component) A user codes a dynamic component<br/>[J-2b](publication.md#componentsj-2b--a-user-leaves-the-code-editor-with-unsaved-changes) A user leaves the code editor with unsaved changes<br/>[J-2c](publication.md#componentsj-2c--two-editors-save-the-same-body) Two editors save the same body<br/>[J-2d](publication.md#componentsj-2d--an-author-adds-a-target) An author adds a target |
| J-3 | Publish a component | User, Consuming site | [J-3a](publication.md#componentsj-3a--a-user-publishes-a-dynamic-component) A user publishes a dynamic component<br/>[J-3b](publication.md#componentsj-3b--the-language-adapter-refuses-the-body) The language adapter refuses the body<br/>[J-3c](publication.md#componentsj-3c--a-user-publishes-a-prebuilt-component) A user publishes a prebuilt component<br/>[J-3d](publication.md#componentsj-3d--publishing-refuses-a-component-with-an-unqualified-prop-name) Publishing refuses a component with an unqualified prop name |
| J-4 | Delete a component | User | [J-4a](catalog.md#componentsj-4a--a-user-deletes-a-component) A user deletes a component<br/>[J-4b](catalog.md#componentsj-4b--a-published-composition-pins-the-component) A published composition pins the component<br/>[J-4c](catalog.md#componentsj-4c--a-user-deletes-several-components-at-once) A user deletes several components at once |
| J-5 | Put a composition together | User | [J-5a](compositions.md#componentsj-5a--a-user-creates-a-composition-from-a-published-component) A user creates a composition from a published component<br/>[J-5b](compositions.md#componentsj-5b--a-user-arranges-the-compositions-nodes) A user arranges the composition's nodes<br/>[J-5c](compositions.md#componentsj-5c--a-user-undoes-and-redoes-a-composition) A user undoes and redoes a composition<br/>[J-5d](compositions.md#componentsj-5d--a-user-references-documents-on-a-composition) A user references documents on a composition<br/>[J-5e](compositions.md#componentsj-5e--an-author-edits-a-working-composition-draft-across-nodes-and-saves-in-one-round-trip) An author edits a working composition draft across nodes and saves in one round trip<br/>[J-5f](compositions.md#componentsj-5f--a-component-does-not-fit) A component does not fit |
| J-6 | Build a composition | User, Consuming site | [J-6a](build-and-preview.md#componentsj-6a--a-user-builds-a-composition-and-a-consuming-site-reads-it) A user builds a composition, and a consuming site reads it<br/>[J-6b](build-and-preview.md#componentsj-6b--a-user-builds-a-composition-that-lists-webhook-urls-and-every-consuming-site-is-told) A user builds a composition that lists webhook URLs, and every consuming site is told<br/>[J-6c](build-and-preview.md#componentsj-6c--a-webhook-fails-and-the-build-succeeds-and-says-so) A webhook fails, and the build succeeds and says so |
| J-7 | Delete compositions | User | [J-7a](compositions.md#componentsj-7a--a-user-deletes-compositions) A user deletes compositions |
| J-8 | Set a composition's webhooks | User | [J-8a](compositions.md#componentsj-8a--a-publisher-sets-a-compositions-webhook-urls) A publisher sets a composition's webhook URLs<br/>[J-8b](compositions.md#componentsj-8b--a-url-whose-origin-the-policy-does-not-list-is-refused) A URL whose origin the policy does not list is refused |
| J-9 | Preview a saved composition | User, Consuming site | [J-9a](build-and-preview.md#componentsj-9a--a-user-sees-the-composition-in-the-consuming-site-while-editing-it) A user sees the composition in the consuming site while editing it<br/>[J-9b](build-and-preview.md#componentsj-9b--no-draft-can-be-built-or-the-site-refuses-one) No draft can be built, or the site refuses one<br/>[J-9c](build-and-preview.md#componentsj-9c--a-preview-url-that-is-not-http-or-https-or-that-holds-credentials-is-refused-and-one-stored-is-not-framed) A preview URL that is not `http:` or `https:`, or that holds credentials, is refused, and one stored is not framed |
| J-10 | Organize a composition's node tree | User | [J-10a](compositions.md#componentsj-10a--an-author-duplicates-and-moves-a-node-through-the-tree-outline) An author duplicates and moves a node through the tree outline |

### Where things are stored

```mermaid
flowchart LR
  registrar[Registrar] -->|CATALOG| headers[("components/headers/&lt;uid&gt;.json<br/>and its .history")]
  editor[Code editor] -->|CODE| dynamic[("components/dynamic/&lt;uid&gt;/data.json<br/>and history.json")]
  headers & dynamic --> publish["Publish: the language adapter analyzes<br/>and compiles a dynamic body (PUBLICATION-3)"]
  publish -->|PUBLICATION| publications[("components/public/&lt;uid&gt;/&lt;publicationId&gt;.json<br/>signed, written once")]
  publish -->|PUBLICATION| pointer[("components/publications/&lt;uid&gt;.json<br/>pointer, rewritten")]
  compositions[Composition editor] -->|COMPOSITION| entries[("compositions/entries/&lt;name&gt;<br/>draft tree, with history")]
  entries --> build[Build]
  pointer -->|current publications| build
  build -->|TREE| readables[("compositions/readables/&lt;name&gt;<br/>signed tree, pins publications")]
  build -->|TREE| builds[("compositions/builds/&lt;name&gt;<br/>digest of the contents built (PREVIEW-5)")]
  publications & readables --> consumer["Consumer: @genoacms/sdk<br/>verifies both, renders"]
  compositions -.->|"PREVIEW: a draft signed in the browser,<br/>posted to the site in the editor's frame,<br/>stored nowhere"| consumer
```

Every path is under `.genoacms/` in the default bucket. Out of scope, and specified elsewhere or not yet at all: the
attribute vocabulary's types, which `@genoacms/internal/attributes` declares and this document
quotes; the language adapter contract and the static analysis ruleset (`@genoacms/internal`,
RFC-0011); the security policy that supplies the guard ceilings and the allowed origins; signing
keys, the key registry and the envelope ([`signing.md`](../signing.md)); the grant model behind the
permissions named here ([`authorization.md`](../authorization.md)); the
consumer SDK's verification and rendering, and how a site receives a draft ([`sdk.md`](../sdk.md) SDK.PREVIEW); the storage browser that answers file
pickers ([`storage.md`](../storage.md)).

## Specification

None.

## Decisions

None.
