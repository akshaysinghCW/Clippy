import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { errorMessage } from '../errors'
import { DiffView } from './DiffView'
import { Markdown } from './Markdown'

const api = window.clippy
// CodeMirror and its languages load the first time a file is edited.
const CodeEditor = lazy(() => import('./CodeEditor').then((m) => ({ default: m.CodeEditor })))

interface Props {
  path: string
  onClose: () => void
}

const isMarkdown = (p: string): boolean => /\.(md|markdown)$/i.test(p)

/** Edit a text file in the working folder (Stage 28), with a Markdown preview and safe saving. */
export function EditorDialog({ path, onClose }: Props): React.JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [file, setFile] = useState<{ text: string; hash: string } | null>(null)
  const [draft, setDraft] = useState('')
  const [docKey, setDocKey] = useState(0)
  const [preview, setPreview] = useState(isMarkdown(path))
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** The file changed on disk since it was opened: its text now, to compare. */
  const [conflict, setConflict] = useState<{ current: string | null; currentHash: string | null } | null>(null)
  const [confirmClose, setConfirmClose] = useState(false)
  const dirty = file !== null && draft !== file.text

  useEffect(() => {
    dialogRef.current?.showModal()
    api.readTextFile(path).then(
      (f) => {
        setFile({ text: f.text, hash: f.hash })
        setDraft(f.text)
        setDocKey((k) => k + 1)
      },
      (err) => setError(errorMessage(err))
    )
  }, [path])

  const save = async (force = false): Promise<void> => {
    if (!file || busy) return
    setBusy(true)
    setError(null)
    try {
      const base = force && conflict?.currentHash ? conflict.currentHash : file.hash
      const r = await api.saveTextFile(path, draft, base)
      if (r.ok) {
        setFile({ text: draft, hash: r.hash })
        setConflict(null)
        setStatus(`Saved at ${new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`)
      } else {
        setConflict({ current: r.current, currentHash: r.currentHash })
        setStatus(null)
      }
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  /** Take the version on disk, dropping your changes. */
  const useTheirs = (): void => {
    if (!conflict || conflict.current === null || !conflict.currentHash) return
    setFile({ text: conflict.current, hash: conflict.currentHash })
    setDraft(conflict.current)
    setDocKey((k) => k + 1)
    setConflict(null)
    setStatus('Loaded the version on disk.')
  }

  const close = (): void => {
    if (dirty && !confirmClose) {
      setConfirmClose(true)
      return
    }
    dialogRef.current?.close()
  }

  return (
    <dialog
      ref={dialogRef}
      className="skills-dialog editor-dialog"
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      aria-labelledby="editor-title"
    >
      <div className="dialog-head">
        <h2 id="editor-title" className="mono">
          {path}
          {dirty ? ' •' : ''}
        </h2>
        <span className="project-actions">
          {status && <span className="panel-empty">{status}</span>}
          {isMarkdown(path) && (
            <button className="link" onClick={() => setPreview(!preview)}>
              {preview ? 'Hide preview' : 'Show preview'}
            </button>
          )}
          <button className="approve" disabled={!dirty || busy || conflict !== null} onClick={() => void save()} title="Save (⌘S)">
            Save
          </button>
          <button className="link" onClick={close}>
            Close
          </button>
        </span>
      </div>
      {error && (
        <p className="approval-error memory-banner" role="alert">
          {error}
        </p>
      )}
      {confirmClose && (
        <div className="notice" role="alert">
          <span>You have changes that aren&apos;t saved.</span>
          <span>
            <button className="link" onClick={() => void save().then(() => setConfirmClose(false))}>
              Save
            </button>
            <button className="link danger" onClick={() => dialogRef.current?.close()}>
              Discard
            </button>
            <button className="link" onClick={() => setConfirmClose(false)}>
              Keep editing
            </button>
          </span>
        </div>
      )}
      {conflict && (
        <section className="editor-conflict" role="alert">
          <p>
            <strong>{path} changed on disk since you opened it</strong> (the agent or another app). Saving now would overwrite
            those changes. Below, red is what&apos;s on disk now and green is yours.
          </p>
          {conflict.current === null ? (
            <p className="panel-empty">It was deleted or moved.</p>
          ) : (
            <DiffView before={conflict.current} after={draft} title="On disk → yours" />
          )}
          <div className="project-actions">
            <button className="reject" disabled={busy || conflict.current === null} onClick={() => void save(true)}>
              Save mine anyway
            </button>
            <button disabled={conflict.current === null} onClick={useTheirs}>
              Use the version on disk
            </button>
            <button className="link" onClick={() => setConflict(null)}>
              Keep editing
            </button>
          </div>
        </section>
      )}
      <div className={`editor-body${preview ? ' with-preview' : ''}`}>
        {file ? (
          <Suspense fallback={<p className="panel-empty">Loading the editor…</p>}>
            <CodeEditor path={path} initial={file.text} docKey={docKey} onChange={setDraft} onSave={() => void save()} />
          </Suspense>
        ) : (
          !error && <p className="panel-empty">Loading…</p>
        )}
        {preview && file && (
          <div className="editor-preview">
            <Markdown text={draft} />
          </div>
        )}
      </div>
    </dialog>
  )
}
