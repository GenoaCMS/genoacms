<script lang="ts">
  import { EditorView, basicSetup } from 'codemirror'
  import { EditorState, type Extension } from '@codemirror/state'
  import { markdown } from '@codemirror/lang-markdown'
  import { javascript } from '@codemirror/lang-javascript'
  import { liquid } from '@codemirror/lang-liquid'

  type Language = 'markdown' | 'javascript' | 'typescript' | 'liquid'

  const HIGHLIGHTERS: Record<Language, () => Extension> = {
    markdown: () => markdown(),
    javascript: () => javascript(),
    typescript: () => javascript({ typescript: true }),
    liquid: () => liquid()
  }

  interface Props {
    language?: Language
    value: string
    class?: string
    onvalue?: (v: string) => void
  }

  let {
    language = 'markdown',
    value = $bindable(''),
    class: additionalClasses = '',
    onvalue = () => {}
  }: Props = $props()

  const cmEditor = (node: HTMLDivElement) => {
    const view = new EditorView({
      state: EditorState.create({
        doc: value,
        extensions: [
          basicSetup,
          HIGHLIGHTERS[language](),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              const currentValue = update.state.doc.toString()
              value = currentValue
              onvalue(currentValue)
            }
          }),
          EditorView.theme({
            '&': { height: '100%' },
            '.cm-scroller': { overflow: 'auto' }
          })
        ]
      }),
      parent: node
    })

    return {
      destroy: () => view.destroy()
    }
  }
</script>

<div use:cmEditor class="h-full w-full
  [&_.cm-gutters]:bg-surface-100-900! [&_.cm-gutters]:text-surface-600-400! [&_.cm-gutters]:border-surface-200-800!
  [&_.cm-activeLine]:bg-surface-500/10! [&_.cm-activeLineGutter]:bg-surface-500/20!
  [&_.cm-cursor]:border-surface-950-50! [&_.cm-selectionBackground]:bg-primary-500/30!
  {additionalClasses}"></div>
