import { useCallback, useEffect, useRef, useState } from 'react'
import type { AppState, MemberUsage, UsageReport } from '@shared/types'
import { modelName } from '@shared/profiles'
import { errorMessage } from '../errors'
import { CloseButton } from './CloseButton'

const api = window.clippy

interface Props {
  app: AppState
  onState: (state: AppState) => void
  onClose: () => void
}

const usd = (n: number): string => `$${n < 10 ? n.toFixed(4) : n.toFixed(2)}`

/** Spending: yours on this Mac this month (by day and chat), and, for owners and admins, the team's. */
export function UsageDialog({ app, onState, onClose }: Props): React.JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [report, setReport] = useState<UsageReport | null>(null)
  const [team, setTeam] = useState<MemberUsage[] | null>(null)
  const [budgets, setBudgets] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const current = app.account.teams.find((t) => t.id === app.account.currentTeamId) ?? null
  const isAdmin = current?.role === 'owner' || current?.role === 'admin'

  const load = useCallback(async () => {
    try {
      setReport(await api.getUsage())
      if (isAdmin) {
        const members = await api.getTeamUsage()
        setTeam(members)
        setBudgets(Object.fromEntries(members.map((m) => [m.userId, m.budget === null ? '' : String(m.budget)])))
      }
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [isAdmin])

  useEffect(() => {
    dialogRef.current?.showModal()
    void load()
  }, [load])

  const saveBudget = (userId: string): void => {
    const raw = (budgets[userId] ?? '').trim()
    const value = raw === '' ? null : Number(raw)
    if (value !== null && !(value > 0)) {
      setError('A budget is a number of US dollars above zero, or empty for no budget.')
      return
    }
    setError(null)
    void api
      .setMemberBudget(userId, value)
      .then((s) => (onState(s), load()))
      .catch((err) => setError(errorMessage(err)))
  }

  const month = new Date().toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  return (
    <dialog ref={dialogRef} className="skills-dialog usage-dialog" onClose={onClose} aria-labelledby="usage-title">
      <div className="dialog-head">
        <h2 id="usage-title">Usage · {month}</h2>
        <CloseButton onClick={() => dialogRef.current?.close()} />
      </div>
      {error && (
        <p className="approval-error memory-banner" role="alert">
          {error}
        </p>
      )}
      <section className="settings-section">
        <h3>You{current ? ` in ${current.name}` : ''}</h3>
        <p className="usage-total">
          {usd(app.usage.monthSpend)} this month
          {app.usage.budget !== null && <> of your {usd(app.usage.budget)} budget</>}
          {app.usage.blocked ? ' · budget reached: new runs are paused' : app.usage.warning ? ' · over 80% of your budget' : ''}
        </p>
        <p className="panel-empty">
          Costs come from Anthropic&apos;s reports for each run on this Mac, and are billed to your own API key. For a hard
          limit, also set one in the Anthropic Console.
        </p>
        {report && report.byDay.length > 0 && (
          <table className="usage-table">
            <thead>
              <tr>
                <th>Day</th>
                <th>Runs</th>
                <th>Tokens in / out</th>
                <th>Cost</th>
              </tr>
            </thead>
            <tbody>
              {report.byDay.map((d) => (
                <tr key={d.day}>
                  <td>{new Date(`${d.day}T12:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</td>
                  <td>{d.runs}</td>
                  <td>
                    {d.inputTokens.toLocaleString()} / {d.outputTokens.toLocaleString()}
                  </td>
                  <td>{usd(d.costUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {report && report.byModel.length > 0 && (
          <>
            <div className="step-heading">By model this month</div>
            <table className="usage-table">
              <tbody>
                {report.byModel.map((m) => (
                  <tr key={m.model ?? 'unknown'}>
                    <td>{m.model ? modelName(m.model) : 'Not recorded (before version 0.21)'}</td>
                    <td>{m.runs} runs</td>
                    <td>{m.runs ? `${usd(m.costUsd / m.runs)} a run` : ''}</td>
                    <td>{usd(m.costUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        {report && report.byChat.length > 0 && (
          <>
            <div className="step-heading">Costliest chats this month</div>
            <table className="usage-table">
              <tbody>
                {report.byChat.map((c) => (
                  <tr key={c.chatId ?? 'none'}>
                    <td>{c.title}</td>
                    <td>{c.runs} runs</td>
                    <td>{usd(c.costUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        {report && report.byDay.length === 0 && <p className="panel-empty">No runs this month yet.</p>}
      </section>
      {isAdmin && current && (
        <section className="settings-section">
          <h3>Everyone in {current.name}</h3>
          <p className="panel-empty">Monthly budgets in US dollars. Members are warned at 80%, and new runs stop at 100% until the month ends or you raise it.</p>
          {team === null ? (
            <p className="panel-empty">Loading…</p>
          ) : (
            <table className="usage-table">
              <thead>
                <tr>
                  <th>Person</th>
                  <th>This month</th>
                  <th>Budget</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {team.map((m) => (
                  <tr key={m.userId}>
                    <td>
                      {m.name}
                      {m.userId === app.account.userId ? ' (you)' : ''}
                    </td>
                    <td>{usd(m.monthSpend)}</td>
                    <td>
                      <input
                        className="budget-input"
                        inputMode="decimal"
                        value={budgets[m.userId] ?? ''}
                        onChange={(e) => setBudgets({ ...budgets, [m.userId]: e.target.value })}
                        placeholder="None"
                        aria-label={`Monthly budget for ${m.name}`}
                      />
                    </td>
                    <td>
                      <button className="link" onClick={() => saveBudget(m.userId)}>
                        Save
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </dialog>
  )
}
