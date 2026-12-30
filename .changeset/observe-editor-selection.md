---
'@genoacms/sdk': minor
---

A previewed site can follow the node selected in the composition editor: `genoa.selectedNode(composition)` reads it, and `genoa.onselection(composition, listener)` is called when it changes. A renderer without DOM elements, such as a 3D scene, can then move to it.

Breaking for code that implements the `Genoa` interface itself: it needs both new members.
