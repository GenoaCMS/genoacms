<script lang="ts">
    import dompurify from 'dompurify'
    import lightStyles from 'github-markdown-css/github-markdown-light.css?inline'
    import darkStyles from 'github-markdown-css/github-markdown-dark.css?inline'
    import { markdownToHTML } from '#lib/script/markdown.js'

    type Mode = 'light' | 'dark'

    interface Props {
      markdown?: string
    }
    const { markdown = '' }: Props = $props()

    const MATHML = 'http://www.w3.org/1998/Math/MathML'

    const styleSheet = (attributes: string, css: string): string => `<style ${attributes}>${css}</${'style'}>`
    const sheetOfMode = (mode: Mode, css: string): string =>
      styleSheet(`data-sheet="${mode}" media="not all"`, `${css} :root { color-scheme: ${mode} }`)

    const SHELL = [
      '<!doctype html>',
      '<base target="_blank">',
      sheetOfMode('light', lightStyles),
      sheetOfMode('dark', darkStyles),
      styleSheet('', 'body { padding: 1rem }'),
      '<body class="markdown-body">'
    ].join('')

    let shell = $state.raw<Document>()

    function awaitShell (frame: HTMLIFrameElement) {
      const takeShell = () => {
        const loaded = frame.contentDocument
        if (loaded?.body?.classList.contains('markdown-body')) shell = loaded
      }
      takeShell()
      frame.addEventListener('load', takeShell)
      return () => { frame.removeEventListener('load', takeShell) }
    }

    const modeOfCMS = (): Mode =>
      document.documentElement.getAttribute('data-mode') === 'light' ? 'light' : 'dark'

    function applyMode (frameDocument: Document): void {
      const mode = modeOfCMS()
      for (const sheet of frameDocument.querySelectorAll('style[data-sheet]')) {
        sheet.setAttribute('media', sheet.getAttribute('data-sheet') === mode ? 'all' : 'not all')
      }
    }

    function followMode (frameDocument: Document) {
      const observer = new MutationObserver(() => { applyMode(frameDocument) })
      observer.observe(document.documentElement, { attributeFilter: ['data-mode'] })
      applyMode(frameDocument)
      return () => { observer.disconnect() }
    }

    function isolateLinks (body: HTMLElement): void {
      for (const link of body.querySelectorAll('a, area')) {
        link.setAttribute('target', '_blank')
        link.setAttribute('rel', 'noopener noreferrer')
      }
    }

    function unlinkFormulas (body: HTMLElement): void {
      for (const part of body.querySelectorAll('math, math *')) {
        if (part.namespaceURI !== MATHML) continue
        part.removeAttribute('href')
        part.removeAttribute('xlink:href')
      }
    }

    function show (body: HTMLElement, html: string): void {
      body.innerHTML = html
      isolateLinks(body)
      unlinkFormulas(body)
    }

    $effect(() => {
      if (shell !== undefined) return followMode(shell)
    })

    $effect(() => {
      if (shell !== undefined) show(shell.body, markdownToHTML(markdown || '', dompurify))
    })
</script>

<!-- COLLECTIONS.EDITOR-10, COLLECTIONS.F-16 -->
<iframe
    title="Preview"
    sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
    srcdoc={SHELL}
    class="h-full w-full min-h-[15rem]"
    {@attach awaitShell}
></iframe>
