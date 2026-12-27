---
type: architecture
title: Consumer demos
namespace: DEMOS
codes: [ARTIFACT, SITE, CONTENT, DEPLOYMENT]
verified: ea57a18c
---

# Consumer demos

## Overview

Four sites show the same composition, built in GenoaCMS, each with another framework: SvelteKit, React, Vue
and plain JavaScript. They exist to show how a site uses the SDK, and that the browser verifies
everything it shows. Each holds only the instance's root public key.

```mermaid
flowchart LR
  browser[Visitor's browser]
  author[Composition editor of the CMS]
  subgraph hosting [Firebase Hosting]
    svelte[genoacms-demo-svelte]
    static["genoacms-demo-react,<br/>genoacms-demo-vue,<br/>genoacms-demo-vanilla"]
  end
  subgraph functions [Firebase functions]
    demoSvelte["demoSvelte<br/>renders on the server"]
    artifacts["artifacts<br/>serves published documents"]
  end
  sdk[SDK, linked into each site]
  bucket[(The instance's private bucket)]
  browser --> svelte & static
  svelte -->|what is no file| demoSvelte
  static -->|/artifacts/**| artifacts
  demoSvelte & artifacts -->|"published documents only (ARTIFACT-1)"| bucket
  author -.->|signed drafts| browser
  browser -->|verifies and renders with| sdk
  click sdk "sdk.md"
```

| Package | Holds |
| :-- | :-- |
| `demo-svelte`, `demo-react`, `demo-vue`, `demo-vanilla` | one site each: its components, and the module that hoists the SDK |
| `demo-support` | what the sites share: reading the bucket, the settings, the sentences of a refusal, the styles, the galaxy |
| `demo-deploy` | the Firebase configuration, the two functions, the build script and the leak check |

The compositions come from the scripts of core, `packages/core/demo/` (CONTENT-1, CONTENT-2, CONTENT-3). Every package here is private: none
is published to npm.

Out of scope, and specified elsewhere: verifying, resolving and rendering a composition, and following drafts
([`sdk.md`](sdk.md)); how the composition editor sends a draft ([`components/`](components/README.md)
COMPONENTS.PREVIEW); the game in C, which shows a composition without a browser ([`wasm.md`](wasm.md) WASM.CONSUMER-2); the adapter that builds the SvelteKit demo
([`adapter-gcp/deployment.md`](adapter-gcp/deployment.md) GCP.SVELTEKIT). How the sites look is not specified.

### Use cases

```mermaid
flowchart LR
  visitor[Visitor]
  author[Author]
  operator[Operator]
  subgraph demos [Consumer demos]
    J-1([See the demo composition])
    J-2([Preview a composition in a demo])
    J-3([Publish the demo compositions])
    J-4([Deploy the demos])
  end
  visitor --- J-1
  author --- J-2
  operator --- J-3 & J-4
```

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| J-1 | See the demo composition | Visitor | |
| J-2 | Preview a composition in a demo | Author | |
| J-3 | Publish the demo compositions | Operator | |
| J-4 | Deploy the demos | Operator | |

### Open findings

Found 2026-12-25 by reading the code, unless the row says otherwise.

| # | Finding | State |
| :-- | :-- | :-- |
| F-1 | **A demo can stop working without anyone noticing.** CI builds the four sites and never opens one, so a composition that no longer renders, a wrong rewrite or a missing component shows only to a visitor. Every statement but ARTIFACT-1 and ARTIFACT-2 is unverified. | open |
| F-2 | **A page opened before its composition is published can stay "Nothing is published" for up to 10 minutes after.** The answers 404 of ARTIFACT-1 and ARTIFACT-2 name no `cache-control`, and Firebase Hosting then adds `max-age=600`. Seen on the live React and SvelteKit sites on 2026-12-25. | open |
| F-3 | **What the deployed demos read the bucket with is not what the tests run.** `demo-deploy/functions/package.json` installs `@google-cloud/storage` 7, while `demo-support`, whose compiled reader it runs, is tested with version 8. RFC-0073 raised the version in the packages it named, and this one was not among them. | open |
| F-4 | **A storage failure shows its raw message to every visitor.** The body of the answer 502 ends with the error as the storage client words it (ARTIFACT-2), which may name the bucket or the service account. | open |
| F-5 | **The two functions run on Node.js 22, whose support ends on 2027-04-30** (the Node.js release schedule). RFC-0063 moved the CMS's own deployments to 24 and left the demos out. | open |
| F-6 | **A path with a malformed `%` sequence gets no 404 from three of the four sites.** Breaks ARTIFACT-1. The function `artifacts`, and the development server of the same three sites, decode the path before they check it and do not catch the error, so `/artifacts/%` makes them throw instead of answering `Not a published document`. No document leaves the bucket. | open |

## Specification

### Serving published documents

#### DEMOS.ARTIFACT-1 · Only published documents leave the bucket

A site's `/artifacts/<path>` serves `<path>` only when it is one of these, matched whole:

| Document | Path |
| :-- | :-- |
| the key manifest | `.genoacms/keys/public.json` |
| a key file | `.genoacms/keys/public/<16 lowercase hex digits>.json` |
| a composition tree | `.genoacms/compositions/readables/<segment>` |
| a publication | `.genoacms/components/public/<segment>/<segment>.json` |

A segment is a letter or a digit, then any number of letters, digits, `.`, `_` and `-`. Letters are
those of ASCII. Any other path is answered 404 with `Not a published document`, and storage is not
asked for it. The SvelteKit site words the 404 as ARTIFACT-2 says.

- Test: `packages/demo-support/src/artifacts.test.ts` (unverified: the answer 404, and that storage is not asked; F-6)
- Level: unit

#### DEMOS.ARTIFACT-2 · What a published path answers

| Case | Status | Body | `cache-control` |
| :-- | :-- | :-- | :-- |
| The object is a publication or a key file | 200 | its bytes, as `application/json` | `public, max-age=31536000, immutable` |
| The object is a composition tree or the key manifest | 200 | its bytes, as `application/json` | `no-store` |
| Nothing is stored there | 404 | `Nothing published there` | none |
| No bucket is configured | 500 | `demo/unconfigured: GENOACMS_BUCKET must be set` | none |
| Storage cannot be read | 502 | `demo/unreachable: <the error>` | none |

A read is not retried, and a failed one does not stop the process. The document is neither parsed nor
verified on the way.

The body of an error is plain text, except on the SvelteKit site. It answers the same status and text in
SvelteKit's own form: `{ "message": "<text>" }`, or an error page for a request that prefers HTML.

- Test: `packages/demo-support/src/bucket.test.ts` (unverified: the answers 200, 404 and 500, the `cache-control` header itself, a page tree's caching, that a read is not retried, that a document passes unparsed, and SvelteKit's form)
- Level: unit

#### DEMOS.ARTIFACT-3 · The identity that reads the bucket

`GENOACMS_CREDENTIALS`, the JSON of a service account, is the identity that reads the bucket. When it is
absent or empty, the environment's own identity is used (Application Default Credentials).

- Test: unverified (no test reads with either identity)
- Level: unit

### The sites

#### DEMOS.SITE-1 · Settings

Each site is built with these variables:

| Variable | Default | Refused with |
| :-- | :-- | :-- |
| `VITE_GENOACMS_ROOT_PUBLIC_KEY` | none | `VITE_GENOACMS_ROOT_PUBLIC_KEY is not set. Copy it from the CMS, under Configuration → Keys → Root trust anchor.` when absent or empty; `VITE_GENOACMS_ROOT_PUBLIC_KEY is not base64.` |
| `VITE_GENOACMS_COMPOSITION`, the composition's name | `siteHome` | `VITE_GENOACMS_COMPOSITION is not set.` when empty |
| `VITE_GENOACMS_ORIGIN`, where documents are read from | `/artifacts` | |
| `VITE_GENOACMS_CMS_ORIGIN`, whose composition editor may preview here | empty, the preview is off | `VITE_GENOACMS_CMS_ORIGIN is not an origin such as https://cms.example.com (no path, no trailing slash).` |

A refused setting is shown as SITE-3 says.

- Test: unverified (no test reads the settings)
- Level: unit

#### DEMOS.SITE-2 · What each site gives the SDK

Each site hoists the SDK once (SDK.INIT-1) with the root public key, a source over
`VITE_GENOACMS_ORIGIN`, its prebuilt components and the grants. It registers a prebuilt component for
every prebuilt name of CONTENT-1 and CONTENT-2, and grants dynamic components `passthrough` alone:

```ts
{ THREE, galaxy }   // the three.js module, and the stage of the composition's galaxy
```

`galaxy` offers `routePoint`, `routeTangent`, `label`, `glow`, `add` and `mount`. No site grants `fetch`.

- Test: unverified (F-1)
- Level: e2e

#### DEMOS.SITE-3 · Why nothing is shown

A site that cannot show its composition shows a heading and, below it, the detail:

| Case | Heading | Detail |
| :-- | :-- | :-- |
| A setting is refused (SITE-1) | `This application is not configured yet.` | the refusal |
| Hoisting the SDK rejects | `The instance's storage could not be reached.` | `<reason>: <message>` for an `UnreachableError`, otherwise the error as text |
| The composition is `absent` (SDK.RESOLVE-4) | `Nothing is published at "<name>".` | the SDK's reason |
| The composition is `refused` | `The published page did not verify, so it was not rendered.` | the SDK's reason |
| The composition is `unreachable` | `The instance's storage could not be reached.` | the SDK's reason |
| The composition verified, and the site cannot show it | `This application cannot show the published page.` | the SDK's reason |

The plain JavaScript site shows `The page could not be rendered.` when rendering alone fails. When the composition renders
without some of its components, it shows below the composition `<n> component(s) did not run: <component> (<reason>)`,
with `; ` between components.

- Test: unverified (F-1)
- Level: unit, e2e

#### DEMOS.SITE-4 · Previewing a draft

With `VITE_GENOACMS_CMS_ORIGIN` set, the site follows the drafts that origin's composition editor posts
(SDK.PREVIEW-2). A draft of the site's composition is shown in place of the published composition, and in place of a
refusal of it (SITE-3). Without the variable, no draft is accepted.

- Test: unverified (F-1)
- Level: e2e

#### DEMOS.SITE-5 · The SvelteKit site renders twice

The server reads the composition, verifies it and answers its HTML. The browser hoists the SDK with the same
root public key, reads the composition itself, verifies it, and hydrates with what it read. The server hands it
no composition data. When `VITE_GENOACMS_ORIGIN` starts with `/`, the server reads the bucket directly, with
the answers of ARTIFACT-2: 404 is an absent document, and any other status but 200 an
`UnreachableError('fetch-failed')`. Otherwise both sides read that origin.

- Test: unverified (F-1)
- Level: e2e

### The compositions

#### DEMOS.CONTENT-1 · The small compositions

`pnpm --filter @genoacms/core run demo` signs in to a running CMS, and registers and publishes these
prebuilt components through its screens. A prop is named as its attribute.

| Component | Attributes |
| :-- | :-- |
| `demoPage` | `body` components |
| `demoSection` | `heading` string, `content` components |
| `demoCard` | `title` string, `body` text |
| `demoNote` | `text` string, `order` number |

It then creates and builds three compositions, each with a `demoPage` as its root:

| Composition | Holds |
| :-- | :-- |
| `demoHome` | nodes four levels deep, siblings, and one component used twice |
| `demoFlat` | two cards and a note, not nested |
| `demoEmpty` | an empty slot |

`demo:clean` deletes the compositions, then the components. Both use the CMS at `GENOACMS_DEMO_ORIGIN`, by default
`http://localhost:5173`, as `GENOACMS_DEMO_EMAIL` with `GENOACMS_DEMO_PASSWORD`, and fail with
`demo/missing-variable: set <name>` without one of those two.

- Test: unverified (the script is run by hand)
- Level: e2e

#### DEMOS.CONTENT-2 · The voyage site

`pnpm --filter @genoacms/core run demo:site` publishes the components below and builds the composition `siteHome` from
them, through the CMS's MCP endpoint at `GENOACMS_DEMO_ORIGIN`, by default `http://localhost:5173`, with the
agent token in the file `GENOACMS_AGENT_TOKEN_FILE` names. Without that variable it fails with
`demo/missing-variable: set GENOACMS_AGENT_TOKEN_FILE`. The `background` of `siteHero` is the object
`sagittarius-line/pillars-of-creation.webp` of the bucket `GENOACMS_DEMO_MEDIA_BUCKET`, by default
`genoacms-public`, which the script does not upload. An attribute without a type is a string. Running it again updates the
components and replaces the composition. `demo:site:clean` deletes the composition, then the components.

| Prebuilt | Attributes |
| :-- | :-- |
| `sitePage` | `brand`, `tagline`, `ctaLabel`, `ctaLink`, `body` components, `footer` text |
| `siteHero` | `eyebrow`, `heading`, `lead` text, `primaryLabel`, `primaryLink`, `secondaryLabel`, `secondaryLink`, `aside` components, `background` storageResource |
| `siteStats` | `stats` components |
| `siteStat` | `value`, `label` |
| `siteMarquee` | `text` |
| `siteSection`, `siteGalaxy` | `anchor`, `eyebrow`, `heading`, `intro` text, `content` components |
| `siteDuo` | `anchor`, `startEyebrow`, `startHeading`, `startIntro` text, `start` components, `endEyebrow`, `endHeading`, `endIntro` text, `end` components |
| `siteCarousel` | `label`, `perView` number, `items` components |
| `siteGrid` | `columns` number, `items` components |
| `siteFeature` | `tag`, `title`, `body` text |
| `siteSpeaker` | `name`, `role`, `photo`, `talk` |
| `siteAgendaItem` | `time`, `title`, `speaker`, `track` |
| `siteTicket` | `name`, `price`, `perks` text, `highlighted` boolean, `ctaLabel`, `ctaLink` |
| `siteFaq` | `question`, `answer` text |
| `siteContact` | `heading`, `lines` text, `email`, `phone` |

The dynamic ones are `siteCountdown`, `siteFareEstimator`, `siteVoyageTracker` and `siteOpenNow`.

- Test: unverified (the script is run by hand)
- Level: e2e

#### DEMOS.CONTENT-3 · The game

`pnpm --filter @genoacms/core run demo:game` publishes the components of the game in C (`wasm.md` WASM.CONSUMER-2) and builds the composition `pacman` from them, with the
same endpoint, token and refusals as CONTENT-2. A `color` is written `#rrggbb`.

| Component | Type | Attributes |
| :-- | :-- | :-- |
| `pacmanGame` | prebuilt | `player` components, `ghosts` components |
| `pacmanPlayer` | dynamic, for `wasm` | `color` string, `mouth` number: how far it opens, 0 to 1 |
| `pacmanGhost` | dynamic, for `wasm` | `color` string, `wears` components: pictures drawn on its head |
| `pacmanHat` | dynamic, for `wasm` | `color` string |
| `pacmanCrown` | prebuilt | `color` string |

The composition holds a player and three ghosts, each of another colour. The first ghost wears a hat, and the second a crown. Running it again replaces the composition, and
`demo:game:clean` deletes it, then the components.

- Test: none yet
- Level: e2e
- State: new (no RFC yet)

### Deployment

#### DEMOS.DEPLOYMENT-1 · Four sites and two functions

The Firebase project `genoacms` has one Hosting site per demo, and two functions in `europe-west3`:

| Site | Files | Rewrites, in this order |
| :-- | :-- | :-- |
| `genoacms-demo-svelte` | the client assets, and no `index.html` | everything else to `demoSvelte` |
| `genoacms-demo-react`, `genoacms-demo-vue`, `genoacms-demo-vanilla` | the built site | `/artifacts/**` to `artifacts`, everything else to `/index.html` |

`demoSvelte` runs the server that SITE-5 describes, which serves `/artifacts` itself. `artifacts` answers
as ARTIFACT-1 and ARTIFACT-2 say, to any origin.

- Test: unverified (F-1)
- Level: e2e

#### DEMOS.DEPLOYMENT-2 · No deployed demo holds a credential

The functions read the bucket with the identity they run as (ARTIFACT-3), which needs
`roles/storage.objectViewer` on it. No credential is in a site's files, in the functions' source or in their
environment, which names only the bucket, in `GENOACMS_BUCKET`.

- Test: unverified (no run inspects a deployment)
- Level: e2e

#### DEMOS.DEPLOYMENT-3 · Building the deployment

`build.sh` builds the four sites and the two functions into `packages/demo-deploy/`. It fails unless
`VITE_GENOACMS_ROOT_PUBLIC_KEY` is set. `VITE_GENOACMS_COMPOSITION` defaults to `siteHome`, `GENOACMS_BUCKET` to
`genoacms`, and `VITE_GENOACMS_ORIGIN` is always `/artifacts`. When `VITE_GENOACMS_CMS_ORIGIN` is not set,
the preview is off in every site, whatever a demo's own `.env` says.

- Test: unverified (no test runs the script)
- Level: integration

#### DEMOS.DEPLOYMENT-4 · A payload with a service account is not deployed

Before Firebase uploads a site or the functions, `leakcheck.mjs` searches every file of that payload,
outside `node_modules`, `.git` and `.firebase`, for each `GENOACMS_CREDENTIALS` of the `packages/demo-*/.env`
files. It searches for `client_email`, `private_key_id` and a part of the private key in four forms: as it is,
JSON-escaped, without whitespace, and in the base64 of the whole credential.

| Case | Exit code | Deployment |
| :-- | :-- | :-- |
| Nothing is found | 0 | goes on |
| One of them is found | 1, naming each file | stops before anything is uploaded |
| No `.env` holds a credential | 2 | stops: nothing was checked |
| A form it searches for would not match the credential it was made from | 2 | stops |
| No directory is given | 2 | stops |

- Test: unverified (no test runs the check)
- Level: integration

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-1 | The server is a pipe, and the browser verifies | ARTIFACT-2, SITE-5 | [why](demos.background.md#d-1) |
| D-2 | What may leave the bucket is a list of whole paths, not a prefix | ARTIFACT-1 | [why](demos.background.md#d-2) |
| D-3 | One allowlist and one reader, copied into the functions | ARTIFACT-1, ARTIFACT-2, DEPLOYMENT-1 | [why](demos.background.md#d-3) |
| D-4 | A missing credential means the environment's identity | ARTIFACT-3, DEPLOYMENT-2 | [why](demos.background.md#d-4) |
| D-5 | SvelteKit runs on a function, and the other three are files | SITE-5, DEPLOYMENT-1 | [why](demos.background.md#d-5) |
| D-6 | Every upload is searched for the credential itself | DEPLOYMENT-4 | [why](demos.background.md#d-6) |
| D-7 | What the sites share never calls the SDK for them | SITE-2 | [why](demos.background.md#d-7) |

## Scenarios

### DEMOS.J-1a · A visitor opens a static demo

DEPLOYMENT-1, SITE-2, ARTIFACT-1, ARTIFACT-2, SITE-3.

```mermaid
sequenceDiagram
  actor V as Visitor
  participant H as Firebase Hosting
  participant F as artifacts function
  participant S as Private bucket
  V->>H: open the site
  H-->>V: index.html and its scripts (DEPLOYMENT-1)
  V->>H: the key manifest, the composition tree, its publications (SITE-2)
  H->>F: /artifacts/** (DEPLOYMENT-1)
  F->>F: is it a published document? (ARTIFACT-1)
  F->>S: read it
  S-->>V: its bytes, not verified on the way (ARTIFACT-2)
  alt every signature verifies
    V->>V: render the composition with the site's components (SITE-2)
  else storage fails, or a document is absent or refused
    V->>V: show why, instead of the composition (SITE-3)
  end
```

### DEMOS.J-1b · A visitor opens the SvelteKit demo

DEPLOYMENT-1, SITE-5, ARTIFACT-2.

```mermaid
sequenceDiagram
  actor V as Visitor
  participant H as Firebase Hosting
  participant F as demoSvelte function
  participant S as Private bucket
  V->>H: open the site
  H->>F: no such file (DEPLOYMENT-1)
  F->>S: read the composition, verify it (SITE-5)
  F-->>V: the rendered HTML (SITE-5)
  V->>F: the same documents, through /artifacts (ARTIFACT-2)
  V->>V: verify them, and hydrate with them (SITE-5)
```

### DEMOS.J-2a · An author previews a composition in a demo

SITE-4.

```mermaid
sequenceDiagram
  actor A as Author
  participant E as Composition editor
  participant D as Demo, in the editor's frame
  A->>E: open a composition whose preview URL is the demo
  E->>D: a signed draft
  D->>D: verify it, and show it in place of the published composition (SITE-4)
  D-->>A: the draft, also of a composition never published (SITE-4)
```

### DEMOS.J-3a · An operator publishes the demo compositions

CONTENT-1, CONTENT-2, CONTENT-3.

```mermaid
sequenceDiagram
  actor O as Operator
  participant P as Script
  participant C as CMS
  alt the small compositions
    O->>P: demo, with an email and a password
    P->>C: register and publish the components, on the screens (CONTENT-1)
    P->>C: build demoHome, demoFlat and demoEmpty (CONTENT-1)
  else the voyage site
    O->>P: demo:site, with an agent token
    P->>C: register and publish the components, over MCP (CONTENT-2)
    P->>C: replace and build siteHome (CONTENT-2)
  else the game in C
    O->>P: demo:game, with an agent token
    P->>C: publish the components, their bodies for wasm (CONTENT-3)
    P->>C: replace and build pacman (CONTENT-3)
  end
```

### DEMOS.J-4a · An operator deploys the demos

DEPLOYMENT-2, DEPLOYMENT-3, DEPLOYMENT-4.

```mermaid
sequenceDiagram
  actor O as Operator
  participant B as build.sh
  participant L as leakcheck.mjs
  participant G as Firebase
  O->>B: the root public key
  B-->>O: four sites and two functions (DEPLOYMENT-3)
  O->>G: firebase deploy
  loop each site, and the functions
    G->>L: the files about to be uploaded (DEPLOYMENT-4)
    alt a credential is found, or nothing could be checked
      L-->>O: the reason, and nothing is uploaded (DEPLOYMENT-4)
    else clean
      G->>G: upload, without a credential (DEPLOYMENT-2)
    end
  end
```
