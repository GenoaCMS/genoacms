---
'@genoacms/core': patch
---

Opening a page, a component's source or registrar entry, the IAM screen and the signing keys reads each stored object once per request and runs independent reads together, so these screens wait for fewer storage round trips. The page editor renders without waiting for the composable components, and its slot picker shows `Loading components...` until they arrive or `Could not load components: <message>` when they cannot be read. Page data sent to the browser no longer carries the page's undo history, changing a page's preview URL no longer reads its components, and listing an internal directory no longer writes a placeholder object when the directory is empty. `/components/pages` opens with `pages:read` alone and offers creating a page only with `components:read`.
