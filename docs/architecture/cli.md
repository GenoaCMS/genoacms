---
type: architecture
title: Command-line interface
namespace: CLI
codes: [COMMAND]
verified: 98af6d9a
---

# Command-line interface

## Overview

`@genoacms/cli` is the operator's tool: the `genoa` command. It scaffolds a project (`init`), runs
it locally (`dev`), builds and deploys it (`build`, `deploy`), and runs the operator tasks that must
not sit behind a CMS session (`rotate-root`, `roles`, `database`). It drives core's own Vite and
SvelteKit and passes them the facts they need through the environment (`build.md` BUILD.D-7). The
config file format and the loader's rules belong to [`configuration.md`](configuration.md), and the
build, the artifact and the deployment targets to [`build.md`](build.md); this document covers what
the operator types and sees.

```
genoa <command> [target] [flags]
  args      parse argv strictly; -h, --help, -v, --version answered here
  project   root = cwd, --config against cwd, core = the project or its installed @genoacms/core
  command   dev, build, deploy: spawn core's Vite (cwd = core) with GENOA_* (D7)
            rotate-root: run core's script through Vite's server API
            passkey-link, passkey-reset: run core's scripts the same way
            database, roles: load the config themselves; init: no project at all
  failure   message to stderr, exit 1
```

### Use cases

```mermaid
flowchart LR
  operator[Operator]
  subgraph cli [genoa]
    J-1([Start a project])
    J-2([Run it locally])
    J-3([Build and deploy])
    J-4([Rotate the root key])
    J-5([Compose a role])
    J-6([Delete a dynamic collection])
    J-7([Let people in with passkeys])
  end
  operator --- J-1 & J-2 & J-3 & J-4 & J-5 & J-6 & J-7
```

| # | Use case | Actors | Statements |
| :-- | :-- | :-- | :-- |
| J-1 | Start a project | Operator | COMMAND-12, COMMAND-13, COMMAND-22 |
| J-2 | Run it locally | Operator | COMMAND-6 |
| J-3 | Build and deploy | Operator | |
| J-4 | Rotate the root key | Operator | COMMAND-9 |
| J-5 | Compose a role | Operator | COMMAND-11 |
| J-6 | Delete a dynamic collection | Operator | COMMAND-10 |
| J-7 | Let people in with passkeys (`passkeys.md` PASSKEYS.J-1, PASSKEYS.J-5) | Operator | COMMAND-23, COMMAND-24 |

### Open findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-7 | **`database`'s "Add a collection" does nothing** (COMMAND-10). It clears the console and returns to nothing; adding a dynamic collection was never implemented. | open: what it should do is undecided |

## Specification

### Invocation

#### CLI.COMMAND-1 · Arguments

`genoa [command] [target] [flags]`. The first positional is the command, the second the target; further positionals are ignored. Flags: `-c`/`--config <file>`, `-m`/`--mode <mode>`, `--no-inline`, `-h`/`--help`, `-v`/`--version`. Parsing is strict: an unknown flag, or `--config` or `--mode` without a value, fails with the parser's message, and an empty `--config` fails with `cli/invalid-config: --config must name a file` (F-10). A mode is `development` or `production`, or their aliases `dev` and `prod`, which are replaced by the full name before anything else reads the mode, so `GENOA_MODE` and every message carry the full name (U-4). Any other mode fails with `cli/invalid-mode: --mode must be development (dev) or production (prod), not <mode>`. `run` is an alias of `dev`. Every command accepts every flag; a flag a command does not use is ignored.

- Test: `packages/cli/src/args.test.js`
- Level: unit

#### CLI.COMMAND-2 · Commands and default modes

The commands, with the mode used when `--mode` is absent: `init` (none), `dev` (`development`), `build` (`production`), `deploy` (`production`), `database` (`development`), `roles` (`development`), `rotate-root` (`development`), `passkey-link` (`development`), `passkey-reset` (`development`).

- Test: `packages/cli/src/commands.test.js`
- Level: unit

#### CLI.COMMAND-3 · Project

Every command but `init` runs in a project: its root is the working directory, `--config` is resolved against it, and core is the root itself when the root's `package.json` is named `@genoacms/core`, else the `@genoacms/core` the root resolves. When neither holds, the command fails with `cli/core-not-installed: install @genoacms/core in <root>`.

- Test: `packages/cli/src/project.test.js`
- Level: unit

#### CLI.COMMAND-4 · Failure

Any error of a command is printed to standard error as its message alone, and the process exits with 1.

- Test: `packages/cli/src/main.test.js`
- Level: integration

#### CLI.COMMAND-5 · Environment for Vite

`dev`, `build` and `rotate-root` hand Vite `GENOA_PROJECT` (the root) and `GENOA_MODE`, plus
`GENOA_CONFIG` (the resolved `--config`) only when `--config` is given, `GENOA_TARGET` and
`GENOA_SILENT_INLINE=1` only for `build`, and `GENOA_NO_INLINE=1` only for `build` with `--no-inline`;
an unset value is never an empty string (`build.md` BUILD.D-7). No `GENOA_*` variable of the CLI's own
environment reaches Vite: those it does not set are removed (F-12). Vite runs from core's own
installation, with core as its working directory; a non-zero exit fails with
`cli/vite-failed: vite <arguments> exited with <code>`. `passkey-link` and
`passkey-reset` hand Vite what `rotate-root` does.

- Test: `packages/cli/src/environment.test.js`, `packages/cli/src/vite.test.js`
- Level: unit

### Commands

#### CLI.COMMAND-6 · dev

Runs `vite dev --host` in core.

- Test: `packages/cli/src/dev.test.js`
- Level: unit

#### CLI.COMMAND-7 · build

Loads the config with the mode, printing any production `config/inline` warnings once and refusing
inline values with `--no-inline` (`configuration.md` CONFIG.LOADER-14). The target is the positional target,
else `deployment.default`, else the first declared target. A config without targets fails with the
`ConfigError` `config/no-deployment-target`, and an undeclared target with `config/unknown-target`,
whose issue at `deployment.targets` reads `<target> is not a deployment target; known: <names>`. It
runs `vite build` in core with the environment of COMMAND-5 (passing `GENOA_SILENT_INLINE=1` so Vite and
SvelteKit's build workers do not repeat inline warnings, and `GENOA_NO_INLINE=1` when `--no-inline`
was passed), then writes the artifact's `package.json` into `<root>/.genoacms/build` (`build.md`
BUILD.D-9), warning about every import the dependency scan cannot see and listing the packages packed into
the artifact.

- Test: `packages/cli/src/build.test.js`
- Level: unit

#### CLI.COMMAND-8 · deploy

Runs `build`, then resolves the target's options on the operator's machine through a host over the built manifest, at the path `deployment.targets.<target>.options` and with the descriptor's `secretOptions`, and runs the target's procedure with `{ projectRoot, buildDir, workDir, target }`. `workDir` is `<root>/.genoacms/deploy/<target>`, emptied first. The host is closed whether the procedure succeeds or fails. Each phase (building, resolving, deploying) shows a progress line; a phase that fails ends it as `<phase> failed` (`Building CMS code failed`, `Resolving deployment options failed`, `Deploying code failed`), never as cancelled (F-11).

- Test: `packages/cli/src/deploy.test.js`
- Level: unit

#### CLI.COMMAND-9 · rotate-root

Warns what rotating the root trust anchor does and asks for confirmation, `No` by default. Declined or cancelled, it prints `Cancelled. Nothing was changed.` and changes nothing. Confirmed, it runs core's `scripts/rotate-root.ts` through Vite's server API with the environment of COMMAND-5 and `GENOACMS_CONFIRM_ROOT_ROTATION=1`. When the config has `authentication.passkeys`, or cannot be loaded, the warning also says that every passkey, setup link and session signed in with a passkey ends (`passkeys.md` PASSKEYS.KEY-15).

- Test: `packages/cli/src/rotateRoot.test.js`
- Level: unit

#### CLI.COMMAND-23 · passkey-link

`genoa passkey-link <subject>` makes a setup link for the person `passkey:<subject>` (`passkeys.md` PASSKEYS.KEY-7), through core as COMMAND-9 runs its script,
and prints it as the last line of standard output. Not in a terminal, it is the only line there. "In a terminal" is as in COMMAND-18.

| Case | What happens |
| :-- | :-- |
| no subject, in a terminal | asks for it, also when the command was chosen from the menu (COMMAND-18) |
| no subject, not in a terminal | fails with `cli/missing-subject` and the command's usage |
| the config has no `authentication.passkeys` | fails with `passkeys/not-configured` |
| the person is not known | fails with `passkeys/unknown-person: <subject>` |
| whether the person is known cannot be told (`passkeys.md` PASSKEYS.KEY-4) | fails with `passkeys/unavailable: <reason>` |
| a declared person, in a terminal | asks for the email to show, offering the one the document holds, and stores the answer |
| a declared person, not in a terminal | the email stays as it is |
| a question is cancelled | prints `Cancelled. Nothing was changed.` and changes nothing |

These are checked in this order: the subject, the config, the person. The question for the email comes last.
It needs no permission and asks for no confirmation: whoever can run it holds the instance's secrets.

- Test: `packages/cli/src/passkeyLink.test.js`, `packages/core/src/lib/script/passkeys/links.server.test.ts`, `packages/core/e2e/passkeys.test.ts`
- Level: unit, e2e

#### CLI.COMMAND-24 · passkey-reset

Without `authentication.passkeys` in the config, it fails with `passkeys/not-configured` before asking anything. Otherwise it warns
that every passkey, every open setup link and every session signed in with a passkey ends, and asks for confirmation, `No` by default. Declined or
cancelled, it prints `Cancelled. Nothing was changed.` and changes nothing. Confirmed, it resets the
document through core, as COMMAND-9 runs its script (`passkeys.md` PASSKEYS.KEY-14), and says to make new links with
`genoa passkey-link`.

- Test: `packages/cli/src/passkeyReset.test.js`
- Level: unit

#### CLI.COMMAND-10 · database

Loads the config, creates the host, and inside `try / finally` (always closing the host even when
opening storage fails) opens the default bucket's storage provider and runs the menu in a loop:
- delete a collection: lists the objects in `.genoacms/databases/<database>/collections/` of that
  bucket, following every page, for each database of the configuration in key order, offers each as
  `<database>/<file name>` plus `Exit`, deletes the one chosen (doing nothing if cancelled via
  `isCancel` or `Exit`), and returns to the mode menu;
- continue: shows the mode menu again;
- exit or prompt cancellation (`isCancel`): ends the loop and closes the host.
Adding a collection is offered but does nothing (F-7) and returns to the mode menu.

- Test: `packages/cli/src/database.test.js`
- Level: unit

#### CLI.COMMAND-11 · roles

Composes a role or an assignment and prints it as JavaScript to paste into `authorization`; it writes no file. Permissions are offered grouped by domain. A resource-scoped permission offers the buckets or collections the config declares and `*`, or free text when the config cannot be loaded or declares none; a database read or write grant may be narrowed to fields. An assignment's prompt lists the roles the config declares (F-6). It offers `passkey` after the declared providers when the config has `authentication.passkeys`. A config that cannot be loaded is reported as a warning, and composing goes on. A role name is printed as written when it is a JavaScript identifier, and as a JSON string otherwise, as keys are, so the printed text is always valid JavaScript.

- Test: `packages/cli/src/roles.test.js`, `packages/cli/src/declaration.test.js`
- Level: unit

#### CLI.COMMAND-12 · init

Scaffolds a project in the working directory and needs none:

1. Refuses with `cli/config-exists: <path>` before any prompt, install or write when `genoa.config.ts` or any file it would write exists.
2. Detects the package manager from the lock file (`package-lock.json` → `npm`, `pnpm-lock.yaml` → `pnpm`, `yarn.lock` → `yarn`), or asks when none is present.
3. When there is no `package.json`, initializes one with the manager's init command.
4. Asks for an adapter suite (`gcp`, `aws`, or none) and an authentication adapter (`array` or none).
5. When the manager is `pnpm` of major version 11 or later, updates `allowBuilds` in `pnpm-workspace.yaml` (COMMAND-22).
6. Installs `@genoacms/core`, `@genoacms/config`, `@genoacms/contracts`, `@genoacms/adapter-secrets-env`, `@genoacms/adapter-node`, `@genoacms/language-adapter-ts`, and the chosen suite and authentication packages using the manager's install command.
7. Writes `genoa.config/` (COMMAND-13), appends `.genoacms/` to `.gitignore` unless a line already holds it, and prints the next steps, naming `genoa deploy --config genoa.config/production.ts`.

| Package manager | Init command | Install command |
| :-- | :-- | :-- |
| `npm` | `npm init -y` | `npm install <name>` |
| `pnpm` | `pnpm init` | `pnpm add <name>` |
| `yarn` | `yarn init -y` | `yarn add <name>` |

- Test: `packages/cli/src/init.test.js`
- Level: unit

#### CLI.COMMAND-13 · init's templates

`genoa.config/` receives `development.ts`, `production.ts`, `collections.ts`, `authorization.ts`, `security.ts` and `languages.ts`, rendered from the CLI's templates by replacing each `%name%` token the chosen values define. The values per suite (`storage`, `database`, `secrets`, `deployment`, `target`):

| Suite | Values |
| :-- | :-- |
| GCP | `@genoacms/adapter-gcp/storage`, `/database`, `/secrets`, `/deployment`, target `gcp` |
| AWS | `@genoacms/adapter-aws/storage`, `/database`, `/secrets`, `/deployment`, target `aws` (F-5) |
| none | `TODO: storage adapter`, `TODO: database adapter`, `TODO: secrets adapter`, `TODO: deployment adapter`, target `cloud` |

`authentication` is `@genoacms/authentication-adapter-array` for the array adapter, else `TODO: authentication adapter`. A `TODO` specifier is refused by the loader until it is replaced.

- Test: `packages/cli/src/init.test.js`
- Level: unit

### Help and guidance

#### CLI.COMMAND-14 · Usage

`genoa -h` or `genoa --help`, with no command, prints to standard output the usage line, every command with its summary, the flags with their meaning and defaults, and the line `Run genoa <command> --help for a command's usage.`, and exits 0, once the arguments parse (COMMAND-1). It needs no project and imports neither a command nor the config loader (D-2).

- Test: `packages/cli/src/main.test.js`
- Level: integration

#### CLI.COMMAND-15 · A command's usage

`genoa <command> -h` or `--help` prints to standard output that command's usage line, its summary, the flags it uses with their defaults, its default mode, and at least one example, and exits 0, without running the command or resolving a project. `deploy`'s and `build`'s examples include `--config genoa.config/production.ts`. `run --help` prints `dev`'s usage.

- Test: `packages/cli/src/main.test.js`
- Level: integration

#### CLI.COMMAND-16 · Version

`genoa -v` or `genoa --version` prints the CLI's version from its `package.json`, alone on one line, and exits 0, once the arguments parse (COMMAND-1). It needs no project and imports neither a command nor the config loader (D-2). With both, help wins.

- Test: `packages/cli/src/main.test.js`
- Level: integration

#### CLI.COMMAND-17 · Unknown command

A command that is not one of COMMAND-2's, nor `run`, the empty string included, fails with `cli/unknown-command: <command>` followed by the usage of COMMAND-14 on standard error, and exits 1, in a terminal or not.

- Test: `packages/cli/src/main.test.js`
- Level: integration

#### CLI.COMMAND-18 · No command

Without a command, when standard input and standard output are both terminals, the CLI opens the interactive menu of every command. Otherwise it prints `cli/no-command` followed by the usage on standard error and exits 1 (D-3).

- Test: `packages/cli/src/commands.test.js`, `packages/cli/src/main.test.js`
- Level: unit, integration

#### CLI.COMMAND-19 · Naming the production config

When `build` or `deploy` runs in `production` mode without `--config`, and loading the config fails with an issue `config/development-only`, the CLI prints after the error: `The config loaded was <path>, found by default; a production config is named explicitly.` with `<path>` relative to the root, and, when `genoa.config/production.ts` is a file under the root, `Run: genoa <command> [target] --config genoa.config/production.ts` with the command and target as given. It exits 1 as COMMAND-4.

- Test: `packages/cli/src/hint.test.js`, `packages/cli/src/main.test.js`
- Level: unit, integration

### Installation

#### CLI.COMMAND-20 · The `genoa` command

Installing `@genoacms/cli` puts one command of its own on the project's path, named `genoa`, which runs the CLI.

- Test: `packages/cli/src/main.test.js`
- Level: integration

#### CLI.COMMAND-21 · Building from the published packages

In a project outside the repository that installs, with pnpm and without devDependencies, `@genoacms/cli`, `@genoacms/core`, `@genoacms/config` and the adapters its config names, as `pnpm pack` packs them, `genoa build` succeeds for an `@genoacms/adapter-node` target and for an `@genoacms/adapter-gcp/deployment` target, and `genoa deploy` succeeds for an `@genoacms/adapter-node` target. Neither needs a package that a GenoaCMS package declares only in `devDependencies` (F-19).

- Test: `packages/cli/e2e/publishedPackages.test.js`
- Level: e2e

#### CLI.COMMAND-22 · `init` refuses build scripts for pnpm

Before the first package install in `init` (COMMAND-12), when the chosen package manager is `pnpm` and
`pnpm --version` reports major version 11 or later, `init` ensures `esbuild: false` and
`protobufjs: false` appear under `allowBuilds` in the nearest `pnpm-workspace.yaml` in the working
directory or any ancestor directory, or creates `pnpm-workspace.yaml` in the working directory when
none exists (D-5). Any entry already present under `allowBuilds` keeps its value, and all other
keys and comments in the file remain intact. A file that already contains both entries is not
written, nor is one that is not valid YAML, is not a mapping, or whose `allowBuilds` is neither empty
nor a mapping. When `pnpm` is below major version 11, or its version cannot be read, no
`pnpm-workspace.yaml` is created or modified.

- Test: `packages/cli/src/init.test.js`
- Level: unit

## Decisions

Read a decision's reasons before changing a statement it names.

| # | Decision | Statements | |
| :-- | :-- | :-- | :-- |
| D-1 | One command table drives the menu, the help and the dispatch | COMMAND-2, COMMAND-14, COMMAND-15 | [why](cli.background.md#d-1) |
| D-2 | Help and version need no project | COMMAND-14, COMMAND-16 | [why](cli.background.md#d-2) |
| D-3 | Without a terminal, no command is an error | COMMAND-17, COMMAND-18 | [why](cli.background.md#d-3) |
| D-4 | The production-config hint is the CLI's, not the loader's | COMMAND-19 | [why](cli.background.md#d-4) |
| D-5 | `init` refuses dependency build scripts for pnpm 11+ instead of allowing them | COMMAND-22 | [why](cli.background.md#d-5) |

## Scenarios

### CLI.J-3a · An operator builds and deploys from the published packages

COMMAND-7, COMMAND-8, COMMAND-21.

```mermaid
sequenceDiagram
  actor O as Operator
  participant G as genoa
  participant C as Core's Vite
  participant T as Target's procedure
  O->>G: genoa deploy <target>
  G->>G: load the config, pick the target (COMMAND-7)
  G->>C: vite build in core, then write the artifact's package.json (COMMAND-7)
  G->>G: resolve the target's options through a host (COMMAND-8)
  G->>T: run with projectRoot, buildDir, workDir, target (COMMAND-8)
  T-->>O: deployed, needing no devDependency of a GenoaCMS package (COMMAND-21)
```
