import { useEffect, useRef, useState } from 'react'
import { flagPrivate, IMPORT_PROMPT, IMPORT_SOURCES, importedSection, withImport, withoutLines } from '@shared/memoryImport'
import type { MemoryState } from '@shared/types'
import { errorMessage } from '../errors'
import { DiffView } from './DiffView'

const api = window.clippy

interface Props {
  memory: MemoryState
  onSaved: (m: MemoryState) => void
  onClose: () => void
}

/** Import memory from another assistant (Stage 30): copy a prompt there, paste the answer here, check it, save. */
export function MemoryImportDialog({ memory, onSaved, onClose }: Props): React.JSX.Element {
  const ref = useRef<HTMLDialogElement>(null)
  const [source, setSource] = useState<string>(IMPORT_SOURCES[0])
  const [answer, setAnswer] = useState('')
  /** The section to add, editable once made from the answer. */
  const [section, setSection] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => ref.current?.showModal(), [])

  const flagged = section ? flagPrivate(section) : []
  const merged = section ? withImport(memory.text, section) : memory.text

  const save = async (): Promise<void> => {
    if (!section) return
    setBusy(true)
    setError(null)
    try {
      onSaved(await api.saveMemory(merged, memory.updatedAt))
      ref.current?.close()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <dialog ref={ref} className="skills-dialog memory-import" onClose={onClose} aria-labelledby="import-title">
      <div className="dialog-head">
        <h2 id="import-title">Import memory from another assistant</h2>
        <button className="link" onClick={() => ref.current?.close()}>
          Cancel
        </button>
      </div>
      {error && (
        <p className="approval-error memory-banner" role="alert">
          {error}
        </p>
      )}
      {section === null ? (
        <section className="settings-section">
          <div className="step-heading">1. Ask the other assistant</div>
          <p className="panel-empty">Copy this, paste it into a new chat there, and copy its whole answer.</p>
          <pre className="import-prompt">{IMPORT_PROMPT}</pre>
          <button
            onClick={() =>
              void api.copyText(IMPORT_PROMPT).then(() => {
                setCopied(true)
                setTimeout(() => setCopied(false), 2000)
              })
            }
          >
            {copied ? 'Copied' : 'Copy the prompt'}
          </button>
          <div className="step-heading">2. Paste its answer</div>
          <div className="team-inline">
            <label>
              From{' '}
              <select value={source} onChange={(e) => setSource(e.target.value)}>
                {IMPORT_SOURCES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
          </div>
          <textarea className="memory-editor" rows={8} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Paste the answer here" aria-label="The other assistant’s answer" />
          <button className="approve" disabled={!answer.trim()} onClick={() => setSection(importedSection(answer, source, new Date()))}>
            Next: check it
          </button>
        </section>
      ) : (
        <section className="settings-section">
          <div className="step-heading">3. Check what will be added</div>
          <p className="panel-empty">Edit it as you like: remove anything private or wrong. Nothing is saved until you press Save.</p>
          {flagged.length > 0 && (
            <div className="import-flags" role="alert">
              <p>
                {flagged.length === 1 ? 'This line looks private' : `These ${flagged.length} lines look private`}. Remove anything you
                don&apos;t want every chat to see:
              </p>
              <ul>
                {flagged.map((f) => (
                  <li key={f.line}>
                    <span className="mono">{f.text.trim().slice(0, 100)}</span> <span className="muted">({f.reason})</span>
                  </li>
                ))}
              </ul>
              <button className="reject" onClick={() => setSection(withoutLines(section, flagged.map((f) => f.line)))}>
                Remove {flagged.length === 1 ? 'it' : 'them'}
              </button>
            </div>
          )}
          <textarea className="memory-editor" rows={8} value={section} onChange={(e) => setSection(e.target.value)} aria-label="What will be added to memory" />
          <div className="step-heading">Your memory, after the import</div>
          <DiffView before={memory.text} after={merged} title="memory.md" />
          <div className="team-inline">
            <button className="approve" disabled={busy || !section.trim()} onClick={() => void save()}>
              Save to memory
            </button>
            <button onClick={() => setSection(null)}>Back</button>
          </div>
        </section>
      )}
    </dialog>
  )
}
