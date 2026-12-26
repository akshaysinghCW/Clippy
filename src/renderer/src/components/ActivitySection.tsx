import { useState } from 'react'
import { AUDIT_KINDS, auditChange, auditKind, describeAudit, type AuditEntry } from '@shared/audit'
import { errorMessage } from '../errors'

const api = window.clippy

function when(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}

/** The team's activity (Stage 40): owners and admins see who changed what, and when. */
export function ActivitySection(): React.JSX.Element {
  const [data, setData] = useState<{ entries: AuditEntry[]; problem: string | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [person, setPerson] = useState('')
  const [kind, setKind] = useState('')
  const [open, setOpen] = useState<number | null>(null)

  const load = (): void => {
    setBusy(true)
    setError(null)
    void api
      .teamActivity()
      .then(setData, (e) => setError(errorMessage(e)))
      .finally(() => setBusy(false))
  }

  const entries = (data?.entries ?? []).filter((e) => (!person || e.actor === person) && (!kind || auditKind(e.action) === kind))
  const people = [...new Set((data?.entries ?? []).map((e) => e.actor))].sort()

  return (
    <section className="settings-section activity-section">
      <h3>Activity</h3>
      <p className="panel-empty">Who changed what in the team, and when. Only the owner and admins see this, and nobody can change it. Entries are kept for a year.</p>
      {!data ? (
        <button disabled={busy} onClick={load}>
          {busy ? 'Loading…' : 'Show activity'}
        </button>
      ) : data.problem ? (
        <p className="connector-status">{data.problem}</p>
      ) : (
        <>
          <div className="team-inline">
            <select value={person} onChange={(e) => setPerson(e.target.value)} aria-label="Person">
              <option value="">Everyone</option>
              {people.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind">
              <option value="">All kinds</option>
              {AUDIT_KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name}
                </option>
              ))}
            </select>
            <button className="link" disabled={busy} onClick={load}>
              Refresh
            </button>
            <button
              className="link"
              disabled={!entries.length}
              onClick={() => void api.exportTeamActivity(entries).then((f) => f && setNotice(`Saved ${f}.`), (e) => setError(errorMessage(e)))}
            >
              Export CSV
            </button>
          </div>
          {entries.length === 0 ? (
            <p className="panel-empty">Nothing yet.</p>
          ) : (
            <ul className="activity-list">
              {entries.map((e) => {
                const change = auditChange(e)
                return (
                  <li key={e.id}>
                    <span className="muted">{when(e.at)}</span> <strong>{e.actor}</strong> {describeAudit(e)}
                    {change.length > 0 && (
                      <button className="link" onClick={() => setOpen(open === e.id ? null : e.id)}>
                        {open === e.id ? 'Hide the change' : 'Show the change'}
                      </button>
                    )}
                    {open === e.id &&
                      change.map((c) => (
                        <div key={c.what} className="activity-change">
                          <div className="step-heading">{c.what === 'instructions' ? 'Instructions' : c.what === 'guardrails' ? 'Guardrails' : c.what}</div>
                          <div className="activity-diff">
                            <pre className="activity-from">{c.from || '(none)'}</pre>
                            <pre className="activity-to">{c.to || '(none)'}</pre>
                          </div>
                        </div>
                      ))}
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}
      {notice && <p className="panel-empty">{notice}</p>}
      {error && <p className="approval-error">{error}</p>}
    </section>
  )
}
