---
'@genoacms/sdk': patch
---

A site can show the saved, unpublished draft of a page in place (RFC-0068). `genoa.preview({ origin })` accepts the signed drafts the page editor posts to the window, and `<GenoaPage>` shows a draft of its page. A site without a framework package follows a page with `genoa.ondraft`. `verifier.pageDraft` verifies and reads a draft. The page editor of `@genoacms/core` sends them (RFC-0069).
