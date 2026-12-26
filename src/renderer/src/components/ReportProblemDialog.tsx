// Help → Report a problem… (Stage 46): what happened and what you expected,
// with optional details (a screenshot, the recent log) and a diagnostics
// summary. Keys and tokens are already removed; what was removed is shown,
// and everything that's sent can be read and changed here first.

import { useEffect, useRef, useState } from 'react'
import { removedIn, stillPrivate, type ReportDraft, type ReportOutcome } from '@shared/problemReport'
import { errorMessage } from '../errors'

const api = window.clippy

export function ReportProblemDialog({ draft, onClose }: { draft: ReportDraft; onClose: () => void }): React.JSX.Element {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => ref.current?.showModal(), [])
  return (
    <dialog ref={ref} className="skills-dialog report-dialog" onClose={onClose} aria-labelledby="report-title">
      <ReportForm draft={draft} onDone={() => ref.current?.close()} />
    </dialog>
  )
}

/** The form itself (rendered in tests). */
export function ReportForm({ draft, onDone }: { draft: ReportDraft; onDone: () => void }): React.JSX.Element {
  const [what, setWhat] = useState('')
  const [expected, setExpected] = useState('')
  const [withShot, setWithShot] = useState(draft.screenshot !== null)
  const [withLog, setWithLog] = useState(true)
  const [diagnostics, setDiagnostics] = useState(draft.diagnostics)
  const [log, setLog] = useState(draft.log)
  const [preview, setPreview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [outcome, setOutcome] = useState<ReportOutcome>(null)

  const sentText = [what, expected, diagnostics, withLog ? log : ''].join('\n')
  const removed = removedIn(sentText)
  const flagged = stillPrivate(sentText).slice(0, 8)

  const send = (): void => {
    setBusy(true)
    setError(null)
    void api
      .sendReport({ whatHappened: what, expected, diagnostics, log: withLog ? log : null, screenshot: withShot ? draft.screenshot : null })
      .then((o) => {
        if (o) setOutcome(o)
      })
      .catch((e) => setError(errorMessage(e)))
      .finally(() => setBusy(false))
  }

  if (outcome) {
    return (
      <>
        <div className="dialog-head">
          <h2 id="report-title">Report a problem</h2>
          <button className="approve" onClick={onDone}>
            Done
          </button>
        </div>
        <p role="status">
          {outcome.sent === 'team'
            ? `Sent to ${outcome.teamName}. Its owner and admins see it under Reports in the Team window.`
            : `Saved as “${outcome.file}”. Email it to whoever looks after the app.`}
        </p>
        {outcome.sent === 'file' && outcome.why && <p className="muted">{outcome.why}</p>}
      </>
    )
  }

  return (
    <>
      <div className="dialog-head">
        <h2 id="report-title">Report a problem</h2>
        <button onClick={onDone}>Cancel</button>
      </div>
      <label className="report-field">
        What happened?
        <textarea value={what} onChange={(e) => setWhat(e.target.value)} rows={4} placeholder="What you did, and what went wrong" autoFocus />
      </label>
      <label className="report-field">
        What did you expect?
        <textarea value={expected} onChange={(e) => setExpected(e.target.value)} rows={2} />
      </label>
      <fieldset className="report-options">
        <legend>Include</legend>
        <label>
          <input type="checkbox" checked={withShot} disabled={!draft.screenshot} onChange={(e) => setWithShot(e.target.checked)} /> A screenshot of the window (as it was when you chose Report a problem)
        </label>
        {withShot && draft.screenshot && <img className="report-shot" src={draft.screenshot} alt="The screenshot that will be sent" />}
        <label>
          <input type="checkbox" checked={withLog} onChange={(e) => setWithLog(e.target.checked)} /> The app’s recent log ({draft.log ? draft.log.split('\n').length : 0} lines)
        </label>
        <label>
          <input type="checkbox" checked disabled /> A diagnostics summary (version, macOS, which features are on, recent errors)
        </label>
      </fieldset>
      <p className="report-scrub">
        {removed.length
          ? `Removed before sending: ${removed.map((r) => `${r.count} × ${r.reason}`).join(', ')}.`
          : 'No keys or tokens were found to remove.'}{' '}
        <button className="link" onClick={() => setPreview(!preview)} aria-expanded={preview}>
          {preview ? 'Hide what’s sent' : 'See and change what’s sent'}
        </button>
      </p>
      {flagged.length > 0 && (
        <div className="report-flags">
          <small>These lines may be private (they’re not removed; change them below if you like):</small>
          <ul>
            {flagged.map((f, i) => (
              <li key={i}>
                <small>
                  {f.reason}: <span className="mono">{f.text.length > 100 ? `${f.text.slice(0, 100)}…` : f.text}</span>
                </small>
              </li>
            ))}
          </ul>
        </div>
      )}
      {preview && (
        <>
          <label className="report-field">
            Diagnostics
            <textarea className="mono" value={diagnostics} onChange={(e) => setDiagnostics(e.target.value)} rows={10} />
          </label>
          {withLog && (
            <label className="report-field">
              Recent log
              <textarea className="mono" value={log} onChange={(e) => setLog(e.target.value)} rows={12} />
            </label>
          )}
        </>
      )}
      {error && <p className="approval-error">{error}</p>}
      <div className="team-inline">
        <button className="approve" disabled={!what.trim() || busy} onClick={send}>
          {busy ? 'Sending…' : draft.destination.kind === 'team' ? `Send to ${draft.destination.teamName}` : 'Save as a file…'}
        </button>
        <small className="muted">
          {draft.destination.kind === 'team'
            ? 'Only the team’s owner and admins can read it.'
            : 'You’re not in a team, so it’s saved as a .zip file you can email.'}
        </small>
      </div>
    </>
  )
}
