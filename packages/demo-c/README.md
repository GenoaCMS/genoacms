# Pac-Man in C, with figures from GenoaCMS

A small Pac-Man, played in a terminal, that takes the look of its figures from GenoaCMS. It uses no browser, no
JavaScript and nothing of the GenoaCMS SDK: it reads the signed documents, verifies them, and runs the components
built for WebAssembly. Copy from it when you write another program that is not a website.

## What you need

- a C compiler and `make`,
- OpenSSL 3.5 or later, with its headers (Ubuntu 26.04 and Fedora have it),
- `curl`, to read from an address,
- to play, a terminal of 152 columns and 45 rows that shows full colour.

The WebAssembly runtime, [wasm3](vendor/wasm3/README.md), lies in the repository, so nothing is downloaded.

## Build

In this directory:

```sh
make
```

It writes `build/pacman`, and `build/digest` for the tests. `make SANITIZE=1` builds them with AddressSanitizer and
UndefinedBehaviorSanitizer, which need `libasan` and `libubsan`. `make clean` removes `build/`.

## Publish the game

The figures are components of a CMS, and the composition `pacman` says which of them play. From the root of the
repository, with a CMS running:

```sh
GENOACMS_DEMO_ORIGIN=http://localhost:5173 \
GENOACMS_AGENT_TOKEN_FILE=path/to/token \
pnpm --filter @genoacms/core run demo:game
```

The token is that of an [AI agent](../docs/src/routes/guide/agents/+page.md) of the CMS. `demo:game:clean` removes
the game from the CMS again. The bodies of the three skins are in [`../core/demo/game`](../core/demo/game).

## Start

```sh
build/pacman --from <directory or URL> --root-key <base64>
```

`--from` is where the documents are, under their paths in the bucket: a directory that holds a copy of them, or an
address that starts with `http://` or `https://`, such as the `/artifacts` route of a demo site. The root key is in the
CMS, under **Configuration → Signing keys → Root trust anchor**.

The arrow keys steer, and `q` ends the game.

| Option | |
| :-- | :-- |
| `--composition <name>` | another composition than `pacman` |
| `--minimum-sequence <n>` | refuse a key manifest older than this |
| `--frame <n>` | play nothing: write that frame, counted from 0, as a PPM picture |

To see the game without playing it:

```sh
build/pacman --from ./copy --root-key "$ROOT_KEY" --frame 0 > frame.ppm
```

Change the colour of a skin in the CMS, build the composition, and start the game again.

## When it does not start

The program says why on one line, and ends with a code:

```text
refused: .genoacms/compositions/readables/pacman: envelope-signature-invalid
```

| Line | Meaning | Code |
| :-- | :-- | :-- |
| `absent: <path>` | a document is missing | 1 |
| `refused: <path>: <reason>` | a document does not verify or breaks a rule | 1 |
| `refused: <component>: <reason>` | the composition is good, and this program cannot run it | 1 |
| `usage: …` | an option is missing, unknown or malformed | 2 |
| `terminal-too-small: …` | the terminal is smaller than 152 by 45 | 2 |
| `unreachable: <path>: <cause>` | a document cannot be read | 3 |

A skin that fails does not stop the game. Its figure is a grey square, and the game says which skin and why when it
ends:

```text
skipped: pacmanGhost: guard-exhausted: fuel (limit 1000000)
```

## How it is built

| File | What it does |
| :-- | :-- |
| `source.c` | a document by its path, from a directory or an address |
| `json.c`, `canonical.c` | reads a document strictly, and writes the form that was signed |
| `envelope.c`, `registry.c` | verifies the signatures, the key manifest and the key files |
| `composition.c` | the composition tree, the publications, and the nodes joined with their values |
| `values.c`, `module.c`, `run.c` | a node's values as bytes, the module on wasm3, and the children before the node |
| `game.c`, `picture.c`, `terminal.c`, `main.c` | the rules, the drawing, the terminal and the options |
| `arena.c`, `buffer.c`, `text.c`, `base64.c` | memory and bytes |

The order in `main.c` is the order that matters: nothing runs before every document has verified.

## Test

The tests build the program, sign their own documents and read the pictures. From the root of the repository:

```sh
pnpm --filter @genoacms/sdk --filter @genoacms/language-adapter-ts run build
node scripts/test-level.mjs e2e --target packages/demo-c:e2e/game.test.ts
node scripts/test-level.mjs e2e --target packages/demo-c:e2e/documents.test.ts
```

With `CI` set, they build the program with the sanitizers.
