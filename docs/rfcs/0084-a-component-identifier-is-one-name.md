---
type: rfc
number: 84
title: A component identifier is one name
status: auditing
commits: [4bcdf31f, eb50a142]
audit: []
depends: [83]
architecture: [architecture/components/README.md]
changes: [COMPONENTS.CATALOG-16 added]
commit-subject: "fix(core): a component identifier names a component and no other object (RFC-0084)"
---

# RFC-0084: A component identifier is one name

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

This is the hole of RFC-0083 in a second place, and here it needs an account. Somebody who may register
components and upload files can delete the security data of the CMS, with a component identifier such as
`../../security` (COMPONENTS.F-38). From now on, an identifier that is not a plain name names no component.

| The identifier | Before | After |
| :-- | :-- | :-- |
| one core made | works | the same |
| one with `/`, `..` or another special character | reaches other files of the default bucket | the component does not exist |

## Specification

### `architecture/components/`

#### COMPONENTS.CATALOG-16 · A component identifier is one name

A component or publication identifier counts only when it consists of ASCII letters, digits, `-` and `_`,
whether it comes in a request, from an agent or from a stored object. The identifiers core makes are such
(COMPONENTS.CATALOG-2, COMPONENTS.PUBLICATION-4).

Any other names something that does not exist. Each operation answers as it does for one, and core reads,
writes and deletes no object for it.

COMPONENTS.COMPOSITION-11 already says that a page name is never put through a path library. The published tree's path now
follows it (COMPONENTS.F-39).

### Scenarios

None changes.

## Non-goals

- Requiring a UUID. A plain name closes the hole, and a component stored under another plain name keeps working.
- Refusing `..` in the storage browser. There a name is passed on as given, and an object store takes it literally.

## Critique

**Pros**
- One check, where the paths are built, covers the screens, the forms and the agents' tools.

**Cons & trade-offs**
- Somebody with a broken link sees "does not exist", not that the identifier is malformed. That is the answer for every other unknown component.

**Blindspots & missed edge cases**
- A storage adapter over a file system would resolve `..` itself, and would need its own check for the storage browser. No such adapter exists.
- Collections and documents have their own rules for names, and the check of RFC-0083 found no such path there.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

A new module `packages/core/src/lib/script/components/identifiers.server.ts`:

```ts
/** The identifier as one segment of a path. Any other names no object, so it is not found (COMPONENTS.CATALOG-16). */
const identifierSegment = (identifier: string): string
```

- It throws `ObjectNotFoundError` for any other identifier, so that everything that tolerates an absent object treats it as one.
- Every path of a component header, a definition, their histories, a publication and its pointer is built with it.
- `toleratingAbsence` in `componentHeader/io.server.ts` takes a function in place of a promise, so that building the path is inside it.
- `readablePageTreePath` appends the name as given.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/core/src/lib/script/components/identifiers.server.ts` | `identifierSegment` |
| `packages/core/src/lib/script/components/componentHeader/io.server.ts` | Both paths, `toleratingAbsence` |
| `packages/core/src/lib/script/components/editor/io.ts` | Both paths, `deleteComponentDefinition` |
| `packages/core/src/lib/script/components/publication/io.server.ts` | Both paths, `deleteComponentPublications` |
| `packages/core/src/lib/script/components/page/tree/io.server.ts` | `readablePageTreePath` |
| `packages/core/src/lib/script/components/identifiers.server.test.ts` | The tests below |
| `packages/core/src/lib/script/components/page/tree/io.server.test.ts` | The test below |
| `.changeset/component-identifier.md` | A patch for `core` |

## Tests

### `packages/core/src/lib/script/components/identifiers.server.test.ts` (unit)

They run core's services and routes over memory storage. It holds one real component, objects of the security
folder, one below the headers' folder and one outside `.genoacms`. A planted header is one at `public/planted.json`.
`$name` is one of fourteen identifiers. Four climb out, one goes down a folder, and three are `.`, `..` and the
empty one. Five have a character that is not allowed, such as a line break or a space. One is `undefined`. Those marked † pass before the change too.

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.CATALOG-16: a planted %s header is not deleted, nor what it names` | A planted header, `dynamic` or `prebuilt`, whose `uid` is `../../security` | The component at its place is deleted | `components/no-such-component`, and every object is as before |
| `COMPONENTS.CATALOG-16: a planted header is not published, so that nothing is written where it says` | A planted header whose `uid` names the roles | It is published | The same |
| `COMPONENTS.CATALOG-16: a planted header is not changed` | A planted header | The registrar's form saves it with another name | A failure with `components/no-such-component`, and every object is as before |
| `COMPONENTS.CATALOG-16: the page of a planted header is not found` | A planted header | Its page in the registrar is opened | 404 |
| `COMPONENTS.CATALOG-16: one that $name reads as absent, and no object is asked for` | That identifier | Header, pointer, publication, definition and source are read | Absent, each in its own way |
| `COMPONENTS.CATALOG-16: one that $name writes and deletes nothing` | That identifier | Every write and delete of the three modules runs with it | The storage is asked for nothing, and every object is as before |
| `COMPONENTS.CATALOG-16: a component stored under another plain name is read` † | A component `Hero_Banner-2` | Its header is read | The header |
| `COMPONENTS.CATALOG-16: a component core made is deleted as before, and nothing else` † | A real component | It is deleted in the registrar | Its objects are gone, every other remains |

### `packages/core/src/lib/script/components/page/tree/io.server.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.COMPOSITION-11: the name %s is appended as given` | Two names with `..` | The path of its tree is built | `.genoacms/pages/readables/` and the name, unchanged |

## Steps

1. The tests above. Those without † are marked `it.fails`.
2. The code. Remove the markers. No assertion changes.
3. The changeset.
4. Make the architecture documents current.

## Verification

| Command | Expected |
| :-- | :-- |
| `pnpm --filter @genoacms/core exec vitest run src/lib/script/components` | Every test passes |
| `pnpm --filter @genoacms/core run check && pnpm run lint` | Passes |
| `node docs/tools/check-docs.mjs docs` | 0 errors |

A falsification audit covers COMPONENTS.CATALOG-16 before the RFC is `implemented`.
