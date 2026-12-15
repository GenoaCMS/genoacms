---
'@genoacms/core': minor
---

The page editor keeps one working draft. Editing, adding, removing and reordering nodes happen in the browser, and one save writes the whole page; undo and redo step through unsaved changes first. Ctrl/Cmd+S saves, and a conflicting save no longer overwrites a newer version. The per-node form actions are replaced by remote commands.
