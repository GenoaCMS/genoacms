---
type: rfc
number: 91
title: Markdown stays in its place
status: auditing
commits: [7151faf5, 0cf4df99, 8c07fd36]
audit: []
depends: []
architecture: [architecture/collections.md, architecture/components/build-and-preview.md, architecture/components/compositions.md]
changes: [COLLECTIONS.EDITOR-10 compatible, COMPONENTS.TREE-3 breaking, COMPONENTS.COMPOSITION-24 added]
written-against: 969f7ff4
commit-subject: "fix(core): markdown stays in its place (RFC-0091)"
---

# RFC-0091: Markdown stays in its place

<!-- Plane 1 — Behavior & Decisions (Human Review Surface). -->

## Summary

Markdown can no longer change anything around it. Until now, a `<style>` in a document's markdown restyled the whole CMS for
everyone who opened the document (COLLECTIONS.F-38), and one in a page's markdown restyled the published page
(COMPONENTS.F-51). A `<form>` in it could ask for a password there.

```text
In the markdown:   Hello <style>body { display: none }</style>

Before:  whoever opens the document sees an empty CMS
After:   whoever opens the document sees "Hello" in the preview, and the CMS around it as always
```

## Specification

### Decisions

| Decision | Reason | Cost |
| :-- | :-- | :-- |
| The preview is a sandboxed frame | Nothing in it can reach the CMS around it, whatever the markdown holds, so inline styles can stay | The preview scrolls in a box of its own instead of growing with its text |
| Pages lose `style` and `form` elements, and keep inline styles | Both act beyond the text they stand in. Coloured text is an ordinary wish | An inline `position: fixed` can still cover a published page |
| The preview shows what a page would show | An author would otherwise see a style that publishing takes away | The preview does not show `style` elements either |

### `architecture/collections.md`

#### COLLECTIONS.EDITOR-10 · Markdown

A markdown field edits its source in a code editor and shows it rendered beside it, or below it when the editor is
narrower than 42rem, as soon as the page is interactive. The preview shows the HTML that COMPONENTS.TREE-3 (values in the tree)
makes of the source, and follows each change without losing its scroll position.

Nothing in the preview reaches the CMS around it. It is a frame named `Preview`:

```html
<iframe title="Preview" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox">
```

| In the preview | What happens |
| :-- | :-- |
| a style, also one that covers the screen | it applies inside the frame only |
| a script, or a handler such as `onclick` | it does not run |
| a form | it cannot be sent |
| a link, also one in an SVG image, whatever its `target` and `rel` say | it opens in a new tab, which cannot reach the frame or the CMS |
| a link on a part of a formula (MathML) | it does nothing |
| more text than fits | the frame scrolls. Beside the code editor, the frame and its label are as high as the editor, and the frame is at least 15rem. Below it, it is 15rem |

It has the light or dark mode of the CMS, its scrollbar included, as soon as the page is interactive, and follows it when it
changes. Until then it is empty and shows what is behind it.

### `architecture/components/build-and-preview.md`

#### COMPONENTS.TREE-3 · Values in the tree

Only the row of `markdown` changes:

| Attribute type | Value in the tree |
| :-- | :-- |
| `markdown` | the HTML of `marked`, sanitized by DOMPurify, without `style` and `form` elements. What a `form` holds stays, and what a `style` holds goes |

A signed draft (COMPONENTS.PREVIEW-3) holds the same value as the built tree. A published page keeps what it has until it is
built again.

### `architecture/components/compositions.md`

#### COMPONENTS.COMPOSITION-24 · Editing a markdown attribute

`Open markdown editor` opens a dialog with the source on the left and a preview on the right, at any width. The preview is as
high as the dialog, and behaves as the table of COLLECTIONS.EDITOR-10 (markdown fields) says. Each change of the source changes the attribute's value.

### Scenarios

None changes. COLLECTIONS.J-3a (editing a document) walks COLLECTIONS.EDITOR-10 as before.

## Non-goals

- Limiting inline styles, on pages or in the preview.
- Markdown of documents that a site reads itself. The site gets the source and renders it as it likes.
- A content security policy for the CMS.
- Building pages again that already hold a `style` or a `form`.

## Critique

**Pros**
- Opening a document is safe whatever is in it, and stays so if the sanitizer misses something.
- One function makes HTML from markdown, where three places did it on their own.
- A link in the preview no longer replaces the CMS and loses unsaved changes.

**Cons & trade-offs**
- A page that uses a `style` or a `form` in markdown on purpose loses it at its next build. Nothing warns about it.
- The styles of the preview are loaded into each frame, so a document with many markdown fields holds them many times.

**Blindspots & missed edge cases**
- A published page keeps the `rel` of a link as the markdown has it. Only the preview sets its own.
- `allow-same-origin` lets the CMS write into the frame. Scripts stay blocked by the sandbox, but adding `allow-scripts` later would open it completely.
- A link to a place in the same text, `#there`, opens an empty tab in the preview. `marked` gives headings no `id`, so only markdown with its own HTML can hold such a place.
- An editor can still mislead with text and links that look like the CMS, inside the box.
- An image in markdown is loaded from wherever it says, as before, and tells that server who looks at it.
- Tried in Chromium only, on 2026-12-25. Firefox and Safari were not at hand.

<!-- Plane 2 — Implementation & Proof (Agent Blueprint). -->

## Implementation

All paths are under `packages/core/src/`.

One module renders markdown, `lib/script/markdown.ts`. It imports no DOM, so the server can use it too:

```ts
import type { DOMPurify } from 'dompurify'

/** COMPONENTS.TREE-3 */
export const markdownToHTML = (markdown: string, purifier: Pick<DOMPurify, 'sanitize'>): string
```

It is `purifier.sanitize(parser(lexer(markdown)), { FORBID_TAGS: ['style', 'form'] })`, with `parser` and `lexer` of `marked`,
because its `parse` is typed as if it could answer a promise. Its three callers:

- `parseMarkdown` in `lib/script/components/page/tree/index.ts`, with its `sharedPurifier()`;
- `markdownToHTML` in `lib/script/components/page/preview/clientDraft.ts`, with the browser's DOMPurify, replaced by the import;
- `lib/components/MarkdownViewer.svelte`, with the browser's DOMPurify.

`MarkdownViewer.svelte` keeps its prop `markdown`, and renders the frame alone, `h-full w-full min-h-[15rem]`:

- `srcdoc` is a constant shell: `<!doctype html>`, `<base target="_blank">`, the two style sheets, and `<body class="markdown-body">`.
- The style sheets are `github-markdown-css/github-markdown-light.css?inline` and `github-markdown-dark.css?inline`. Each also sets the `color-scheme` of `:root`, because the scrollbar follows that and not the one of the `body`. The one not in use has `media="not all"`. In the shell that is both, because the server does not know the mode.
- The `body` has a padding of `1rem`, because the style sheets take its margin away.
- The HTML is set as the `innerHTML` of the frame's `body` as soon as the shell is there, and on each change of `markdown`. The shell is never loaded again, because that would lose the scroll position.
- The shell is there when `contentDocument.body` has the class `markdown-body`. After hydration it often is already, and `load` never comes. Before it, the body is that of `about:blank`, and `load` is awaited. Both cases have to work, or COLLECTIONS.F-16 is back.
- Right after `innerHTML` is set, every `a` and `area` in the body, SVG ones included, gets `target="_blank"` and `rel="noopener noreferrer"`. The `base` alone does not reach an SVG link, and a `rel="opener"` in the markdown would override it.
- At the same time, every MathML element loses `href` and `xlink:href`, because some browsers follow them, and `target` and `rel` mean nothing there. An SVG image keeps its own.
- The mode is `data-mode` of the CMS's `html` element, `dark` or `light`. A `MutationObserver` on that attribute switches the two `media`. They are also set once when the shell is there, because the mode is set before hydration. Without the attribute, the mode is `dark`, as in `DarkMode.svelte`. The observer is disconnected when the component goes.
- The frame is rendered on the server too, empty, so nothing waits for hydration but its text.

These are uses of `$effect` or an attachment for the synchronization with an external document, which the project allows. The
`{@html}` and its lint exception go.

In `MarkdownInput.svelte`, the wrapper's classes for `.markdown-body` go, and the preview's cell becomes a column whose frame
takes the height that is left.

## Files

**Modify or create only**, under `packages/core/` except the last:

| File | Change |
| :-- | :-- |
| `src/lib/script/markdown.ts` | New: `markdownToHTML` |
| `src/lib/script/components/page/tree/index.ts`, `src/lib/script/components/page/preview/clientDraft.ts` | They use it |
| `src/lib/components/MarkdownViewer.svelte` | The frame |
| `src/routes/(admin)/collections/[collectionName]/Editor/MarkdownInput.svelte` | The layout around the frame |
| `src/lib/script/testing/renderOnServer.ts`, `vitest.config.ts` | New: a command with which a browser test gets the HTML the server renders of a component |
| The test files below | The tests below |
| `.changeset/markdown-in-its-place.md` | A minor for `core`: the Summary's first paragraph, and that pages lose `style` and `form` |

## Tests

### `src/lib/script/markdown.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.TREE-3: markdown loses style elements with what they hold: $name` | A `style` after text, in a `div`, in an `svg`, and in capitals | `markdownToHTML` with DOMPurify over JSDOM | No `style` element and none of its text. The text around it stays |
| `COMPONENTS.TREE-3: markdown loses a form and keeps what it holds` | A `form` with an `action` around a paragraph | the same | No `form`, no `action`, and the paragraph |
| `COMPONENTS.TREE-3: a button cannot send another form` | A `button` with `form`, `formaction` and `formmethod` | the same | None of the three attributes |
| `COMPONENTS.TREE-3: inline styles stay` | `<b style="color:red">` | the same | The same element with its style |

### `src/lib/script/components/page/pages.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.TREE-3: a built page holds no style and no form of its markdown` | A markdown value with both | The page is built | The tree's value has neither, and keeps the text |

### `src/lib/script/components/page/preview/clientDraft.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.TREE-3: a draft holds no style and no form of its markdown` | A markdown value with both | A draft is assembled | Its value has neither, and keeps the text |

### `src/lib/components/MarkdownViewer.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COLLECTIONS.EDITOR-10: the preview is a frame that runs no script and sends no form` | Any markdown | It is shown | A frame named `Preview`, whose `sandbox` holds exactly the three permissions |
| `COLLECTIONS.EDITOR-10: a style of the markdown changes nothing outside the preview` | An inline `position:fixed; inset:0`, and a `style` that hides `body` | It is shown | The text of the markdown is in the frame. An element beside it is visible, and is what `elementFromPoint` finds at its centre |
| `COLLECTIONS.EDITOR-10, COMPONENTS.TREE-3: the preview holds no style and no form of the markdown` | A `style` that hides `body`, and a `form` around a paragraph | It is shown | The frame has neither element. Its body and the paragraph are visible |
| `COLLECTIONS.EDITOR-10: the preview follows the source and keeps its scroll position` | Long markdown, scrolled down | The markdown changes at its end | The new text is there, and the scroll position is the same |
| `COLLECTIONS.EDITOR-10: a link opens in a new tab that cannot reach back: $name` | A plain link, one with `rel="opener"`, one in an `svg`, and an `area` | It is shown, and after the markdown changed | Its `target` is `_blank`, and its `rel` holds `noopener` and no `opener` |
| `COLLECTIONS.EDITOR-10: a link of a formula does nothing: $name` | `href`, and `xlink:href`, on `math` and on an `mrow`, beside an SVG image | It is shown, and after the markdown changed | No MathML element has either attribute. The image keeps its `href` |
| `COLLECTIONS.EDITOR-10: the preview shows what is behind it until the page is interactive` | The component rendered on the server | Its frame is loaded | It is empty, its background is transparent, and its root has no colour scheme |
| `COLLECTIONS.EDITOR-10: the preview fills a frame that was loaded before it` | The component rendered on the server, its frame loaded | It is hydrated | The rendered markdown is in the frame |
| `COLLECTIONS.EDITOR-10: the preview starts in the mode of the CMS: $mode` | `data-mode` is `dark`, `light` or absent | It is shown | The background of the frame's body is that of the mode, dark when absent |
| `COLLECTIONS.EDITOR-10: the scrollbar of the preview has the mode of the CMS: $mode` | `data-mode` is `dark`, `light` or absent | It is shown, and after the mode changed | The colour scheme of the frame's root is that of the mode |
| `COLLECTIONS.EDITOR-10: the preview follows the mode of the CMS` | `data-mode` is `light` | It becomes `dark`, then `light` again | The background of the frame's body turns dark, then light |

### `src/routes/(admin)/components/pages/[pageName]/[nodeUid]/Editor/types/Markdown.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COMPONENTS.COMPOSITION-24: the dialog shows the source and its preview` | An attribute with a heading | `Open markdown editor` is pressed | The source in the code editor, and the heading in the frame `Preview` |
| `COMPONENTS.COMPOSITION-24: the preview stands right of the source and fills the dialog at $width pixels` | A window 500 or 1200 pixels wide | `Open markdown editor` is pressed | The frame is right of the code editor, and higher than 70 % of the window |
| `COMPONENTS.COMPOSITION-24: a change of the source changes the value` | The open dialog | Text is typed into the code editor | `onvalue` gets the new source |

### `src/routes/(admin)/collections/[collectionName]/Editor/MarkdownInput.browser.test.ts` (unit)

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COLLECTIONS.EDITOR-10: beside the code editor, the preview ends where a long source ends` | 80 lines, 43rem of width | It is shown | The frame is right of the code editor, and both end at the same height but for the padding |
| `COLLECTIONS.EDITOR-10: beside a short source, the preview is at least 15rem high` | One word, 60rem of width | It is shown | The frame is at least 15rem high |
| `COLLECTIONS.EDITOR-10: below the code editor, the preview is 15rem high` | 80 lines, 41rem of width | It is shown | The frame is below the code editor, and 15rem high |

### `e2e/collections.test.ts` (e2e)

The existing test `COLLECTIONS.J-3a, COLLECTIONS.EDITOR-10: shows the markdown rendered as soon as the page is interactive`
looks for the heading in the frame `Preview`, because the statement puts it there. Its title stays. One is new:

| Title | Given | When | Then |
| :-- | :-- | :-- | :-- |
| `COLLECTIONS.EDITOR-10: a document cannot restyle the CMS` | A document whose markdown holds a `style` that hides `body`, and an inline style that covers the screen | It is opened | The text of the markdown is in the frame `Preview`, and the `Save` button is visible and can be clicked |

## Steps

1. Baseline: the unit tests of `core`, and `node docs/tools/check-docs.mjs docs`.
2. Tests: the tests above, marked as expected failures where they fail today. The change of a value holds already, and carries no marker. Inline styles and the button hold today too, but their tests need the new module. Another agent than the implementer writes them.
3. Code: the module, its two callers in the page tree and the draft, then the frame. The markers go, and no assertion changes.
4. Documents: the three statements become current, COLLECTIONS.F-38 and COMPONENTS.F-51 are closed, and this RFC is `auditing`.

## Verification

```bash
pnpm --filter @genoacms/core run test:unit
pnpm --filter @genoacms/core run check
pnpm --filter @genoacms/core run lint
node docs/tools/check-docs.mjs docs   # 0 error(s)
```

The end-to-end file `collections.test.ts` runs against a bucket, so it runs once, when the code is ready. By hand: a document with
the markdown of the Summary, in light and dark mode, and a link in it.

A falsification audit of the three statements is due (WORKFLOW §6.3). It is deferred with the others.
