---
type: architecture
title: Command-line interface
prefix: L
codes: [CLI]
verified: 98af6d9a
---

# Command-line interface

## Design

### Role

`@genoacms/cli` is the operator's tool: the `genoa` command. It scaffolds a project (`init`), runs
it locally (`dev`), builds and deploys it (`build`, `deploy`), and runs the operator tasks that must
not sit behind a CMS session (`rotate-root`, `roles`, `database`). It drives core's own Vite and
SvelteKit and passes them the facts they need through the environment (`build.md` PD7). The
config file format and the loader's rules belong to [`configuration.md`](configuration.md), and the
build, the artifact and the deployment targets to [`build.md`](build.md); this document covers what
the operator types and sees.

```
genoa <command> [target] [flags]
  args      parse argv strictly; -h, --help, -v, --version answered here
  project   root = cwd, --config against cwd, core = the project or its installed @genoacms/core
  command   dev, build, deploy: spawn core's Vite (cwd = core) with GENOA_* (D7)
            rotate-root: run core's script through Vite's server API
            passkey-link, passkey-reset (New): run core's scripts the same way
            database, roles: load the config themselves; init: no project at all
  failure   message to stderr, exit 1
```

### Use cases

```mermaid
flowchart LR
  operator[Operator]
  subgraph cli [genoa]
    LJ1([Start a project])
    LJ2([Run it locally])
    LJ3([Build and deploy])
    LJ4([Rotate the root key])
    LJ5([Compose a role])
    LJ6([Delete a dynamic collection])
    LJ7([Let people in with passkeys])
  end
  operator --- LJ1 & LJ2 & LJ3 & LJ4 & LJ5 & LJ6 & LJ7
```

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| LJ1 | Start a project | Operator | CLI-12, CLI-13, CLI-22 |
| LJ2 | Run it locally | Operator | CLI-6 |
| LJ3 | Build and deploy | Operator | |
| LJ4 | Rotate the root key | Operator | CLI-9 |
| LJ5 | Compose a role | Operator | CLI-11 |
| LJ6 | Delete a dynamic collection | Operator | CLI-10 |
| LJ7 | Let people in with passkeys (`passkeys.md` XJ1, XJ5) | Operator | CLI-23, CLI-24 |

### Scenarios

**LJ3a. An operator builds and deploys from the published packages.** CLI-7, CLI-8, CLI-21.

```mermaid
sequenceDiagram
  actor O as Operator
  participant G as genoa
  participant C as Core's Vite
  participant T as Target's procedure
  O->>G: genoa deploy <target>
  G->>G: load the config, pick the target (CLI-7)
  G->>C: vite build in core, then write the artifact's package.json (CLI-7)
  G->>G: resolve the target's options through a host (CLI-8)
  G->>T: run with projectRoot, buildDir, workDir, target (CLI-8)
  T-->>O: deployed, needing no devDependency of a GenoaCMS package (CLI-21)
```

### Decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| LU1 | 2026-10-02: the CLI has its own Specification, this document, covering every command as it is, drift-audited against the code. `configuration.md` §9, since 2026-10-02 the lifecycle in `build.md`, points here for the CLI. | this document |
| LU2 | 2026-10-02: the CLI answers `-h`/`--help` with the usage of every command, `<command> --help` with that command's, and `-v`/`--version` with its version; an unknown command is an error with the usage, not the menu. A terminal without a command still opens the menu. | LD1 to LD3 |
| LU3 | 2026-10-02: when a production run refuses a development-only adapter of the config the default lookup found, the CLI names that file and says how to name the production config. The default lookup itself is unchanged (`configuration.md` KU12). | LD4 |
| LU4 | 2026-10-02: `-c` is short for `--config` and `-m` for `--mode`, and `--mode` also takes `dev` for `development` and `prod` for `production`. | CLI-1 |
| LU5 | 2026-12-12: `genoa database` opens the storage provider inside `try/finally` so the host always closes on failure (`LF17`), handles `@clack/prompts` cancellation cleanly on both menus, and returns to the mode menu after deleting a collection (`LF18`, RFC-0061). | CLI-10 |
| LU6 | 2026-12-21: `genoa init` uses each package manager's own init and add commands (LF21, LF22) and writes `allowBuilds` refusing `esbuild` and `protobufjs` for pnpm 11 and later before installing (LF20; issue #56). | LD5; CLI-12, CLI-22, RFC-0074 |

**LD1. One command table drives the menu, the help and the dispatch (LU2; CLI-2, CLI-14,
CLI-15).** Each command's name, summary, usage, flags, default mode and examples are declared once.
*Why:* three lists of commands, in the menu, in the help and in the dispatch, drift apart; the
help is only worth having if it says what the dispatch does.
*Cost:* help text lives in code, next to the command it describes, rather than in a README.

**LD2. Help and version need no project (LU2; CLI-14, CLI-16).** They are answered right after
parsing, before the project is resolved and before any command module or the config loader is
imported (LF13).
*Why:* `genoa --help` is what someone types before a project exists, and in a directory where
`@genoacms/core` is not installed every other path fails with `cli/core-not-installed`. The config
loader brings Vite and esbuild, and help must work while either is broken.
*Cost:* none beyond a branch in the entry point.

**LD3. Without a terminal, no command is an error (LU2; CLI-17, CLI-18).** The interactive menu
opens only when standard input and output are terminals; otherwise the CLI prints the usage and
fails. An unknown command fails everywhere.
*Why:* a CI job or a script that calls `genoa` without a valid command must fail visibly instead of
waiting on a prompt nobody answers, and a mistyped command (`genoa deplyo`) must not open a menu that
hides the typo.
*Cost:* `genoa` piped through another program no longer prompts.

**LD4. The production-config hint is the CLI's, not the loader's (LU3; CLI-19).** The loader keeps
U12 and its messages; the CLI adds the hint, because only the CLI knows that `--config` was not
given.
*Why:* the loader also runs inside Vite, where `--config` means nothing, and U12's guard is what
stops a development config from reaching production.
*Cost:* the hint covers the refusal of a development-only adapter (`config/development-only`), the
first error a default-found development config meets in production; other errors of that config
carry no hint.

**LD5. `init` refuses dependency build scripts for pnpm 11+ instead of allowing them (LU6; CLI-22;
LF20).** (RFC-0074.) Before its first install with pnpm major 11 or later, `init` adds
`esbuild: false` and `protobufjs: false` under `allowBuilds` in the nearest `pnpm-workspace.yaml`
(or creates one in the working directory), preserving existing entries and comments through the
`yaml` package.
*Why:* measured on 2026-12-21, pnpm 11.29 and 12.30 exit 1 with `ERR_PNPM_IGNORED_BUILDS` when a
dependency's build script is neither allowed nor refused (`esbuild` and `protobufjs` for the GCP
suite; `esbuild` for AWS). GenoaCMS builds with both scripts blocked (tested with core 0.7.0,
issue #56), and running third-party install scripts is the project's own decision. pnpm 9 is
skipped because a `pnpm-workspace.yaml` without `packages` fails every pnpm 9 command, and pnpm 10
because it only warns and a project may already list its choices in `onlyBuiltDependencies`.
*Cost:* `@genoacms/cli` adds `yaml` `^2` as a dependency, and `init` creates or updates
`pnpm-workspace.yaml` on pnpm 11 and later. If a future dependency adds another build script that
pnpm 11+ refuses, its name must be added to the list.

### Findings

| # | Finding | State |
| :-- | :-- | :-- |
| LF1 | *History.* **`configuration.md` documented a flag the CLI does not have.** Its §9 lifecycle and P3 gave `genoa build --development`; RFC-0015 replaced it with `--mode development`, and `--development` is refused as an unknown option. | fixed: `configuration.md` corrected with this document |
| LF2 | *History.* **An unknown command opens the menu** (CLI-17). `genoa deplyo` opens the interactive menu without saying the command is unknown, and without a terminal the menu cannot be answered. | fixed, RFC-0028 |
| LF3 | *History.* **No help and no version** (CLI-14 to CLI-16). `-h`, `--help`, `-v` and `--version` are refused as unknown options; the commands and their flags are documented only in RFCs. | fixed, RFC-0028 |
| LF4 | *History.* **A refused production run does not say which config it loaded** (CLI-19). `genoa deploy --mode production` without `--config` loads `genoa.config/development.ts` (U12) and fails with `@genoacms/adapter-secrets-env is for development only`, which reads as if the production config were wrong (author, 2026-10-02). | fixed, RFC-0028 |
| LF5 | *History.* **`init`'s AWS suite has no secrets adapter** (CLI-13). It scaffolds `TODO: secrets adapter`, although `@genoacms/adapter-aws/secrets` exists since RFC-0026. | fixed, RFC-0028 |
| LF6 | *History.* **`roles` never offers the declared roles for an assignment** (CLI-11). It reads the roles from the catalog, which never contains them, so the prompt never lists any. | fixed, RFC-0028 |
| LF7 | **`database`'s "Add a collection" does nothing** (CLI-10). It clears the console and returns to nothing; adding a dynamic collection was never implemented. | open: what it should do is undecided |
| LF9 | *History.* **`roles` and `rotate-root` hide `--mode` from their help** (CLI-15). RFC-0028's command table gave them only `--config`, while both use the mode: `roles` loads the config in it and `rotate-root` hands it to Vite. Found by LS2. | fixed, RFC-0028 |
| LF10 | *History.* **An empty `--config` is accepted** (CLI-1). `genoa build -c ''` resolves to the project directory itself and fails in the loader with `config/evaluation-failed`. Found by LS2. | fixed, RFC-0028 |
| LF11 | *History.* **A failed deploy step prints `Canceled`** (CLI-8). The step's progress line is still running when the CLI exits, and its library ends it as cancelled, which reads as if the operator had cancelled. Found by LS2. | fixed, RFC-0028 |
| LF12 | *History.* **The shell's `GENOA_*` variables reach Vite** (CLI-5). Vite inherits the CLI's environment, so an exported `GENOA_CONFIG` or `GENOA_TARGET` makes Vite build another config or target than the one the CLI loaded and checked. Found by LS2. | fixed, RFC-0028 |
| LF13 | *History.* **Help imports the config loader** (CLI-14, CLI-16). `index.js` imports the project resolution and the hint statically, and with them `@genoacms/config/load`, Vite and esbuild, so a broken install of either breaks `--help`. Found by LS2. | fixed, RFC-0028 |
| LF8 | *History.* **No test level runs the CLI's tests.** They use `node --test` under a `test:unit` script, and the package's `test` script runs the CLI itself, so `scripts/test-level.mjs`, which runs packages whose `test` script is Vitest, skips the package. | fixed, RFC-0028 |
| LF14 | *History.* **`init` refuses an existing config only after initializing the project and installing every package** (CLI-12, LS3). It runs `<package manager> init -y` and the installs first, and looks for an existing config only when it writes it, so "before writing anything" holds only for `genoa.config/` and `.gitignore`. The test calls the check directly, so it cannot see the order. || fixed, RFC-0033 |
| LF15 | *History.* **`roles` prints invalid JavaScript for a role name that is not an identifier** (CLI-11, LS3). The name is printed bare, so `Content editor` prints `Content editor: [...]`. Keys inside the grants are quoted; the role name is not. || fixed, RFC-0033 |
| LF16 | *History.* **The installed command is `cli`, not `genoa`** (CLI-20). `package.json` gives `bin` as a bare path, which npm and pnpm link under the unscoped package name, so after `npm install -D @genoacms/cli` the project has `node_modules/.bin/cli` and `npx genoa` fails with `could not determine executable to run`. The getting-started guide and this document name the command `genoa`. Found by a smoke install of packed tarballs (author, 2026-10-09). || fixed, RFC-0034 |
| LF17 | *History.* **`database` does not close the host when the storage cannot be opened** (CLI-10). The host is created and `storageForBucket` awaited before the `try` whose `finally` closes it, so a rejection leaves the host open. Found by the falsification audit of RFC-0035 on 2026-10-11 by reading the code. | fixed, RFC-0061 (`5b69234a`) |
| LF18 | *History.* **Cancelling a `database` menu is not handled** (CLI-10). Cancelling the mode menu shows it again, like continue; cancelling the collection menu passes clack's cancel symbol to `deleteObject` as a name. After a deletion the command ends instead of showing the menu again, which CLI-10 does not say. Found by the falsification audit of RFC-0035 on 2026-10-11 by reading the code. | fixed, RFC-0061 (`5b69234a`) |
| LF19 | *History.* **`genoa build` fails in every project that installs core 0.5.0** (CLI-21). Two causes, both from RFC-0043, each enough on its own. Core's `vite.config.ts`, which every `vite build`, `vite dev` and `rotate-root` loads, imports `@vitest/browser-playwright`, a devDependency of core that no install outside the repository has: `failed to load config from …/@genoacms/core/vite.config.ts`, `ERR_MODULE_NOT_FOUND`, `cli/vite-failed: vite build exited with 1`. Without that import, SvelteKit refuses the client build with `server_only_import` for every `*.remote.ts` route module, because it treats a remote module under `node_modules` as one only when its package lists `@sveltejs/kit` in `peerDependencies` (`build.md` PF31), and core lists it only in `dependencies`. CI did not see either: the repository builds core where it is checked out, with its devDependencies installed and outside any `node_modules`. Found by the author deploying the central instance of `business-framework` (core 0.5.0, cli 0.3.2, pnpm), 2026-10-30, and reproduced with `pnpm pack` tarballs in a fresh project. | fixed, RFC-0043 amendment |
| LF20 | **`genoa init` exits 1 during package installation on pnpm 11 and 12** (CLI-22). Measured 2026-12-21 on pnpm 11.29 and 12.30: installing exits 1 with `ERR_PNPM_IGNORED_BUILDS` when a dependency's build script is neither allowed nor refused (`esbuild` and `protobufjs` for the GCP suite; `esbuild` for AWS), even though the packages are installed. pnpm 10 only warns, and pnpm 9 runs scripts (issue #56). | fixed, RFC-0074 (`98af6d9a`) |
| LF21 | **`genoa init` fails at its first step in an empty directory on pnpm 9 and 10** (CLI-12). Measured 2026-12-21 on pnpm 9, 10.6 and 10.34: `pnpm init -y` fails with `Unknown option: 'y'`. Plain `pnpm init` works on pnpm 9 to 12 and asks nothing. | fixed, RFC-0074 (`98af6d9a`) |
| LF22 | **`genoa init` fails to install packages with Yarn** (CLI-12). Measured 2026-12-21 on Yarn 1.22 and 4.19: `yarn install <name>` fails, while `yarn add <name>` works on both. | fixed, RFC-0074 (`98af6d9a`) |

### History

*History.* The CLI started as an interactive menu over `npm explore` of core's scripts (2023). RFC-0015
(2026-09-27) rewrote it over `@genoacms/config`: it spawns core's Vite directly, passes the D7
environment, and gained `--config`, `--mode` and `--no-inline`. This document was written from the
code at `7174f7f`.

### Verification

- **LS1, drift audit of the CLI against RFC-0015 and `configuration.md`, at `7174f7f`, 2026-10-02.** Every module of `packages/cli/src` was read against both. The mismatches are LF1, LF2 and LF5 to LF8; the rest of the behavior below is the code's, stated as found.
- **LS2, falsification audit of CLI-1, CLI-11, CLI-13 and CLI-14 to CLI-19, at `69f955d`, 2026-10-02.** An agent that wrote none of RFC-0028's code ran the CLI against each statement and mutated a copy of the code under its tests. It found LF9 to LF13, and fourteen mutations that broke a statement while every test passed, in CLI-1, CLI-11, CLI-13 to CLI-15, CLI-17 to CLI-19; RFC-0028 adds the tests that catch them.
- **LS3, drift audit of this document, `configuration.md`, `build.md`, `host.md`, `secrets.md` and `identities.md` against their code, at `9f43931`, 2026-10-08.** Read-only; the packages' unit tests were run. It reports D1 to D26 and T1 to T6 in `docs-audit/drift-cli-config.md`. LF14 and LF15 record the ones RFC-0033 fixes; the others are recorded only in the report, by the author's choice (2026-10-09), until a later RFC takes them up. `identities.md` has no code yet; its PWH-6 vectors were recomputed and hold.
- **LS4, review and falsification audit of CLI-11 and CLI-12 as changed by RFC-0033, by an agent on another model (Sonnet) that wrote neither the code nor the tests, of the uncommitted implementation of RFC-0033, 2026-10-09.** 18 mutations; 7 passed every test: a role name quoted without escaping, or bare when it starts with a digit or holds a hyphen, a name not trimmed, and the early check skipping the first or last template. RFC-0033 added the tests that catch them before `c357deb`, and a re-check killed each.
- **LS5, falsification audit of CLI-20 as added by RFC-0034, by an agent that wrote neither the code nor the test, at `54b23b1`, 2026-10-10.** It mutated a copy of the package and installed `pnpm pack` tarballs with npm and pnpm; the statement held for both. Four mutations passed every test, because the test installed the package folder, which npm links without packing it or installing its dependencies, and ran only `--version`: `@clack/prompts` moved to `devDependencies`, a `publishConfig.bin` naming another command, and an entry point that only answers `--version`. It also read "one command" as covering the dependencies' commands, which a real install links too. RFC-0034 was amended: the statement says "of its own", and the test installs the packed package and runs `build` through it; a re-check failed the test under each mutation. A second bin entry, the string form of `bin` and a missing shebang were caught from the start; `files` and the executable bit cannot remove a bin, since npm and pnpm always ship and mark its target.

## Specification

### Invocation

#### CLI-1 · Arguments

`genoa [command] [target] [flags]`. The first positional is the command, the second the target; further positionals are ignored. Flags: `-c`/`--config <file>`, `-m`/`--mode <mode>`, `--no-inline`, `-h`/`--help`, `-v`/`--version`. Parsing is strict: an unknown flag, or `--config` or `--mode` without a value, fails with the parser's message, and an empty `--config` fails with `cli/invalid-config: --config must name a file` (LF10). A mode is `development` or `production`, or their aliases `dev` and `prod`, which are replaced by the full name before anything else reads the mode, so `GENOA_MODE` and every message carry the full name (LU4). Any other mode fails with `cli/invalid-mode: --mode must be development (dev) or production (prod), not <mode>`. `run` is an alias of `dev`. Every command accepts every flag; a flag a command does not use is ignored.

- Test: `packages/cli/src/args.test.js`
- Level: unit

#### CLI-2 · Commands and default modes

The commands, with the mode used when `--mode` is absent: `init` (none), `dev` (`development`), `build` (`production`), `deploy` (`production`), `database` (`development`), `roles` (`development`), `rotate-root` (`development`), `passkey-link` (`development`), `passkey-reset` (`development`).

- Test: `packages/cli/src/commands.test.js`
- Level: unit

#### CLI-3 · Project

Every command but `init` runs in a project: its root is the working directory, `--config` is resolved against it, and core is the root itself when the root's `package.json` is named `@genoacms/core`, else the `@genoacms/core` the root resolves. When neither holds, the command fails with `cli/core-not-installed: install @genoacms/core in <root>`.

- Test: `packages/cli/src/project.test.js`
- Level: unit

#### CLI-4 · Failure

Any error of a command is printed to standard error as its message alone, and the process exits with 1.

- Test: `packages/cli/src/main.test.js`
- Level: integration

#### CLI-5 · Environment for Vite

`dev`, `build` and `rotate-root` hand Vite `GENOA_PROJECT` (the root) and `GENOA_MODE`, plus
`GENOA_CONFIG` (the resolved `--config`) only when `--config` is given, `GENOA_TARGET` and
`GENOA_SILENT_INLINE=1` only for `build`, and `GENOA_NO_INLINE=1` only for `build` with `--no-inline`;
an unset value is never an empty string (`build.md` PD7). No `GENOA_*` variable of the CLI's own
environment reaches Vite: those it does not set are removed (LF12). Vite runs from core's own
installation, with core as its working directory; a non-zero exit fails with
`cli/vite-failed: vite <arguments> exited with <code>`. `passkey-link` and
`passkey-reset` hand Vite what `rotate-root` does.

- Test: `packages/cli/src/environment.test.js`, `packages/cli/src/vite.test.js`
- Level: unit

### Commands

#### CLI-6 · dev

Runs `vite dev --host` in core.

- Test: `packages/cli/src/dev.test.js`
- Level: unit

#### CLI-7 · build

Loads the config with the mode, printing any production `config/inline` warnings once and refusing
inline values with `--no-inline` (`configuration.md` LDR-14). The target is the positional target,
else `deployment.default`, else the first declared target. A config without targets fails with the
`ConfigError` `config/no-deployment-target`, and an undeclared target with `config/unknown-target`,
whose issue at `deployment.targets` reads `<target> is not a deployment target; known: <names>`. It
runs `vite build` in core with the environment of CLI-5 (passing `GENOA_SILENT_INLINE=1` so Vite and
SvelteKit's build workers do not repeat inline warnings, and `GENOA_NO_INLINE=1` when `--no-inline`
was passed), then writes the artifact's `package.json` into `<root>/.genoacms/build` (`build.md`
PD9), warning about every import the dependency scan cannot see and listing the packages packed into
the artifact.

- Test: `packages/cli/src/build.test.js`
- Level: unit

#### CLI-8 · deploy

Runs `build`, then resolves the target's options on the operator's machine through a host over the built manifest, at the path `deployment.targets.<target>.options` and with the descriptor's `secretOptions`, and runs the target's procedure with `{ projectRoot, buildDir, workDir, target }`. `workDir` is `<root>/.genoacms/deploy/<target>`, emptied first. The host is closed whether the procedure succeeds or fails. Each phase (building, resolving, deploying) shows a progress line; a phase that fails ends it as `<phase> failed` (`Building CMS code failed`, `Resolving deployment options failed`, `Deploying code failed`), never as cancelled (LF11).

- Test: `packages/cli/src/deploy.test.js`
- Level: unit

#### CLI-9 · rotate-root

Warns what rotating the root trust anchor does and asks for confirmation, `No` by default. Declined or cancelled, it prints `Cancelled. Nothing was changed.` and changes nothing. Confirmed, it runs core's `scripts/rotate-root.ts` through Vite's server API with the environment of CLI-5 and `GENOACMS_CONFIRM_ROOT_ROTATION=1`. When the config has `authentication.passkeys`, or cannot be loaded, the warning also says that every passkey, setup link and session signed in with a passkey ends (`passkeys.md` PKY-15).

- Test: `packages/cli/src/rotateRoot.test.js`
- Level: unit

#### CLI-23 · passkey-link

`genoa passkey-link <subject>` makes a setup link for the person `passkey:<subject>` (`passkeys.md` PKY-7), through core as CLI-9 runs its script,
and prints it as the last line of standard output. Not in a terminal, it is the only line there. "In a terminal" is as in CLI-18.

| Case | What happens |
| :-- | :-- |
| no subject, in a terminal | asks for it, also when the command was chosen from the menu (CLI-18) |
| no subject, not in a terminal | fails with `cli/missing-subject` and the command's usage |
| the config has no `authentication.passkeys` | fails with `passkeys/not-configured` |
| the person is not known | fails with `passkeys/unknown-person: <subject>` |
| whether the person is known cannot be told (`passkeys.md` PKY-4) | fails with `passkeys/unavailable: <reason>` |
| a declared person, in a terminal | asks for the email to show, offering the one the document holds, and stores the answer |
| a declared person, not in a terminal | the email stays as it is |
| a question is cancelled | prints `Cancelled. Nothing was changed.` and changes nothing |

These are checked in this order: the subject, the config, the person. The question for the email comes last.
It needs no permission and asks for no confirmation: whoever can run it holds the instance's secrets.

- Test: `packages/cli/src/passkeyLink.test.js`, `packages/core/src/lib/script/passkeys/links.server.test.ts`, `packages/core/e2e/passkeys.test.ts`
- Level: unit, e2e

#### CLI-24 · passkey-reset

Without `authentication.passkeys` in the config, it fails with `passkeys/not-configured` before asking anything. Otherwise it warns
that every passkey, every open setup link and every session signed in with a passkey ends, and asks for confirmation, `No` by default. Declined or
cancelled, it prints `Cancelled. Nothing was changed.` and changes nothing. Confirmed, it resets the
document through core, as CLI-9 runs its script (`passkeys.md` PKY-14), and says to make new links with
`genoa passkey-link`.

- Test: `packages/cli/src/passkeyReset.test.js`
- Level: unit

#### CLI-10 · database

Loads the config, creates the host, and inside `try / finally` (always closing the host even when
opening storage fails) opens the default bucket's storage provider and runs the menu in a loop:
- delete a collection: lists the objects in `.genoacms/databases/<database>/collections/` of that
  bucket, following every page, for each database of the configuration in key order, offers each as
  `<database>/<file name>` plus `Exit`, deletes the one chosen (doing nothing if cancelled via
  `isCancel` or `Exit`), and returns to the mode menu;
- continue: shows the mode menu again;
- exit or prompt cancellation (`isCancel`): ends the loop and closes the host.
Adding a collection is offered but does nothing (LF7) and returns to the mode menu.

- Test: `packages/cli/src/database.test.js`
- Level: unit

#### CLI-11 · roles

Composes a role or an assignment and prints it as JavaScript to paste into `authorization`; it writes no file. Permissions are offered grouped by domain. A resource-scoped permission offers the buckets or collections the config declares and `*`, or free text when the config cannot be loaded or declares none; a database read or write grant may be narrowed to fields. An assignment's prompt lists the roles the config declares (LF6). It offers `passkey` after the declared providers when the config has `authentication.passkeys`. A config that cannot be loaded is reported as a warning, and composing goes on. A role name is printed as written when it is a JavaScript identifier, and as a JSON string otherwise, as keys are, so the printed text is always valid JavaScript.

- Test: `packages/cli/src/roles.test.js`, `packages/cli/src/declaration.test.js`
- Level: unit

#### CLI-12 · init

Scaffolds a project in the working directory and needs none:

1. Refuses with `cli/config-exists: <path>` before any prompt, install or write when `genoa.config.ts` or any file it would write exists.
2. Detects the package manager from the lock file (`package-lock.json` → `npm`, `pnpm-lock.yaml` → `pnpm`, `yarn.lock` → `yarn`), or asks when none is present.
3. When there is no `package.json`, initializes one with the manager's init command.
4. Asks for an adapter suite (`gcp`, `aws`, or none) and an authentication adapter (`array` or none).
5. When the manager is `pnpm` of major version 11 or later, updates `allowBuilds` in `pnpm-workspace.yaml` (CLI-22).
6. Installs `@genoacms/core`, `@genoacms/config`, `@genoacms/contracts`, `@genoacms/adapter-secrets-env`, `@genoacms/adapter-node`, `@genoacms/language-adapter-ts`, and the chosen suite and authentication packages using the manager's install command.
7. Writes `genoa.config/` (CLI-13), appends `.genoacms/` to `.gitignore` unless a line already holds it, and prints the next steps, naming `genoa deploy --config genoa.config/production.ts`.

| Package manager | Init command | Install command |
| :-- | :-- | :-- |
| `npm` | `npm init -y` | `npm install <name>` |
| `pnpm` | `pnpm init` | `pnpm add <name>` |
| `yarn` | `yarn init -y` | `yarn add <name>` |

- Test: `packages/cli/src/init.test.js`
- Level: unit

#### CLI-13 · init's templates

`genoa.config/` receives `development.ts`, `production.ts`, `collections.ts`, `authorization.ts`, `security.ts` and `languages.ts`, rendered from the CLI's templates by replacing each `%name%` token the chosen values define. The values per suite (`storage`, `database`, `secrets`, `deployment`, `target`):

| Suite | Values |
| :-- | :-- |
| GCP | `@genoacms/adapter-gcp/storage`, `/database`, `/secrets`, `/deployment`, target `gcp` |
| AWS | `@genoacms/adapter-aws/storage`, `/database`, `/secrets`, `/deployment`, target `aws` (LF5) |
| none | `TODO: storage adapter`, `TODO: database adapter`, `TODO: secrets adapter`, `TODO: deployment adapter`, target `cloud` |

`authentication` is `@genoacms/authentication-adapter-array` for the array adapter, else `TODO: authentication adapter`. A `TODO` specifier is refused by the loader until it is replaced.

- Test: `packages/cli/src/init.test.js`
- Level: unit

### Help and guidance

#### CLI-14 · Usage

`genoa -h` or `genoa --help`, with no command, prints to standard output the usage line, every command with its summary, the flags with their meaning and defaults, and the line `Run genoa <command> --help for a command's usage.`, and exits 0, once the arguments parse (CLI-1). It needs no project and imports neither a command nor the config loader (LD2).

- Test: `packages/cli/src/main.test.js`
- Level: integration

#### CLI-15 · A command's usage

`genoa <command> -h` or `--help` prints to standard output that command's usage line, its summary, the flags it uses with their defaults, its default mode, and at least one example, and exits 0, without running the command or resolving a project. `deploy`'s and `build`'s examples include `--config genoa.config/production.ts`. `run --help` prints `dev`'s usage.

- Test: `packages/cli/src/main.test.js`
- Level: integration

#### CLI-16 · Version

`genoa -v` or `genoa --version` prints the CLI's version from its `package.json`, alone on one line, and exits 0, once the arguments parse (CLI-1). It needs no project and imports neither a command nor the config loader (LD2). With both, help wins.

- Test: `packages/cli/src/main.test.js`
- Level: integration

#### CLI-17 · Unknown command

A command that is not one of CLI-2's, nor `run`, the empty string included, fails with `cli/unknown-command: <command>` followed by the usage of CLI-14 on standard error, and exits 1, in a terminal or not.

- Test: `packages/cli/src/main.test.js`
- Level: integration

#### CLI-18 · No command

Without a command, when standard input and standard output are both terminals, the CLI opens the interactive menu of every command. Otherwise it prints `cli/no-command` followed by the usage on standard error and exits 1 (LD3).

- Test: `packages/cli/src/commands.test.js`, `packages/cli/src/main.test.js`
- Level: unit, integration

#### CLI-19 · Naming the production config

When `build` or `deploy` runs in `production` mode without `--config`, and loading the config fails with an issue `config/development-only`, the CLI prints after the error: `The config loaded was <path>, found by default; a production config is named explicitly.` with `<path>` relative to the root, and, when `genoa.config/production.ts` is a file under the root, `Run: genoa <command> [target] --config genoa.config/production.ts` with the command and target as given. It exits 1 as CLI-4.

- Test: `packages/cli/src/hint.test.js`, `packages/cli/src/main.test.js`
- Level: unit, integration

### Installation

#### CLI-20 · The `genoa` command

Installing `@genoacms/cli` puts one command of its own on the project's path, named `genoa`, which runs the CLI.

- Test: `packages/cli/src/main.test.js`
- Level: integration

#### CLI-21 · Building from the published packages

In a project outside the repository that installs, with pnpm and without devDependencies, `@genoacms/cli`, `@genoacms/core`, `@genoacms/config` and the adapters its config names, as `pnpm pack` packs them, `genoa build` succeeds for an `@genoacms/adapter-node` target and for an `@genoacms/adapter-gcp/deployment` target, and `genoa deploy` succeeds for an `@genoacms/adapter-node` target. Neither needs a package that a GenoaCMS package declares only in `devDependencies` (LF19).

- Test: `packages/cli/e2e/publishedPackages.test.js`
- Level: e2e

#### CLI-22 · `init` refuses build scripts for pnpm

Before the first package install in `init` (CLI-12), when the chosen package manager is `pnpm` and
`pnpm --version` reports major version 11 or later, `init` ensures `esbuild: false` and
`protobufjs: false` appear under `allowBuilds` in the nearest `pnpm-workspace.yaml` in the working
directory or any ancestor directory, or creates `pnpm-workspace.yaml` in the working directory when
none exists (LD5). Any entry already present under `allowBuilds` keeps its value, and all other
keys and comments in the file remain intact. A file that already contains both entries is not
written, nor is one that is not valid YAML, is not a mapping, or whose `allowBuilds` is neither empty
nor a mapping. When `pnpm` is below major version 11, or its version cannot be read, no
`pnpm-workspace.yaml` is created or modified.

- Test: `packages/cli/src/init.test.js`
- Level: unit
