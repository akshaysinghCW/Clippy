import { useEffect, useState } from 'react'
import { canContinue, explainProblem, type StartupProblem } from '@shared/startup'
import { errorMessage } from '../errors'

const api = window.clippy

/** What stops Clippy from starting, and how to fix it (Stage 31), instead of a blank window. */
export function ConfigErrorScreen(): React.JSX.Element {
  const [info, setInfo] = useState<{ problems: StartupProblem[]; backups: { name: string; at: number; size: number }[]; dataFolder: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api.startupProblems().then(setInfo, (err) => setError(errorMessage(err)))
  }, [])

  const act = async (fn: () => Promise<unknown>): Promise<void> => {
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

  if (!info) return <div className="loading">{error ?? 'Checking…'}</div>
  const damaged = info.problems.some((p) => p.kind === 'database')
  return (
    <main className="config-error" role="alert">
      <h1>Clippy can&apos;t start yet</h1>
      {info.problems.map((p, i) => {
        const e = explainProblem(p)
        return (
          <section key={i} className="config-problem">
            <h2>{e.title}</h2>
            <p>{e.detail}</p>
            <ol>
              {e.fix.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ol>
          </section>
        )
      })}
      {damaged && (
        <section className="config-problem">
          <h2>Backups</h2>
          {info.backups.length === 0 ? (
            <p className="panel-empty">There are no backups yet (they&apos;re made daily, from version 0.31). Show the data folder to look at the file.</p>
          ) : (
            <ul className="connector-list">
              {info.backups.map((b) => (
                <li key={b.name}>
                  <div className="connector-head">
                    <span>{new Date(b.at).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>
                    <button className="approve" disabled={busy} onClick={() => void act(() => api.startupRestore(b.name))}>
                      Restore this one
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {error && <p className="approval-error">{error}</p>}
      <div className="project-actions">
        {canContinue(info.problems) && (
          <button className="approve" disabled={busy} onClick={() => void act(() => api.startupContinue())}>
            Continue without accounts
          </button>
        )}
        <button disabled={busy} onClick={() => void act(() => api.startupRetry())}>
          Try again
        </button>
        <button className="link" onClick={() => void api.startupRevealData()}>
          Show the data folder
        </button>
        <button className="link" onClick={() => void api.startupQuit()}>
          Quit
        </button>
      </div>
    </main>
  )
}
