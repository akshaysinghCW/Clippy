import { useEffect, useRef, useState } from 'react'
import type { AppState } from '@shared/types'
import { errorMessage } from '../errors'

const api = window.clippy

interface Props {
  app: AppState
  chatId: string
  chatTitle: string
  onState: (state: AppState) => void
  onClose: () => void
}

/** Choose where to share a chat: the whole team, or one of its projects. The main process then confirms. */
export function ShareDialog({ app, chatId, chatTitle, onState, onClose }: Props): React.JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [project, setProject] = useState<string>(app.currentProjectId ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const team = app.account.teams.find((t) => t.id === app.account.currentTeamId)

  useEffect(() => {
    dialogRef.current?.showModal()
  }, [])

  return (
    <dialog ref={dialogRef} className="skills-dialog share-dialog" onClose={onClose} aria-labelledby="share-title">
      <div className="dialog-head">
        <h2 id="share-title">Share a chat</h2>
        <button className="link" onClick={() => dialogRef.current?.close()}>
          Cancel
        </button>
      </div>
      <section className="settings-section">
        <p>
          Share <strong>{chatTitle}</strong> with {team?.name ?? 'your team'}. Everyone in the team can read it, and
          it updates as you keep working.
        </p>
        <label className="settings-row">
          <span>Show it under</span>
          <select value={project} onChange={(e) => setProject(e.target.value)}>
            <option value="">The whole team</option>
            {app.projects.map((p) => (
              <option key={p.id} value={p.id}>
                Project: {p.name}
              </option>
            ))}
          </select>
        </label>
        {error && (
          <p className="approval-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions memory-actions">
          <button
            className="approve"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              setError(null)
              api
                .shareChat(chatId, project || null)
                .then((s) => {
                  onState(s)
                  dialogRef.current?.close()
                })
                .catch((err) => setError(errorMessage(err)))
                .finally(() => setBusy(false))
            }}
          >
            Share…
          </button>
        </div>
      </section>
    </dialog>
  )
}
