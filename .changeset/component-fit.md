---
'@genoacms/core': minor
---

**Breaking.** A component stands only where it can run. The composition editor, saving, the agent tools, building and the live preview refuse a
dynamic component that has no build for a platform the component above it is built for, with `compositions/does-not-fit`.

They also refuse, with `components/publish-again`, a dynamic component published before components had targets. **Publish each such component
again** before you add it to a composition, or build or preview a composition that holds it.
