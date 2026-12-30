---
type: background
---

# Consumer demos: background

Why [`demos.md`](demos.md) is as it is, and how it came to be. Nothing here is normative.

## Reasons

### D-1

**The server is a pipe, and the browser verifies (ARTIFACT-2, SITE-5).** Nothing between the bucket and
the browser parses a document or checks a signature.
*Why:* a server that verified for the browser would be one the browser has to trust, and the SDK exists so
that nobody has to. If a function lied about a document, the browser would refuse it.
*Cost:* the instance's bucket is private, so something has to read it for the browser. Both ways of doing
so are temporary: once published documents can be mirrored somewhere public, the function and the
SvelteKit route go away, and `VITE_GENOACMS_ORIGIN` names the mirror.

### D-2

**What may leave the bucket is a list of whole paths, not a prefix (ARTIFACT-1).**
*Why:* drafts, component source, accounts and roles are under `.genoacms/` too, and the route is open to
anyone. A prefix would hand them over. A segment cannot hold a slash or start with a dot, so `..` cannot be
written rather than being searched for. A refused path gets 404, as an absent one does, because 403 would
say that the object exists.
*Cost:* a new kind of published document is refused until the list names it.

### D-3

**One allowlist and one reader, copied into the functions (ARTIFACT-1, ARTIFACT-2, DEPLOYMENT-1).** `build.sh`
copies the compiled files of `demo-support` beside the functions.
*Why:* Firebase installs a function from its own `package.json`, where a `workspace:*` dependency does not
resolve. The function first had a reader of its own, and the two disagreed about whether a credential is
needed: the static demos worked, and the SvelteKit one answered 500 to every request.
*Cost:* the functions declare the reader's dependencies a second time, and the versions can part (F-3).

### D-4

**A missing credential means the environment's identity (ARTIFACT-3, DEPLOYMENT-2).**
*Why:* a function has an identity of its own, and a key file would have to be put into its bundle. Access
is a grant on the bucket, so it is revoked without deploying. In the project `genoacms` the functions run as
the default compute service account, which could already read the bucket, so no grant was added.
`build.sh` writes the functions' `.env`, because the repository ignores every `.env`: a committed one would be
missing from a fresh clone, and the functions would run without a bucket's name.
*Cost:* a developer who forgot the credential is told that storage cannot be reached, not that it is missing.

### D-5

**SvelteKit runs on a function, and the other three are files (SITE-5, DEPLOYMENT-1).**
*Why:* the SvelteKit demo has a server route, which `adapter-static` refuses. It is built with this
repository's own `@genoacms/sveltekit-adapter-cloud-run-functions`, and so shows that adapter too. The other
three have nothing to render on a server.
*Cost:* two ways of serving the same documents, and a server that keeps failing after an outage at its
start (SDK.F-5).

The order of the rewrites matters: with the fallback first, a request for a document would be answered
with `index.html`, which the SDK reports as storage it cannot reach.

### D-6

**Every upload is searched for the credential itself (DEPLOYMENT-4).**
*Why:* a demo's `.env` holds a real service account, and Vite's `loadEnv` reads it during a build. Only
Vite's rule of inlining nothing but `VITE_*` keeps it out of the files, and this project does not control
that rule. A published key cannot be taken back. The check runs before each upload, so a deployment of one
site is checked too, and it looks for the credential rather than the words `private_key`, which a bundler may
rename.
*Cost:* the demos can be deployed only from a machine that has the credential.

A check that finds nothing looks the same when it cannot find anything. So it refuses to pass without a
credential, and first tries every form on the credential itself. That caught a first version, whose
part of the key had no line breaks and could not match a file that kept them.

### D-7

**What the sites share never calls the SDK for them (SITE-2).** `demo-support` holds settings, sentences,
styles and the bucket's reader.
*Why:* the demos are read as examples, so how a site hoists the SDK and shows a composition stands in the site
itself.
*Cost:* the same few lines stand in four sites.

## Author decisions

| # | Decision | Where |
| :-- | :-- | :-- |
| U-1 | 2026-12-25: the demos have a document of their own, not a part of `sdk.md`. | the document |

## Verification

- **`unit`.** `packages/demo-support/src/artifacts.test.ts` checks the list of paths, and
  `packages/demo-support/src/bucket.test.ts` what is cached without end, and a storage outage against a local
  server that answers 503.
- **S-1, the live sites, 2026-12-25.** Requests to the four sites: each served the key manifest and the tree of
  `siteHome` with `no-store`, answered a draft's path with 404 `Not a published document`, and was built for
  `siteHome`. The React and SvelteKit sites answered an absent page with 404 and `max-age=600` (F-2). No page was opened
  in a browser.
- **S-2, the leak check, when it was written.** With a key planted in `public/react`, `firebase deploy` stopped
  with `hosting predeploy error` and uploaded nothing. Recorded in the README of `demo-deploy`, without a date.

- **S-3, an independent check, 2026-12-25.** Another model compared the document with the code. It found F-6, and that
  ARTIFACT-2, SITE-3 and CONTENT-2 left out behavior or claimed more than the tests check. The statements were corrected.

## History

*History.* Until 2026-12-25 only `packages/demo-deploy/README.md` described the demos' deployment. It said the
live sites render `demoHome`. They render `siteHome`, the default since the voyage site replaced it.
