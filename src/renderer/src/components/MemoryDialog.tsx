import { useCallback, useEffect, useRef, useState } from 'react'
import type { MemoryState } from '@shared/types'
import { errorMessage } from '../errors'
import { memoryRequest } from '@shared/memoryRequest'
import { MemoryImportDialog } from './MemoryImportDialog'
import { CloseButton } from './CloseButton'

const api = window.clippy

interface Props {
  /** Changes whenever a run ends, so an update by the agent shows up. */
  refreshKey: number
  /** Why "Ask the agent" can't be used right now, or null if it can. */
  askBlockedReason: string | null
  onAsk: (message: string) => void
  onClose: () => void
}

export function MemoryDialog({ refreshKey, askBlockedReason, onAsk, onClose }: Props): React.JSX.Element {
  const [saved, setSaved] = useState<MemoryState | null>(null)
  const [draft, setDraft] = useState('')
  const [note, setNote] = useState('')
  const [changedOnDisk, setChangedOnDisk] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const dirty = saved !== null && draft !== saved.text
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty

  const load = useCallback(async () => {
    setError(null)
    setChangedOnDisk(false)
    try {
      const m = await api.getMemory()
      setSaved(m)
      setDraft(m.text)
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [])

  useEffect(() => {
    dialogRef.current?.showModal()
    void load()
  }, [load])

  // After a run, pick up the agent's changes, unless the user is in the middle of an edit.
  useEffect(() => {
    if (refreshKey === 0) return
    void api.getMemory().then((m) => {
      if (!dirtyRef.current) {
        setSaved(m)
        setDraft(m.text)
      } else if (m.updatedAt !== saved?.updatedAt) setChangedOnDisk(true)
    })
  }, [refreshKey])

  const save = async (): Promise<void> => {
    if (!saved) return
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      const m = await api.saveMemory(draft, saved.updatedAt)
      setSaved(m)
      setDraft(m.text)
      setMessage('Saved. New chats start with this memory.')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="skills-dialog memory-dialog"
      onClose={onClose}
      onCancel={(e) => {
        if (dirty && !window.confirm('Discard your unsaved changes to memory?')) e.preventDefault()
      }}
      aria-labelledby="memory-title"
    >
      <div className="dialog-head">
        <h2 id="memory-title">Memory</h2>
        <CloseButton
          onClick={() => {
            if (!dirty || window.confirm('Discard your unsaved changes to memory?')) dialogRef.current?.close()
          }}
        />
      </div>
      <p className="dialog-intro">
        Every new chat starts with this memory. Write preferences and facts you want the agent to keep, such as
        &ldquo;Write in British English&rdquo;. A chat that&apos;s already open keeps the memory it started with; tell the
        agent you changed it and it re-reads the file. The agent can update it too, when you ask (its edits show
        approval cards like any other file change).
      </p>
      {saved && <p className="memory-path">{saved.path}</p>}

      {changedOnDisk && (
        <p className="approval-error memory-banner" role="alert">
          The agent changed the memory while you were editing.{' '}
          <button className="link" onClick={() => void load()}>
            Load its version
          </button>{' '}
          (your unsaved edit is discarded), or keep editing and copy your changes first.
        </p>
      )}

      <textarea
        className="memory-editor"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={'- Write in British English\n- I prefer short summaries with bullet points'}
        spellCheck
        aria-label="Memory"
        disabled={saved === null}
      />
      <div className="dialog-actions memory-actions">
        <button className="approve" disabled={!dirty || busy} onClick={() => void save()}>
          Save
        </button>
        <button disabled={!dirty || busy} onClick={() => saved && setDraft(saved.text)}>
          Undo changes
        </button>
        <button
          className="link"
          disabled={!saved || dirty}
          title={dirty ? 'Save or undo your changes first' : 'Bring over what another assistant knows about you'}
          onClick={() => setImporting(true)}
        >
          Import from another assistant…
        </button>
        {message && <span className="dialog-message inline">{message}</span>}
      </div>
      {error && (
        <p className="approval-error memory-banner" role="alert">
          {error}{' '}
          <button className="link" onClick={() => void load()}>
            Reload
          </button>
        </p>
      )}

      {importing && saved && (
        <MemoryImportDialog
          memory={saved}
          onSaved={(m) => {
            setSaved(m)
            setDraft(m.text)
            setMessage('Imported. New chats start with this memory.')
          }}
          onClose={() => setImporting(false)}
        />
      )}

      <section className="memory-ask" aria-label="Ask the agent to update memory">
        <div className="step-heading">Ask the agent to update memory</div>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (askBlockedReason) return
            onAsk(memoryRequest(note))
            dialogRef.current?.close()
          }}
        >
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="What should it remember? Leave empty to have it review this chat"
            aria-label="What the agent should remember"
          />
          <button type="submit" disabled={Boolean(askBlockedReason)} title={askBlockedReason ?? undefined}>
            Ask the agent
          </button>
        </form>
        <p className="panel-empty">
          {askBlockedReason ?? 'This sends a normal message in the current chat, so you can see what it changes.'}
        </p>
      </section>
    </dialog>
  )
}
