---
'@genoacms/core': patch
---

The composition preview no longer stops, or asks the server for preview grants without end, when the computer's clock is wrong or the computer has slept. After `Reload`, it stays live for as long as the page is open, and a preview that has stopped starts again.

A saved link to a composition that no longer exists now shows `Preview unavailable` with the reason, as building the composition would fail, instead of previewing an empty link. A link typed while the preview is still updating is no longer shown without its address. When storage fails, the preview says so instead of showing empty links.

In the composition editor, a document picked but not yet saved keeps showing after you switch to another node and back. When the preview URL or the webhook URLs cannot be saved, the reason is shown, and unsaved edits stay.

The activity record of a saved composition now also names a component moved to another slot of the same parent.
