---
'@genoacms/core': minor
---

The page editor shows the saved, unpublished page in the consuming site it frames (RFC-0069). The server builds the saved page as building would, signs it as a page draft with the instance's current key, and the editor posts it to the site, which shows it when it calls `genoa.preview({ origin })`. No draft is stored. Every build now records a digest of the contents it built, so the editor sends a draft on opening only when the saved page differs from its publication.

Breaking: a page's preview URL must be empty, or an `http:` or `https:` URL without a user name or password. The dialog and the agent tool `set_preview_url` refuse any other with `pages/invalid-preview-url:`, and a preview URL stored with another scheme is no longer framed.
