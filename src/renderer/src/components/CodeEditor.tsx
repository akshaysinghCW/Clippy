import { useEffect, useRef } from 'react'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { bracketMatching, defaultHighlightStyle, indentOnInput, syntaxHighlighting } from '@codemirror/language'
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
import { EditorState, type Extension } from '@codemirror/state'
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view'

/** Syntax colouring by file extension (Stage 28); plain text otherwise. */
async function languageFor(path: string): Promise<Extension> {
  const ext = path.toLowerCase().split('.').pop() ?? ''
  switch (ext) {
    case 'md':
    case 'markdown':
      return (await import('@codemirror/lang-markdown')).markdown()
    case 'js':
    case 'mjs':
    case 'cjs':
    case 'jsx':
      return (await import('@codemirror/lang-javascript')).javascript({ jsx: true })
    case 'ts':
    case 'tsx':
      return (await import('@codemirror/lang-javascript')).javascript({ typescript: true, jsx: ext === 'tsx' })
    case 'json':
      return (await import('@codemirror/lang-json')).json()
    case 'py':
      return (await import('@codemirror/lang-python')).python()
    case 'css':
      return (await import('@codemirror/lang-css')).css()
    case 'html':
    case 'htm':
      return (await import('@codemirror/lang-html')).html()
    default:
      return []
  }
}

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '13px', backgroundColor: 'var(--bg)', color: 'var(--text)' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.5' },
  '.cm-gutters': { backgroundColor: 'var(--panel)', color: 'var(--muted)', borderRight: '1px solid var(--border)' },
  '.cm-activeLine': { backgroundColor: 'rgb(127 127 127 / 0.08)' },
  '.cm-activeLineGutter': { backgroundColor: 'rgb(127 127 127 / 0.12)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-cursor': { borderLeftColor: 'var(--text)' }
})

interface Props {
  path: string
  /** The text to start with; changing `docKey` loads it again (after reloading from disk). */
  initial: string
  docKey: number
  onChange: (text: string) => void
  onSave: () => void
}

/** A CodeMirror 6 editor: line numbers, colouring, undo, search, Cmd-S to save. */
export function CodeEditor({ path, initial, docKey, onChange, onSave }: Props): React.JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  const callbacks = useRef({ onChange, onSave })
  callbacks.current = { onChange, onSave }

  useEffect(() => {
    let view: EditorView | null = null
    let cancelled = false
    void languageFor(path).then((lang) => {
      if (cancelled || !host.current) return
      // Inside a shadow root, CodeMirror's styles go in a constructed stylesheet; on the page
      // itself they'd need a <style> tag, which the app's content security policy refuses.
      const shadow = host.current.shadowRoot ?? host.current.attachShadow({ mode: 'open' })
      shadow.replaceChildren()
      const box = document.createElement('div')
      box.style.height = '100%'
      shadow.appendChild(box)
      view = new EditorView({
        parent: box,
        root: shadow,
        state: EditorState.create({
          doc: initial,
          extensions: [
            lineNumbers(),
            highlightActiveLineGutter(),
            history(),
            drawSelection(),
            indentOnInput(),
            bracketMatching(),
            highlightActiveLine(),
            highlightSelectionMatches(),
            search({ top: true }),
            syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
            EditorView.lineWrapping,
            lang,
            theme,
            keymap.of([
              { key: 'Mod-s', preventDefault: true, run: () => (callbacks.current.onSave(), true) },
              ...defaultKeymap,
              ...historyKeymap,
              ...searchKeymap,
              indentWithTab
            ]),
            EditorView.updateListener.of((u) => {
              if (u.docChanged) callbacks.current.onChange(u.state.doc.toString())
            })
          ]
        })
      })
      view.focus()
    })
    return () => {
      cancelled = true
      view?.destroy()
    }
    // Recreated for another file, or after loading the file again.
  }, [path, docKey])

  return <div className="code-editor" ref={host} />
}
