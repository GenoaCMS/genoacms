---
type: rfc
number: 74
title: genoa init with pnpm and Yarn
status: auditing
commits: [d109035d, 98af6d9a, a9fd1349]
audit: []
depends: []
architecture: [architecture/cli.md]
changes: [CLI.COMMAND-12 compatible, CLI.COMMAND-22 added]
commit-subject: "fix(cli): support pnpm and yarn commands and pnpm allowBuilds in init (RFC-0074)"
---

# RFC-0074: `genoa init` with pnpm and Yarn

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

`genoa init` now initializes and installs projects cleanly with npm, pnpm (9 through 12), and Yarn
(1.x and 4.x) (issue #56). It fixes CLI.F-21 (`pnpm init -y` failure), CLI.F-22 (`yarn install` failure),
and CLI.F-20 (`ERR_PNPM_IGNORED_BUILDS` on pnpm 11 and 12). Each manager runs its own commands, and
on pnpm 11 and later `init` refuses the `esbuild` and `protobufjs` build scripts in
`pnpm-workspace.yaml`.

```yaml
# Added or merged into pnpm-workspace.yaml on pnpm >= 11 before installing
allowBuilds:
  esbuild: false
  protobufjs: false
```

## Specification

This RFC amends CLI.COMMAND-12 (init) and adds CLI.COMMAND-22 (`init` refuses build scripts for pnpm) in
`architecture/cli.md`, implementing CLI.U-6 (package manager commands and pnpm `allowBuilds`) and CLI.D-5
(refuse build scripts instead of allowing them).

### Amended statement

#### CLI.COMMAND-12 · init

Scaffolds a project in the working directory and needs none:

1. Refuses with `cli/config-exists: <path>` before any prompt, install or write when `genoa.config`
   or any file it would write exists.
2. Detects the package manager from the lock file (`package-lock.json` → `npm`, `pnpm-lock.yaml` →
   `pnpm`, `yarn.lock` → `yarn`), or asks when none is present.
3. When there is no `package.json`, initializes one with the manager's init command.
4. Asks for an adapter suite (`gcp`, `aws`, or none) and an authentication adapter (`array` or none).
5. When the manager is `pnpm` of major version 11 or later, updates `allowBuilds` in
   `pnpm-workspace.yaml` (CLI.COMMAND-22).
6. Installs `@genoacms/core`, `@genoacms/config`, `@genoacms/contracts`,
   `@genoacms/adapter-secrets-env`, `@genoacms/adapter-node`, `@genoacms/language-adapter-ts`, and
   the chosen suite and authentication packages using the manager's install command.
7. Writes `genoa.config/` (CLI.COMMAND-13), appends `.genoacms/` to `.gitignore` unless a line already holds
   it, and prints the next steps, including the production deploy command.

| Package manager | Init command | Install command |
| :-- | :-- | :-- |
| `npm` | `npm init -y` | `npm install <name>` |
| `pnpm` | `pnpm init` | `pnpm add <name>` |
| `yarn` | `yarn init -y` | `yarn add <name>` |

### New statement

#### CLI.COMMAND-22 · `init` refuses build scripts for pnpm

Before the first package install in `init` (CLI.COMMAND-12), when the chosen package manager is `pnpm` and
`pnpm --version` reports major version 11 or later, `init` updates `allowBuilds` as follows:

| Case | Condition | Outcome |
| :-- | :-- | :-- |
| Existing workspace file | `pnpm-workspace.yaml` exists in working directory or an ancestor | Adds missing `esbuild: false` and `protobufjs: false` under `allowBuilds`, keeping existing entries and comments |
| Already configured | Nearest `pnpm-workspace.yaml` already has both `esbuild` and `protobufjs` under `allowBuilds` | Does not write the file |
| No workspace file | No `pnpm-workspace.yaml` in working directory or any ancestor | Creates `pnpm-workspace.yaml` in the working directory with `allowBuilds` refusing `esbuild` and `protobufjs` |
| pnpm below major 11 | `pnpm --version` reports a major below 11, or cannot be read | Does not create or modify any `pnpm-workspace.yaml` |
| File `init` cannot extend | The file is not valid YAML, is not a mapping, or its `allowBuilds` is neither empty nor a mapping | Leaves the file as it is, and the install reports pnpm's own error |

## Non-goals

- Allowing dependency build scripts automatically (running third-party install scripts is the
  project's own decision).
- Adding Bun or other package managers beyond npm, pnpm, and Yarn.
- Modifying `pnpm-workspace.yaml` during `genoa dev`, `genoa build`, or `genoa deploy`.

## Critique

**Pros**
- Fixes `genoa init` across npm, pnpm 9–12, and Yarn 1.x/4.x based on real tool measurements.
- Preserves existing `allowBuilds` overrides and YAML comments by editing through `yaml` AST
  documents.
- Avoids breaking pnpm 9, and leaves pnpm 10 alone: it only warns, and a project may already list its
  choices in `onlyBuiltDependencies`, which an `allowBuilds` entry could contradict.

**Cons & trade-offs**
- Adds `yaml` `^2` as a runtime dependency of `@genoacms/cli`.
- Hardcodes `esbuild` and `protobufjs`; future dependencies with build scripts would require
  updating the list.

**Blindspots & missed edge cases**
- Running `genoa init` inside a subdirectory of an existing pnpm workspace must update the ancestor
  `pnpm-workspace.yaml` rather than creating a shadowing file in the subdirectory.
- If an existing `pnpm-workspace.yaml` already sets `esbuild: true`, `init` must leave it `true`
  and only add `protobufjs: false`.
- An existing `pnpm-workspace.yaml` that is empty or comment-only parses with a null document body;
  the YAML updater must initialize a root map before setting `allowBuilds`.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

### Package manager command table (`packages/cli/src/init.js`)

Replace the module-level mutable `packageManager` variable with a local variable passed through
`init()` helpers, and declare the per-manager commands in one table:

```js
const PACKAGE_MANAGERS = {
  npm: { init: 'npm init -y', install: (name) => `npm install ${name}` },
  pnpm: { init: 'pnpm init', install: (name) => `pnpm add ${name}` },
  yarn: { init: 'yarn init -y', install: (name) => `yarn add ${name}` }
}

const PNPM_REFUSED_BUILDS = ['esbuild', 'protobufjs']
```

### pnpm version and workspace updater (`packages/cli/src/init.js`)

Use `yaml` (`parseDocument`, `isMap`) to preserve comments and formatting:

```js
function parseMajorVersion (output) {
  const match = /^\s*v?(\d+)/.exec(String(output))
  return match ? Number(match[1]) : null
}

function findPnpmWorkspaceFile (cwd) {
  let dir = cwd
  while (true) {
    const candidate = join(dir, 'pnpm-workspace.yaml')
    if (existsSync(candidate)) return candidate
    const parent = dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}

async function ensurePnpmAllowBuilds (cwd)
```

`ensurePnpmAllowBuilds(cwd)`:
1. Locate `target = findPnpmWorkspaceFile(cwd) ?? join(cwd, 'pnpm-workspace.yaml')`.
2. If `target` exists, read it and parse with `parseDocument(source)`; otherwise create an empty
   `parseDocument('')`.
3. If `doc.errors` is not empty, or `doc.contents` is neither `null` nor a map, return without writing. If it is `null`, set `doc.contents = doc.createNode({})`.
4. Read `allowBuilds = doc.get('allowBuilds', true)`.
   - Absent or holding `null`: set an empty map at `allowBuilds`.
   - Any other value but a map: return without writing.
5. For each `pkg` in `PNPM_REFUSED_BUILDS`: if `!allowBuilds.has(pkg)`, call
   `allowBuilds.set(pkg, false)` and mark `changed = true`.
6. If `changed`, write the document to `target` without wrapping long lines; if `!changed`, do not write the file.

In `installPackages(cwd, manager, suite, authentication)`:
- When `manager === 'pnpm'`, run `exec('pnpm --version')`; if `parseMajorVersion(stdout) >= 11` (a rejected `exec` counts as unreadable),
  await `ensurePnpmAllowBuilds(cwd)` before the first `installPackage` call.

### Getting-started guide (`packages/docs/src/routes/guide/getting-started/+page.md`)

Add a short note in the getting-started guide for manual installs with pnpm 11 and later. Document adding
`allowBuilds: { esbuild: false, protobufjs: false }` to `pnpm-workspace.yaml` so pnpm does not
fail on ignored build scripts.

## Files

**Modify or create only:**

| File | Change |
| :-- | :-- |
| `packages/cli/package.json` | Add `"yaml": "^2.0.0"` to `dependencies`. |
| `pnpm-lock.yaml` | Update lockfile for `yaml` in `@genoacms/cli`. |
| `packages/cli/src/init.js` | Use per-manager init/install commands, keep `packageManager` local, and add `ensurePnpmAllowBuilds` for pnpm `>= 11`. |
| `packages/cli/src/pnpmWorkspace.js` | Hold `ensurePnpmAllowBuilds` and its helpers. |
| `packages/cli/src/main.test.js` | CLI.COMMAND-20's test lists the commands linked from `@genoacms/cli` only: npm also links the `yaml` package's own command. |
| `packages/cli/src/init.test.js` | Add unit tests for `CLI.COMMAND-12` manager commands and `CLI.COMMAND-22` `pnpm-workspace.yaml` handling. |
| `packages/docs/src/routes/guide/getting-started/+page.md` | Document `allowBuilds` entries for manual pnpm installs. |

## Tests

### `packages/cli/src/init.test.js` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CLI.COMMAND-12: runs manager-specific init and install commands for npm, pnpm, and yarn` | Empty temp directories with each manager chosen and no `package.json` | `init()` runs for `npm`, `pnpm`, and `yarn` | Calls `npm init -y`/`npm install`, `pnpm init`/`pnpm add`, and `yarn init -y`/`yarn add` respectively |
| `CLI.COMMAND-22: creates pnpm-workspace.yaml with refused esbuild and protobufjs on pnpm 11+` | Empty temp directory, `pnpm` chosen, `pnpm --version` returns `11.29.0` | `init()` runs | Creates `pnpm-workspace.yaml` with `allowBuilds` refusing `esbuild` and `protobufjs` before first `pnpm add` |
| `CLI.COMMAND-22: updates nearest ancestor pnpm-workspace.yaml preserving comments and existing values` | Parent dir has `pnpm-workspace.yaml` with comments, `packages`, and `esbuild: true` | `init()` runs in child directory with `pnpm` `12.30.0` | Ancestor file keeps comments, `packages`, and `esbuild: true`, adds `protobufjs: false`; child creates no file |
| `CLI.COMMAND-22: does not rewrite pnpm-workspace.yaml when both entries already exist` | `pnpm-workspace.yaml` already defines `esbuild` and `protobufjs` under `allowBuilds` | `ensurePnpmAllowBuilds` runs | File mtime and exact bytes remain untouched |
| `CLI.COMMAND-22: writes no pnpm-workspace.yaml below pnpm 11 or when the version cannot be read` | Empty temp directories, `pnpm` chosen, `pnpm --version` returns `9.15.0`, `10.34.0`, no number, or fails | `init()` runs | No `pnpm-workspace.yaml` exists, and the packages are still installed |
| `CLI.COMMAND-22: leaves a pnpm-workspace.yaml it cannot extend as it is` | Files holding invalid YAML, a list, and `allowBuilds: [esbuild]` | `init()` runs with `pnpm` `12.30.0` | Each file keeps its exact bytes, and the packages are still installed |

### `packages/cli/src/main.test.js` (integration)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `CLI.COMMAND-20: an npm install of the packed package links genoa alone, and genoa runs the CLI with its declared dependencies` | A project that installed the packed CLI with npm | Its linked commands are listed | The only one that resolves into `@genoacms/cli` is `genoa` |

## Steps

1. Baseline: run `pnpm --filter @genoacms/cli test`.
2. Dependencies: add `yaml` `^2` to `packages/cli/package.json` and run `pnpm install`.
3. Tests: add the `CLI.COMMAND-12` and `CLI.COMMAND-22` unit tests in `packages/cli/src/init.test.js` as expected
   failures.
4. Implementation: update `packages/cli/src/init.js` and
   `packages/docs/src/routes/guide/getting-started/+page.md`; remove expected-failure markers.
5. Run §Verification, update `docs/architecture/cli.md` to current, and set `status: auditing` with
   `commits`.

## Verification

```bash
pnpm --filter @genoacms/cli test
# expected: all unit and integration tests pass, including CLI.COMMAND-12 and CLI.COMMAND-22

pnpm run docs:check
# expected: 0 error(s)
```

The falsification audit is skipped by the author's decision; this RFC ends in `status: auditing`
with `audit: []`.
