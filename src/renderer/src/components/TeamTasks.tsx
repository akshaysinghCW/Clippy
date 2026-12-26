import { useEffect, useState } from 'react'
import type { AppState, TaskInfo, TeamMember, TeamTaskSharing } from '@shared/types'
import { whenText, type TeamTaskInfo } from '@shared/teamTasks'
import { errorMessage } from '../errors'

const api = window.clippy

function when(iso: string | null): string {
  if (!iso) return 'not run yet'
  return new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
}

const STATUS: Record<NonNullable<TeamTaskInfo['lastStatus']>, string> = {
  done: 'done',
  error: 'finished with an error',
  stopped: 'stopped',
  skipped: 'skipped'
}

/** Where results go and who sees them: a project, and everyone or chosen people. */
export function SharingForm({
  app,
  initial,
  submitLabel,
  onSubmit,
  onCancel
}: {
  app: AppState
  initial: TeamTaskSharing | null
  submitLabel: string
  onSubmit: (s: TeamTaskSharing) => void
  onCancel: () => void
}): React.JSX.Element {
  const teamId = app.account.currentTeamId
  const [projectId, setProjectId] = useState(initial?.projectId ?? app.projects[0]?.id ?? '')
  const [audienceAll, setAudienceAll] = useState(initial?.audienceAll ?? true)
  const [audience, setAudience] = useState<string[]>(initial?.audience ?? [])
  const [members, setMembers] = useState<TeamMember[]>([])
  useEffect(() => {
    if (teamId) void api.listMembers(teamId).then(setMembers, () => setMembers([]))
  }, [teamId])

  return (
    <form
      className="connector-form team-task-sharing"
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit({ projectId, audienceAll, audience })
      }}
    >
      <label className="team-field">
        <span>Results go to the project</span>
        <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          {app.projects.length === 0 && <option value="">No projects yet: create one in the sidebar first</option>}
          {app.projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="mail-access">
        <legend>Who sees the results</legend>
        <label>
          <input type="radio" checked={audienceAll} onChange={() => setAudienceAll(true)} /> Everyone in the team
        </label>
        <label>
          <input type="radio" checked={!audienceAll} onChange={() => setAudienceAll(false)} /> Chosen people (and the team&apos;s owner and admins)
        </label>
        {!audienceAll &&
          members.map((m) => (
            <label key={m.userId} className="audience-person">
              <input
                type="checkbox"
                checked={audience.includes(m.userId)}
                onChange={(e) => setAudience(e.target.checked ? [...audience, m.userId] : audience.filter((x) => x !== m.userId))}
              />{' '}
              {m.displayName || m.email} <small className="muted">{m.email}</small>
            </label>
          ))}
      </fieldset>
      <div className="team-inline">
        <button type="submit" className="approve" disabled={!projectId}>
          {submitLabel}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}

/** On a task of yours: publish it to the team, or change or stop publishing it (Stage 34). */
export function TaskTeamActions({
  app,
  task,
  busy,
  act,
  editing,
  setEditing
}: {
  app: AppState
  task: TaskInfo
  busy: boolean
  act: (fn: () => Promise<AppState>) => Promise<void>
  editing: string | null
  setEditing: (id: string | null) => void
}): React.JSX.Element | null {
  const team = app.account.teams.find((t) => t.id === app.account.currentTeamId)
  if (!team || app.teamTasks.problem) return null
  const row = app.teamTasks.tasks.find((t) => t.mine && t.localTaskId === task.id)
  const canPublish = team.role === 'owner' || team.role === 'admin'
  if (!row && !canPublish) return null
  return (
    <>
      <div className="project-actions">
        {row ? (
          <>
            <span className="role-tag">
              in {team.name} · results to {row.projectName}
            </span>
            <button className="link" disabled={busy} onClick={() => setEditing(editing === task.id ? null : task.id)}>
              Sharing…
            </button>
            <button className="link danger" disabled={busy} onClick={() => void act(() => api.unpublishTeamTask(row.id))}>
              Stop publishing
            </button>
          </>
        ) : (
          <button className="link" disabled={busy} onClick={() => setEditing(editing === task.id ? null : task.id)}>
            Publish to {team.name}…
          </button>
        )}
      </div>
      {editing === task.id && (
        <SharingForm
          app={app}
          initial={row ? { projectId: row.projectId, audienceAll: row.audienceAll, audience: row.audience } : null}
          submitLabel={row ? 'Save' : 'Publish…'}
          onCancel={() => setEditing(null)}
          onSubmit={(s) => void act(() => (row ? api.updateTeamTaskSharing(row.id, s) : api.publishTeamTask(task.id, s))).then(() => setEditing(null))}
        />
      )}
    </>
  )
}

/** The team's tasks run by others: results, subscribing, copying, history (Stage 34). */
export function TeamTasksSection({
  app,
  onState,
  onOpenShared,
  onEditCopy
}: {
  app: AppState
  onState: (s: AppState) => void
  onOpenShared: (sharedId: string) => void
  onEditCopy: (taskId: string) => void
}): React.JSX.Element | null {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [history, setHistory] = useState<{ id: string; rows: { version: number; changedBy: string; changedAt: string; changes: string[] }[] } | null>(null)
  const team = app.account.teams.find((t) => t.id === app.account.currentTeamId)
  if (!team) return null
  const isAdmin = team.role === 'owner' || team.role === 'admin'
  const others = app.teamTasks.tasks.filter((t) => !t.mine)

  const act = async (fn: () => Promise<void>): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="settings-section">
      <h3>From {team.name}</h3>
      {app.teamTasks.problem ? (
        <p className="connector-status">Not set up: {app.teamTasks.problem}</p>
      ) : others.length === 0 ? (
        <p className="panel-empty">
          No tasks from others yet. {isAdmin ? 'Publish one of yours with “Publish to team…” above: it runs on this Mac, and its results are shared to a project.' : 'When your team’s owner or an admin publishes a task, its results show here.'}
        </p>
      ) : null}
      {error && (
        <p className="approval-error" role="alert">
          {error}
        </p>
      )}
      <ul className="connector-list">
        {others.map((t) => (
          <li key={t.id}>
            <div className="connector-head">
              <span className="skill-name">{t.name}</span>
              <span className="role-tag">{whenText(t.def)}</span>
              {t.def.widget && <span className="role-tag">on Today</span>}
            </div>
            <small className="connector-status">
              Run by {t.ownerName}; results in {t.projectName}. Last run: {t.lastStatus ? `${STATUS[t.lastStatus]}, ` : ''}
              {when(t.lastRunAt)}.
            </small>
            <div className="project-actions">
              {t.lastSharedChatId && <button onClick={() => onOpenShared(t.lastSharedChatId!)}>See the latest results</button>}
              <button className="link" disabled={busy} onClick={() => void act(async () => onState(await api.subscribeTeamTask(t.id, !t.subscribed)))}>
                {t.subscribed ? 'Stop notifying me' : 'Notify me of new results'}
              </button>
              <button
                className="link"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    const r = await api.copyTeamTask(t.id)
                    onState(r.state)
                    if (r.taskId) onEditCopy(r.taskId)
                  })
                }
              >
                Make my own copy…
              </button>
              <button
                className="link"
                onClick={() =>
                  history?.id === t.id
                    ? setHistory(null)
                    : void act(async () => setHistory({ id: t.id, rows: await api.teamTaskHistory(t.id) }))
                }
              >
                {history?.id === t.id ? 'Hide changes' : 'Changes'}
              </button>
              {isAdmin && (
                <button className="link danger" disabled={busy} onClick={() => void act(async () => onState(await api.unpublishTeamTask(t.id)))}>
                  Remove from team
                </button>
              )}
            </div>
            {history?.id === t.id && (
              <table className="usage-table task-history">
                <tbody>
                  {history.rows.map((h) => (
                    <tr key={h.version}>
                      <td>{when(h.changedAt)}</td>
                      <td>{h.changedBy}</td>
                      <td>{h.changes.join('; ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </li>
        ))}
      </ul>
      {others.length > 0 && (
        <p className="panel-empty">
          These run on the Mac of the person who runs them, with their key. A copy runs on this Mac with yours; it starts paused so you
          can check it first.
        </p>
      )}
    </section>
  )
}
