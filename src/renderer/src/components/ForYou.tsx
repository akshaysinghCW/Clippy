import { useState } from 'react'
import type { AppState } from '@shared/types'
import { isWatch } from '@shared/triggers'
import { errorMessage } from '../errors'

const api = window.clippy

interface Props {
  app: AppState
  onState: (state: AppState) => void
  /** Start a chat in `folder` and send this message. */
  onStart: (folder: string, message: string) => void
}

function ago(at: number): string {
  const mins = Math.round((Date.now() - at) / 60_000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.round(mins / 60)
  return hours < 24 ? `${hours} h ago` : new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

/** For you (Stage 33): what watchers suggest. Only shown once there's a watcher. */
export function ForYou({ app, onState, onStart }: Props): React.JSX.Element | null {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const p = app.proactive
  const [limit, setLimit] = useState(p.settings.dailyLimit)
  const [quietOn, setQuietOn] = useState(p.settings.quiet !== null)
  const [from, setFrom] = useState(p.settings.quiet?.from ?? '22:00')
  const [to, setTo] = useState(p.settings.quiet?.to ?? '07:00')

  if (!app.tasks.some((t) => isWatch(t.trigger))) return null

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
    <section className="for-you" aria-labelledby="for-you-title">
      <div className="today-head">
        <h3 id="for-you-title">For you</h3>
        <small className="muted">
          {p.quietNow ? 'Quiet hours: watchers are paused. ' : ''}
          {p.usedToday} of {p.settings.dailyLimit} watcher checks and runs used today.{' '}
          <button className="link" onClick={() => setEditing(!editing)}>
            {editing ? 'Close' : 'Limits…'}
          </button>
        </small>
      </div>
      {error && (
        <p className="approval-error" role="alert">
          {error}
        </p>
      )}
      {editing && (
        <form
          className="team-inline for-you-limits"
          onSubmit={(e) => {
            e.preventDefault()
            void act(async () => {
              onState(await api.setProactiveSettings({ dailyLimit: limit, quiet: quietOn ? { from, to } : null }))
              setEditing(false)
            })
          }}
        >
          <label>
            At most{' '}
            <input className="budget-input" type="number" min={1} max={500} value={limit} onChange={(e) => setLimit(Number(e.target.value))} /> a day
          </label>
          <label>
            <input type="checkbox" checked={quietOn} onChange={(e) => setQuietOn(e.target.checked)} /> Quiet hours from
          </label>
          <input type="time" value={from} disabled={!quietOn} onChange={(e) => setFrom(e.target.value)} aria-label="Quiet from" />
          <span>to</span>
          <input type="time" value={to} disabled={!quietOn} onChange={(e) => setTo(e.target.value)} aria-label="Quiet until" />
          <button type="submit" className="approve" disabled={busy}>
            Save
          </button>
        </form>
      )}
      {p.suggestions.length === 0 ? (
        <p className="panel-empty">Nothing yet. When a watcher notices something worth doing, it&apos;s suggested here.</p>
      ) : (
        <ul className="suggestion-list">
          {p.suggestions.map((s) => (
            <li key={s.id}>
              <div className="suggestion-title">{s.title}</div>
              {s.why && <div className="widget-detail">{s.why}</div>}
              <small className="muted">
                {s.taskName} · {ago(s.createdAt)}
              </small>
              <div className="project-actions">
                <button
                  className="approve"
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      const r = await api.acceptSuggestion(s.id)
                      onState(await api.getState())
                      onStart(r.folder, r.message)
                    })
                  }
                >
                  Do it
                </button>
                <button className="link" disabled={busy} onClick={() => void act(async () => onState(await api.dismissSuggestion(s.id)))}>
                  Dismiss
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
