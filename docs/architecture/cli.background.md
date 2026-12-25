---
type: background
---

# Command-line interface: background

Why [`cli.md`](cli.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-1

**One command table drives the menu, the help and the dispatch (U-2; COMMAND-2, COMMAND-14, COMMAND-15).** Each command's name, summary, usage, flags, default mode and examples are declared once.
*Why:* three lists of commands, in the menu, in the help and in the dispatch, drift apart; the
help is only worth having if it says what the dispatch does.
*Cost:* help text lives in code, next to the command it describes, rather than in a README.

### D-2

**Help and version need no project (U-2; COMMAND-14, COMMAND-16).** They are answered right after
parsing, before the project is resolved and before any command module or the config loader is
imported (F-13).
*Why:* `genoa --help` is what someone types before a project exists, and in a directory where
`@genoacms/core` is not installed every other path fails with `cli/core-not-installed`. The config
loader brings Vite and esbuild, and help must work while either is broken.
*Cost:* none beyond a branch in the entry point.

### D-3

**Without a terminal, no command is an error (U-2; COMMAND-17, COMMAND-18).** The interactive menu
opens only when standard input and output are terminals; otherwise the CLI prints the usage and
fails. An unknown command fails everywhere.
*Why:* a CI job or a script that calls `genoa` without a valid command must fail visibly instead of
waiting on a prompt nobody answers, and a mistyped command (`genoa deplyo`) must not open a menu that
hides the typo.
*Cost:* `genoa` piped through another program no longer prompts.

### D-4

**The production-config hint is the CLI's, not the loader's (U-3; COMMAND-19).** The loader keeps
U12 and its messages; the CLI adds the hint, because only the CLI knows that `--config` was not
given.
*Why:* the loader also runs inside Vite, where `--config` means nothing, and U12's guard is what
stops a development config from reaching production.
*Cost:* the hint covers the refusal of a development-only adapter (`config/development-only`), the
first error a default-found development config meets in production; other errors of that config
carry no hint.

### D-5

**`init` refuses dependency build scripts for pnpm 11+ instead of allowing them (U-6; COMMAND-22; F-20).** (RFC-0074.) Before its first install with pnpm major 11 or later, `init` adds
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

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-1 | 2026-10-02: the CLI has its own Specification, this document, covering every command as it is, drift-audited against the code. `configuration.md` §9, since 2026-10-02 the lifecycle in `build.md`, points here for the CLI. | this document |
| U-2 | 2026-10-02: the CLI answers `-h`/`--help` with the usage of every command, `<command> --help` with that command's, and `-v`/`--version` with its version; an unknown command is an error with the usage, not the menu. A terminal without a command still opens the menu. | D-1 to D-3 |
| U-3 | 2026-10-02: when a production run refuses a development-only adapter of the config the default lookup found, the CLI names that file and says how to name the production config. The default lookup itself is unchanged (`configuration.md` CONFIG.U-12). | D-4 |
| U-4 | 2026-10-02: `-c` is short for `--config` and `-m` for `--mode`, and `--mode` also takes `dev` for `development` and `prod` for `production`. | COMMAND-1 |
| U-5 | 2026-12-12: `genoa database` opens the storage provider inside `try/finally` so the host always closes on failure (`F-17`), handles `@clack/prompts` cancellation cleanly on both menus, and returns to the mode menu after deleting a collection (`F-18`, RFC-0061). | COMMAND-10 |
| U-6 | 2026-12-21: `genoa init` uses each package manager's own init and add commands (F-21, F-22) and writes `allowBuilds` refusing `esbuild` and `protobufjs` for pnpm 11 and later before installing (F-20; issue #56). | D-5; COMMAND-12, COMMAND-22, RFC-0074 |

## Closed findings

| # | Finding | State |
| :-- | :-- | :-- |
| F-1 | *History.* **`configuration.md` documented a flag the CLI does not have.** Its §9 lifecycle and P3 gave `genoa build --development`; RFC-0015 replaced it with `--mode development`, and `--development` is refused as an unknown option. | fixed: `configuration.md` corrected with this document |
| F-2 | *History.* **An unknown command opens the menu** (COMMAND-17). `genoa deplyo` opens the interactive menu without saying the command is unknown, and without a terminal the menu cannot be answered. | fixed, RFC-0028 |
| F-3 | *History.* **No help and no version** (COMMAND-14 to COMMAND-16). `-h`, `--help`, `-v` and `--version` are refused as unknown options; the commands and their flags are documented only in RFCs. | fixed, RFC-0028 |
| F-4 | *History.* **A refused production run does not say which config it loaded** (COMMAND-19). `genoa deploy --mode production` without `--config` loads `genoa.config/development.ts` (U12) and fails with `@genoacms/adapter-secrets-env is for development only`, which reads as if the production config were wrong (author, 2026-10-02). | fixed, RFC-0028 |
| F-5 | *History.* **`init`'s AWS suite has no secrets adapter** (COMMAND-13). It scaffolds `TODO: secrets adapter`, although `@genoacms/adapter-aws/secrets` exists since RFC-0026. | fixed, RFC-0028 |
| F-6 | *History.* **`roles` never offers the declared roles for an assignment** (COMMAND-11). It reads the roles from the catalog, which never contains them, so the prompt never lists any. | fixed, RFC-0028 |
| F-9 | *History.* **`roles` and `rotate-root` hide `--mode` from their help** (COMMAND-15). RFC-0028's command table gave them only `--config`, while both use the mode: `roles` loads the config in it and `rotate-root` hands it to Vite. Found by S-2. | fixed, RFC-0028 |
| F-10 | *History.* **An empty `--config` is accepted** (COMMAND-1). `genoa build -c ''` resolves to the project directory itself and fails in the loader with `config/evaluation-failed`. Found by S-2. | fixed, RFC-0028 |
| F-11 | *History.* **A failed deploy step prints `Canceled`** (COMMAND-8). The step's progress line is still running when the CLI exits, and its library ends it as cancelled, which reads as if the operator had cancelled. Found by S-2. | fixed, RFC-0028 |
| F-12 | *History.* **The shell's `GENOA_*` variables reach Vite** (COMMAND-5). Vite inherits the CLI's environment, so an exported `GENOA_CONFIG` or `GENOA_TARGET` makes Vite build another config or target than the one the CLI loaded and checked. Found by S-2. | fixed, RFC-0028 |
| F-13 | *History.* **Help imports the config loader** (COMMAND-14, COMMAND-16). `index.js` imports the project resolution and the hint statically, and with them `@genoacms/config/load`, Vite and esbuild, so a broken install of either breaks `--help`. Found by S-2. | fixed, RFC-0028 |
| F-8 | *History.* **No test level runs the CLI's tests.** They use `node --test` under a `test:unit` script, and the package's `test` script runs the CLI itself, so `scripts/test-level.mjs`, which runs packages whose `test` script is Vitest, skips the package. | fixed, RFC-0028 |
| F-14 | *History.* **`init` refuses an existing config only after initializing the project and installing every package** (COMMAND-12, S-3). It runs `<package manager> init -y` and the installs first, and looks for an existing config only when it writes it, so "before writing anything" holds only for `genoa.config/` and `.gitignore`. The test calls the check directly, so it cannot see the order. || fixed, RFC-0033 |
| F-15 | *History.* **`roles` prints invalid JavaScript for a role name that is not an identifier** (COMMAND-11, S-3). The name is printed bare, so `Content editor` prints `Content editor: [...]`. Keys inside the grants are quoted; the role name is not. || fixed, RFC-0033 |
| F-16 | *History.* **The installed command is `cli`, not `genoa`** (COMMAND-20). `package.json` gives `bin` as a bare path, which npm and pnpm link under the unscoped package name, so after `npm install -D @genoacms/cli` the project has `node_modules/.bin/cli` and `npx genoa` fails with `could not determine executable to run`. The getting-started guide and this document name the command `genoa`. Found by a smoke install of packed tarballs (author, 2026-10-09). || fixed, RFC-0034 |
| F-17 | *History.* **`database` does not close the host when the storage cannot be opened** (COMMAND-10). The host is created and `storageForBucket` awaited before the `try` whose `finally` closes it, so a rejection leaves the host open. Found by the falsification audit of RFC-0035 on 2026-10-11 by reading the code. | fixed, RFC-0061 (`5b69234a`) |
| F-18 | *History.* **Cancelling a `database` menu is not handled** (COMMAND-10). Cancelling the mode menu shows it again, like continue; cancelling the collection menu passes clack's cancel symbol to `deleteObject` as a name. After a deletion the command ends instead of showing the menu again, which COMMAND-10 does not say. Found by the falsification audit of RFC-0035 on 2026-10-11 by reading the code. | fixed, RFC-0061 (`5b69234a`) |
| F-19 | *History.* **`genoa build` fails in every project that installs core 0.5.0** (COMMAND-21). Two causes, both from RFC-0043, each enough on its own. Core's `vite.config.ts`, which every `vite build`, `vite dev` and `rotate-root` loads, imports `@vitest/browser-playwright`, a devDependency of core that no install outside the repository has: `failed to load config from …/@genoacms/core/vite.config.ts`, `ERR_MODULE_NOT_FOUND`, `cli/vite-failed: vite build exited with 1`. Without that import, SvelteKit refuses the client build with `server_only_import` for every `*.remote.ts` route module, because it treats a remote module under `node_modules` as one only when its package lists `@sveltejs/kit` in `peerDependencies` (`build.md` BUILD.F-31), and core lists it only in `dependencies`. CI did not see either: the repository builds core where it is checked out, with its devDependencies installed and outside any `node_modules`. Found by the author deploying the central instance of `business-framework` (core 0.5.0, cli 0.3.2, pnpm), 2026-10-30, and reproduced with `pnpm pack` tarballs in a fresh project. | fixed, RFC-0043 amendment |
| F-20 | **`genoa init` exits 1 during package installation on pnpm 11 and 12** (COMMAND-22). Measured 2026-12-21 on pnpm 11.29 and 12.30: installing exits 1 with `ERR_PNPM_IGNORED_BUILDS` when a dependency's build script is neither allowed nor refused (`esbuild` and `protobufjs` for the GCP suite; `esbuild` for AWS), even though the packages are installed. pnpm 10 only warns, and pnpm 9 runs scripts (issue #56). | fixed, RFC-0074 (`98af6d9a`) |
| F-21 | **`genoa init` fails at its first step in an empty directory on pnpm 9 and 10** (COMMAND-12). Measured 2026-12-21 on pnpm 9, 10.6 and 10.34: `pnpm init -y` fails with `Unknown option: 'y'`. Plain `pnpm init` works on pnpm 9 to 12 and asks nothing. | fixed, RFC-0074 (`98af6d9a`) |
| F-22 | **`genoa init` fails to install packages with Yarn** (COMMAND-12). Measured 2026-12-21 on Yarn 1.22 and 4.19: `yarn install <name>` fails, while `yarn add <name>` works on both. | fixed, RFC-0074 (`98af6d9a`) |

## Verification

- **S-1, drift audit of the CLI against RFC-0015 and `configuration.md`, at `7174f7f`, 2026-10-02.** Every module of `packages/cli/src` was read against both. The mismatches are F-1, F-2 and F-5 to F-8; the rest of the behavior below is the code's, stated as found.
- **S-2, falsification audit of COMMAND-1, COMMAND-11, COMMAND-13 and COMMAND-14 to COMMAND-19, at `69f955d`, 2026-10-02.** An agent that wrote none of RFC-0028's code ran the CLI against each statement and mutated a copy of the code under its tests. It found F-9 to F-13, and fourteen mutations that broke a statement while every test passed, in COMMAND-1, COMMAND-11, COMMAND-13 to COMMAND-15, COMMAND-17 to COMMAND-19; RFC-0028 adds the tests that catch them.
- **S-3, drift audit of this document, `configuration.md`, `build.md`, `host.md`, `secrets.md` and `identities.md` against their code, at `9f43931`, 2026-10-08.** Read-only; the packages' unit tests were run. It reports D1 to D26 and T1 to T6 in `docs-audit/drift-cli-config.md`. F-14 and F-15 record the ones RFC-0033 fixes; the others are recorded only in the report, by the author's choice (2026-10-09), until a later RFC takes them up. `identities.md` has no code yet; its IDENTITY.PASSWORD-6 vectors were recomputed and hold.
- **S-4, review and falsification audit of COMMAND-11 and COMMAND-12 as changed by RFC-0033, by an agent on another model (Sonnet) that wrote neither the code nor the tests, of the uncommitted implementation of RFC-0033, 2026-10-09.** 18 mutations; 7 passed every test: a role name quoted without escaping, or bare when it starts with a digit or holds a hyphen, a name not trimmed, and the early check skipping the first or last template. RFC-0033 added the tests that catch them before `c357deb`, and a re-check killed each.
- **S-5, falsification audit of COMMAND-20 as added by RFC-0034, by an agent that wrote neither the code nor the test, at `54b23b1`, 2026-10-10.** It mutated a copy of the package and installed `pnpm pack` tarballs with npm and pnpm; the statement held for both. Four mutations passed every test, because the test installed the package folder, which npm links without packing it or installing its dependencies, and ran only `--version`: `@clack/prompts` moved to `devDependencies`, a `publishConfig.bin` naming another command, and an entry point that only answers `--version`. It also read "one command" as covering the dependencies' commands, which a real install links too. RFC-0034 was amended: the statement says "of its own", and the test installs the packed package and runs `build` through it; a re-check failed the test under each mutation. A second bin entry, the string form of `bin` and a missing shebang were caught from the start; `files` and the executable bit cannot remove a bin, since npm and pnpm always ship and mark its target.

## History

*History.* The CLI started as an interactive menu over `npm explore` of core's scripts (2023). RFC-0015
(2026-09-27) rewrote it over `@genoacms/config`: it spawns core's Vite directly, passes the D7
environment, and gained `--config`, `--mode` and `--no-inline`. This document was written from the
code at `7174f7f`.
