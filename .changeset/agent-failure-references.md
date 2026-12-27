---
'@genoacms/core': minor
---

MCP agents no longer get the raw text of a failing store or service. Only refusals an agent can act on keep their text; every other failure answers a message naming the likely cause, with a reference to the full error in the server log.

The text after `tools/failed:` and `collection/unverifiable:` has changed, and every composition tool now answers `compositions/no-such-composition: <name>` for a missing composition.
