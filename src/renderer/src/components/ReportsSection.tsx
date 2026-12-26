// Reports in the Team window (Stage 46): the problem reports the team's
// members sent. Owners and admins see them.

import { useState } from 'react'
import type { ReceivedReport } from '@shared/problemReport'
import { errorMessage } from '../errors'

const api = window.clippy

function when(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
}

export function ReportsSection(): React.JSX.Element {
  const [list, setList] = useState<ReceivedReport[] | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const load = (): void => {
    setBusy(true)
    setError(null)
    void api
      .problemReports()
      .then(setList, (e) => setError(errorMessage(e)))
      .finally(() => setBusy(false))
  }
  const act = (fn: () => Promise<void>): void => {
    setError(null)
    void fn().then(load, (e) => setError(errorMessage(e)))
  }
  return <ReportsView list={list} busy={busy} error={error} onLoad={load} act={act} />
}

/** The section, given its data (rendered in tests). */
export function ReportsView({
  list,
  busy,
  error,
  onLoad,
  act
}: {
  list: ReceivedReport[] | null | undefined
  busy: boolean
  error: string | null
  onLoad: () => void
  act: (fn: () => Promise<void>) => void
}): React.JSX.Element {
  const [open, setOpen] = useState<string | null>(null)
  const fresh = (list ?? []).filter((r) => r.status === 'new').length
  return (
    <section className="settings-section reports-section">
      <h3>Reports{fresh ? ` (${fresh} new)` : ''}</h3>
      <p className="panel-empty">Problems the team’s members reported with Help → Report a problem. Only the owner and admins see them.</p>
      {list === undefined ? (
        <button disabled={busy} onClick={onLoad}>
          {busy ? 'Loading…' : 'Show reports'}
        </button>
      ) : list === null ? (
        <p className="connector-status">Not set up: reports need the Stage 46 database update (see docs/SUPABASE.md). Until then, reports are saved as files.</p>
      ) : list.length === 0 ? (
        <p className="panel-empty">No reports.</p>
      ) : (
        <ul className="reports-list">
          {list.map((r) => (
            <li key={r.id} className={`report-${r.status}`}>
              <button className="link" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}>
                {r.whatHappened.length > 80 ? `${r.whatHappened.slice(0, 80)}…` : r.whatHappened}
              </button>{' '}
              <small className="muted">
                {r.reporter} · {when(r.createdAt)} · {r.appVersion} · {r.status}
              </small>
              {open === r.id && (
                <div className="report-detail">
                  <p className="report-text">{r.whatHappened}</p>
                  {r.expected && (
                    <p className="report-text">
                      <strong>Expected:</strong> {r.expected}
                    </p>
                  )}
                  {r.screenshot && <img className="report-shot" src={r.screenshot} alt={`Screenshot from ${r.reporter}`} />}
                  <details>
                    <summary>Diagnostics</summary>
                    <pre className="mono">{r.diagnostics}</pre>
                  </details>
                  {r.log && (
                    <details>
                      <summary>Log</summary>
                      <pre className="mono report-log">{r.log}</pre>
                    </details>
                  )}
                  <div className="team-inline">
                    {r.status !== 'seen' && (
                      <button className="link" onClick={() => act(() => api.setReportStatus(r.id, 'seen'))}>
                        Mark seen
                      </button>
                    )}
                    {r.status !== 'done' && (
                      <button className="link" onClick={() => act(() => api.setReportStatus(r.id, 'done'))}>
                        Mark done
                      </button>
                    )}
                    <button className="link danger" onClick={() => act(() => api.removeReport(r.id))}>
                      Remove
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {list !== undefined && (
        <button className="link" disabled={busy} onClick={onLoad}>
          Refresh
        </button>
      )}
      {error && <p className="approval-error">{error}</p>}
    </section>
  )
}
