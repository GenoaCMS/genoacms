---
type: rfc
number: 100
title: A game in C
status: auditing
commits: [c40131a2, ae9115bb]
audit: []
depends: [96, 97, 98]
architecture: [architecture/wasm.md, architecture/demos.md]
changes: [WASM.CONSUMER-1 added, WASM.CONSUMER-2 added, WASM.CONSUMER-3 added, DEMOS.CONTENT-3 added]
written-against: 060d1d44
commit-subject: "feat: a game in C shows a composition (RFC-0100)"
---

# RFC-0100: A game in C

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

A small Pac-Man, written in C, takes its figures from GenoaCMS. It needs no browser, no JavaScript and nothing of the SDK: it reads the signed documents, verifies them, and runs
the components built for WebAssembly (issue #70). It is the example for every program that is not a website.

```sh
pnpm --filter @genoacms/core run demo:game     # publishes the skins and the composition "pacman"
make -C packages/demo-c
packages/demo-c/build/pacman --from https://genoacms-demo-react.web.app/artifacts --root-key "$ROOT_KEY"
```

The look of a figure is a component, edited in the CMS:

```ts
// pacmanHat, for wasm; attribute: color
const picture = new Uint8Array(8 + 8 * 3 * 4)
const view = new DataView(picture.buffer)
view.setUint32(0, 8, true)      // width
view.setUint32(4, 3, true)      // height
const rgb = U32.parseInt(color.slice(1), 16)
for (let i = 0; i < 24; i++) view.setUint32(8 + i * 4, (rgb << 8) | 0xff)
return picture
```

Someone changes the colour, builds the composition, and the next game has another hat.

## Specification

The full text of WASM.CONSUMER-1 (what a native program does), WASM.CONSUMER-2 (the game), WASM.CONSUMER-3 (starting it) and DEMOS.CONTENT-3 (its composition) is in the architecture documents.
All four are new. No existing statement changes.

### Decisions

| Decision | Reason | Cost |
| :-- | :-- | :-- |
| Drawn in a terminal | No graphics library to install, and a test can look at a picture in a file | The terminal needs 152 columns, 45 rows and full colour |
| OpenSSL 3.5 or later checks the signatures | We write no cryptography, and Ubuntu 26.04 and Fedora have it | An older system cannot build the game |
| The runtime lies in the repository | It builds offline, always the same version | About 1 MB of code that is not ours |
| The documents come over HTTPS through the program `curl` | No library for one download | `curl` has to be installed |
| The composition is made by a script | The game is ready in one command, and the test uses the same skins | One more demo script |

### What the game shows

| Of the design | Where |
| :-- | :-- |
| A dynamic component for `wasm` | The player and each ghost |
| One inside another | A ghost wears a hat |
| A prebuilt component of a program | `pacmanGame`, the root |
| A prebuilt component under a module | A ghost wears a crown, drawn by C |
| Values changed without a new build of the program | Every colour, and how far the mouth opens |
| A component that misbehaves | A plain square, and the reason when the game ends |

### What a refusal looks like

```console
$ pacman --from ./copy --root-key "$ROOT_KEY"
refused: .genoacms/compositions/readables/pacman: envelope-signature-invalid
$ pacman --from ./copy --root-key "$ROOT_KEY" --composition siteHome
refused: sitePage: not-the-game
```

## Non-goals

- A library for C. The files that verify and run are written to be copied, and promise no stable interface.
- Windows. The program needs a POSIX terminal.
- Following drafts, or changes while a game runs.
- Document references: the module gets them, as WASM.MODULE-2 says, and the game has none.
- How the game plays: the maze, the points and the ghosts' moves are not specified.
- Publishing the game anywhere. It is built from the repository.

## Critique

**Pros**
- It proves that the documents can be used without our code, in another language, from their description alone.
- It exercises everything of issue #70 at once, from the editor to a program without a browser.
- Whoever writes a native consumer starts from about 3,400 lines, half of them reading and checking.

**Cons & trade-offs**
- A second implementation of the rules for documents. When a rule changes, the C program has to follow, and only its tests notice.
- The runtime has had faults with modules made to break it. Only signed modules reach it, so an author or a stolen key is needed.
- Code in C reads documents before they are verified. A mistake there is worse than one in JavaScript.

**Blindspots & missed edge cases**
- Reading memory wrongly is searched for in CI only, where the compiler's checks for it are installed. On Fedora Silverblue they are not.
- A program that stays open sees neither a revoked key nor a new composition until it starts again.
- The live CMS answers for a composition only after the demo sites are deployed again with the new paths of RFC-0095.
- A document written by another tool than the CMS, with a number such as `1.0`, is refused here and accepted by the SDK.
- A module that counts nothing, made by hand and signed, can hold the game for ever. The adapter makes none.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

**The package.** `packages/demo-c` is private and in the workspace, so that its tests run with the others. Nothing of it runs in the root `build`. `make` writes to `build/`, which is ignored.

| Unit | What it does |
| :-- | :-- |
| `json.c` | Reads a text into nodes that point into it. Strict: one value, UTF-8, no half of a surrogate pair, 512 levels at most, and no member twice, compared with its escapes read |
| `canonical.c` | Writes a node in the order of RFC 8785: members by UTF-16 units, with escapes read, tokens as written. SHA-256 of it |
| `envelope.c` | SIGNING.ENVELOPE-1, SIGNING.ENVELOPE-5, SIGNING.ENVELOPE-6, strict base64. `EVP_DigestVerify` gets the 32-byte digest as its message, and no digest name, since both algorithms are pure |
| `registry.c` | The manifest and the key files (SIGNING.REGISTRY-1, SIGNING.REGISTRY-2, SIGNING.VERIFY-1) |
| `source.c` | A document by its path, from a directory or an address |
| `composition.c` | The tree, the publications, and the nodes joined with their values |
| `arena.c`, `buffer.c`, `text.c`, `base64.c`, `blame.h` | Memory, bytes, UTF-8, strict base64, and which document or component a reason is about |
| `values.c` | A node's values as WASM.MODULE-2 writes them |
| `module.c` | WASM.MODULE-1 on wasm3: an instance, a call, checked addresses, `exhausted` |
| `run.c` | The children, then the node, by module or by a registered function |
| `game.c`, `picture.c`, `terminal.c`, `main.c` | The rules, drawing, the terminal, the options |

- Every function that can refuse returns `const char *`: `NULL`, or the reason. `main.c` turns it into the line and the exit code of WASM.CONSUMER-3.
- Memory of the documents and nodes comes from one arena that lives as long as the program, so nothing is freed by hand. Allocation failure ends the program.
- `source.c` checks each part of a path against the segment of DEMOS.ARTIFACT-1 before it uses it. A document over 16 MiB is unreachable: the limit holds while it is read, from a file and from `curl` alike.
- From an address it runs `curl` with a list of arguments and without a shell: `-q`, `-g`, `-sS`, `--proto =https,http`, `--max-time 20`, `--write-out` with `%{stderr}%{http_code}`, and `--` before the address. `-q` leaves out the settings of the user, `-g` takes the address as it is, and no redirect is followed.
- The status counts only when `curl` ended with 0, and `curl` is ended when the document is too long. The status 404 is absent, 200 a document, all else unreachable.
- `module.c` compares an address in 64 bits, so that a sum cannot wrap, and does not ask for `output` when the length is 0.
- `module.c` makes one instance for each node and keeps it. After a trap it reads `exhausted`, and never calls the instance again. The runtime's stack is 1 MiB. It sets no other limit, since those of the module hold.
- An export of WASM.MODULE-1 that is missing or of another type is `module-evaluation-failed`, as is any import. A module that cannot start is left out like one that stops: a plain square, and exit 0.
- `not-the-game` is a root that is not prebuilt, has another name, or lacks the slot `player` or `ghosts`.
- `terminal.c` draws two pixels in each character (`▀`, foreground and background colour), 15 frames a second. It restores the terminal on `q`, on `SIGINT`, `SIGTERM` and `SIGHUP`. The lines `skipped:` come after that.
- What a document holds is printed as WASM.CONSUMER-3 says. A terminal can take U+0080 to U+009F as commands too, so they are replaced like the older control characters.
- `Makefile`: `-std=c11 -O2 -Wall -Wextra -Werror` for our files, `-O2` for the runtime, whose calls need it. `openssl/opensslv.h` below 3.5 stops the build with a message. `SANITIZE=1` adds `-fsanitize=address,undefined` to our files.
- CI needs no change: `ubuntu-latest` is Ubuntu 26.04 by now, with OpenSSL 3.5, a compiler and `curl`.

**The runtime.** `vendor/wasm3/` holds the files of wasm3's `source/` at commit `28ecb9a` that the game needs, its licence, and a `README.md` with the commit and the list. Left out are WASI, the tracer and
the snapshots.

**The script.** What `demo/site.ts` does with the endpoint moves to `demo/publisher.ts`: the calls, the components, the composition, `publish` and `clean`. `site.ts` and `game.ts` give it their
content, the directory of the bodies, and the note of a publication. A component may name `targets`, and `save_component_source` gets the one it writes (RFC-0096). The bodies are `demo/game/*.body`.

**Docs.** `guide/consumer` gets "A program without a browser": the five steps of WASM.CONSUMER-1, and the game as the example. `packages/demo-c/README.md` says how to build and start it.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/demo-c/src/*.c`, `*.h`, `Makefile`, `README.md`, `package.json`, `vitest.config.ts`, `.gitignore` | New: the program |
| `packages/demo-c/vendor/wasm3/**` | New: the runtime |
| `packages/demo-c/test/digest.c` | New: reads texts, each after its length as a little-endian `u32`, and prints a line for each: the digest of its canonical form in hexadecimal, or `refused` |
| `packages/core/demo/publisher.ts`, `game.ts`, `game/**`, `site.ts` | The script |
| `packages/core/package.json` | `demo:game`, `demo:game:clean` |
| `packages/docs/src/routes/guide/consumer/+page.md` | The guide |
| `docs/README.md`, `docs/architecture/demos.md` | Placement, the test level |
| `packages/language-adapter-ts/src/sast/rules/resourceUse.ts` | `SAST-11` refuses an assignment only, not a comparison |
| The test files below | The tests |

## Tests

The tests build the program with `make`, and fail when it does not build. `CI` adds `SANITIZE=1`. Documents are signed by the helpers of the SDK's tests, and the skins are the bodies of the demo script,
compiled by the TypeScript adapter. A picture is read from `--frame`.

### `packages/demo-c/e2e/game.test.ts` (e2e)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `WASM.J-2a, WASM.CONSUMER-1, WASM.CONSUMER-2: the figures wear their skins` | The composition of DEMOS.CONTENT-3 in a directory | `--frame 0` | 152 by 88 pixels, exit 0, no `skipped:`; the colours of the player, each ghost, the hat and the crown are there |
| `WASM.CONSUMER-2: a changed colour changes the picture` | The tree built again with another colour | `--frame 0`, twice | The old colour is gone, the new one there, and all other pixels are equal |
| `WASM.CONSUMER-2: a skin gets the frame and the direction` | A skin whose colour is made of both | `--frame 0`, and a later one | The colours of both numbers |
| `WASM.J-2b, WASM.CONSUMER-2, WASM.CONSUMER-3: a skin that never ends` | An endless skin on one ghost | `--frame 3` | A plain square, the other figures as before, exit 0, and one line `skipped: … guard-exhausted: fuel (limit …)` |
| `WASM.CONSUMER-2: what is no picture is a plain square: $name` | Too few bytes, one too many, a width of 0, a width of 17 | `--frame 0` | A plain square, `not-a-picture` |
| `WASM.CONSUMER-1: an address outside the memory is never read: $name` | Modules written as bytes: an address near 2^32 with a small length, a length of 0 with such an address | `--frame 0` | A plain square and the reason, exit 0 |
| `WASM.CONSUMER-1, WASM.CONSUMER-3: a module that cannot be used: $name` | Modules that import something, lack `memory` or `exhausted`, have an `exhausted` of another type, or trap when they start | `--frame 0` | A plain square and the reason, exit 0 |
| `WASM.CONSUMER-3: a skin that calls itself without end` | One on a ghost | `--frame 0` | `guard-exhausted: depth (limit 100)` |
| `WASM.CONSUMER-1: the memory of a module may grow and move` | A text of 200,000 letters, and a skin that takes 4 MiB before its picture | `--frame 0` | The colour made of the text's length and last letter |
| `WASM.CONSUMER-1: a skin gets values of every type` | Two booleans, links, document references, a number, an empty slot | `--frame 0` | The colour the skin draws only when each is right |
| `WASM.CONSUMER-1: a child that fails is left out` | An endless hat | `--frame 0` | The ghost in its colour, without a hat, and one `skipped:` |
| `WASM.CONSUMER-1: what the program cannot run is refused: $name` | A component for the web only, an unregistered prebuilt, another root | `--frame 0` | The exact line, exit 1, and no picture |
| `WASM.CONSUMER-3: from an address` | The directory behind a server on `127.0.0.1` | `--from http://…` | The same picture; the paths asked for are the manifest, one key, the tree, the publications |
| `WASM.CONSUMER-3: an address that does not serve: $name` | 404, 500, a redirect, no server, 17 MiB with and without a length | `--from http://…` | `absent:` with 1, `unreachable:` with 3 |
| `WASM.CONSUMER-3: options: $name` | None, one unknown, a key that is not base64, one of 31 bytes, a composition `../outside`, a frame that is no number | The program is started | `usage: …`, exit 2 |
| `WASM.CONSUMER-3: without a terminal` | The output is a pipe | The program is started without `--frame` | `terminal-too-small: 152 columns and 45 rows are needed`, exit 2 |

### `packages/demo-c/e2e/documents.test.ts` (e2e)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `WASM.CONSUMER-1: a document that does not verify stops everything: $name` | One changed byte in the manifest, the tree, a publication or a key file, a revoked key, another root | `--frame 0` | `refused:` with the path and the exact reason, exit 1, and no picture |
| `WASM.CONSUMER-1: a document signed or written in another way: $name` | Each kind of document signed by the other's algorithm, one that is no envelope, base64 with bits left over or no padding, a key file with another key, algorithm or member | `--frame 0` | The code of each reason |
| `WASM.CONSUMER-1: a publication verifies even when no parameter shows its node` | A changed byte in the publication of a node under an unlisted value | `--frame 0` | `envelope-signature-invalid`, and no picture |
| `WASM.CONSUMER-1: a genuine document in another's place: $name` | An older publication at a newer path, another component's, a tree signed as another type | `--frame 0` | The exact reason |
| `WASM.CONSUMER-1: a signed document that breaks a rule: $name` | One for each rule of SIGNING.REGISTRY-1, SDK.READ-2, SDK.PUBLICATION-1 and SDK.PUBLICATION-2, but `node-uid-invalid`, which only a draft can break | `--frame 0` | The code of each reason |
| `WASM.CONSUMER-1: a node without a publication or a value` | One each | `--frame 0` | `node-unpublished`, `node-missing-attribute` |
| `WASM.CONSUMER-1, DEMOS.ARTIFACT-1: a path is never left` | A signed tree whose `uid` is `../../secrets`, a `--composition` with `/` | The program is started, on a directory and an address | `refused:`, then `usage:`, and nothing outside was asked for |
| `WASM.CONSUMER-3: an older manifest than the mark` | `--minimum-sequence 5`, a manifest of 4 | The program is started | `registry-rollback`, exit 1 |
| `WASM.CONSUMER-1: the canonical form agrees with the SDK's` | 1,000 generated values, written by `JSON.stringify`: nested, all escapes, letters outside the first 65,536, numbers of every size | `digest` on all in one start | The SDK's digests |
| `WASM.CONSUMER-1: a text that is no document is refused: $name` | A member twice, once with an escape, half a surrogate pair, two values, broken UTF-8, a number too large, 513 levels | `digest` | Refused |
| `WASM.CONSUMER-1: a damaged document never breaks the program` | 2,000 changes of a tree and a publication, with bytes replaced, cut or doubled, and 100,000 opening brackets | `digest` on all in one start, the program on 100 | Exit 0 or 1, never a signal, never a finding of the compiler's checks |
| `WASM.CONSUMER-3: a name cannot steer the terminal` | A signed component name with escape sequences, of one byte and of two | It is refused | The line holds no control character but its end |

### `packages/core/e2e/game.test.ts` (e2e)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `DEMOS.J-3a, DEMOS.CONTENT-3, WASM.J-1a, WASM.SOURCE-1: the script publishes the game, and the game shows it` | A running CMS, an agent's token | `demo:game`, the documents copied from the bucket, then `--frame 0` | Each component with its attributes and targets, exit 0, and the colours of the composition |
| `WASM.J-2a, WASM.CONSUMER-2: a colour changed in the CMS changes the game` | The same, after `set_values` and `build_composition` | `--frame 0` | The new colour |
| `DEMOS.CONTENT-3: running it again, and cleaning up` | The same | `demo:game`, then `demo:game:clean` | One composition `pacman`, then neither it nor its components |

## Steps

1. Baseline: the tests of `core` and `language-adapter-ts`, and `node docs/tools/check-docs.mjs docs`. RFC-0096, RFC-0097 and RFC-0098 are committed.
2. Tests: the tests above, marked as expected failures, by another agent than the implementer.
3. The script, with `demo:site` working as before.
4. The comparison in `SAST-11`, found here: the rule took `passthrough.length != 1` for a write, and refused it. It is a commit of its own.
5. The runtime, then the program, from `json.c` down the table. The markers go, and no assertion changes.
6. The guide and the README.
7. Documents: the four statements become current with their tests, `docs/README.md` gets the game in Placement, on a person's machine, and the compiler in the row of the level `e2e`. This RFC is `auditing`.

## Verification

```bash
make -C packages/demo-c
node scripts/test-level.mjs e2e --target packages/demo-c:e2e/game.test.ts
node scripts/test-level.mjs e2e --target packages/demo-c:e2e/documents.test.ts
node scripts/test-level.mjs e2e --target packages/core:e2e/game.test.ts   # needs the paid bucket
pnpm run lint
node docs/tools/check-docs.mjs docs       # 0 error(s)
node docs/tools/check-diagrams.mjs docs   # 0 error(s)
```

By hand: a game in a real terminal, from the live CMS, after a colour was changed there.

A falsification audit of the statements is due (WORKFLOW §6.3). It is deferred with the others.
