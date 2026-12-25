---
'@genoacms/core': patch
---

The page preview no longer stops, or asks the server for preview grants without end, when the computer's clock is wrong or the computer has slept. After `Reload`, it stays live for as long as the page is open, and a preview that has stopped starts again.

A saved link to a page that no longer exists now shows `Preview unavailable` with the reason, as building the page would fail, instead of previewing an empty link. A link typed while the preview is still updating is no longer shown without its address. When storage fails, the preview says so instead of showing empty links.

In the page editor, a document picked but not yet saved keeps showing after you switch to another node and back. When the preview URL or the webhook URLs cannot be saved, the reason is shown, and unsaved edits stay.

The activity record of a saved page now also names a component moved to another slot of the same parent.
