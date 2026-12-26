import { useState } from 'react'
import type { AppState, Project } from '@shared/types'
import { errorMessage } from '../errors'

const api = window.clippy

interface Props {
  app: AppState
  onState: (state: AppState) => void
}

/** The current team's projects: create, edit, delete, and link each to a folder on this Mac. */
export function ProjectsSection({ app, onState }: Props): React.JSX.Element {
  const [editing, setEditing] = useState<{ id: string | null; name: string; instructions: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const act = async (fn: () => Promise<AppState>, after?: () => void): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      onState(await fn())
      after?.()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const editor = editing && (
    <form
      className="project-editor"
      onSubmit={(e) => {
        e.preventDefault()
        const { id, name, instructions } = editing
        void act(() => (id ? api.updateProject(id, name, instructions) : api.createProject(name, instructions)), () => setEditing(null))
      }}
    >
      <input
        value={editing.name}
        onChange={(e) => setEditing({ ...editing, name: e.target.value })}
        placeholder="Project name"
        aria-label="Project name"
        maxLength={80}
        autoFocus
      />
      <textarea
        value={editing.instructions}
        onChange={(e) => setEditing({ ...editing, instructions: e.target.value })}
        placeholder="Instructions for the agent in this project (optional), for example: Write in British English. The site uses Astro."
        aria-label="Project instructions"
        rows={4}
        maxLength={8000}
      />
      <div className="team-inline">
        <button type="submit" className="approve" disabled={busy || !editing.name.trim()}>
          {editing.id ? 'Save' : 'Create project'}
        </button>
        <button type="button" onClick={() => setEditing(null)}>
          Cancel
        </button>
      </div>
    </form>
  )

  const row = (p: Project): React.JSX.Element => (
    <li key={p.id} className={p.id === app.currentProjectId ? 'current' : undefined}>
      <div className="project-main">
        <strong>{p.name}</strong>
        {p.id === app.currentProjectId && <span className="role-tag">open</span>}
        <small className="mono">{p.localFolder ?? 'Not linked to a folder on this Mac'}</small>
        {p.instructions && <small className="project-instructions">{p.instructions}</small>}
      </div>
      <div className="project-actions">
        {p.localFolder && p.id !== app.currentProjectId && (
          <button disabled={busy || app.running} onClick={() => void act(() => api.openProject(p.id))}>
            Open
          </button>
        )}
        <button disabled={busy || app.running} onClick={() => void act(() => api.linkProjectFolder(p.id))}>
          {p.localFolder ? 'Change folder…' : 'Link a folder…'}
        </button>
        {p.localFolder && (
          <button className="link" disabled={busy} onClick={() => void act(() => api.unlinkProjectFolder(p.id))}>
            Unlink
          </button>
        )}
        {p.canEdit && (
          <>
            <button className="link" disabled={busy} onClick={() => setEditing({ id: p.id, name: p.name, instructions: p.instructions })}>
              Edit
            </button>
            <button className="link danger" disabled={busy} onClick={() => void act(() => api.deleteProject(p.id))}>
              Delete
            </button>
          </>
        )}
      </div>
    </li>
  )

  return (
    <section className="settings-section">
      <h3>Projects</h3>
      <p className="account-note">
        A project gives the team a shared name and instructions for a piece of work. Each of you links it to a folder on
        your own Mac; its instructions go to the agent in new chats there.
      </p>
      {app.projects.length > 0 && <ul className="projects">{app.projects.map((p) => (editing?.id === p.id ? <li key={p.id}>{editor}</li> : row(p)))}</ul>}
      {editing && editing.id === null ? (
        editor
      ) : (
        <button disabled={busy} onClick={() => setEditing({ id: null, name: '', instructions: '' })}>
          New project
        </button>
      )}
      {error && (
        <p className="approval-error" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}
