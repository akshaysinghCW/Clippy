// Agent Studio, part 2 (Stage 36): versions, experiments, the playground, and
// choosing connector tools.

import { useEffect, useState } from 'react'
import { compareSentence, summarize, variantLabel, type Experiment } from '@shared/experiments'
import { MODELS, modelName, type ProfileDef } from '@shared/profiles'
import type { AppState, PlaygroundResult } from '@shared/types'
import { errorMessage } from '../errors'

const api = window.clippy

type Kind = 'profile' | 'workflow'

function usd(n: number): string {
  return `$${n < 0.01 && n > 0 ? n.toFixed(4) : n.toFixed(2)}`
}

function secs(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`
}

function when(at: number): string {
  return new Date(at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
}

// ——— Connectors per agent ———

/** For each connector a profile uses, its tools: all of them, or only the ones ticked. */
export function ConnectorToolsPicker({
  app,
  connectors,
  value,
  onChange
}: {
  app: AppState
  connectors: string[] | null
  value: Record<string, string[]>
  onChange: (v: Record<string, string[]>) => void
}): React.JSX.Element | null {
  const list = app.connectors.filter((c) => c.tools.length && (connectors === null || connectors.includes(c.def.id)))
  if (!list.length) return null
  return (
    <fieldset className="guard-tools connector-tools-picker">
      <legend>
        Connector tools <small>(all of a connector&apos;s tools, unless you choose some)</small>
      </legend>
      {list.map((c) => {
        const chosen = value[c.def.id]
        return (
          <div key={c.def.id} className="connector-tools-row">
            <label>
              <input
                type="checkbox"
                checked={chosen !== undefined}
                onChange={(e) => {
                  const next = { ...value }
                  if (e.target.checked) next[c.def.id] = c.tools.filter((t) => t.readOnly).map((t) => t.name)
                  else delete next[c.def.id]
                  onChange(next)
                }}
              />{' '}
              {c.def.name}: only some tools
            </label>
            {chosen !== undefined &&
              c.tools.map((t) => (
                <label key={t.name} className="audience-person">
                  <input
                    type="checkbox"
                    checked={chosen.includes(t.name)}
                    onChange={(e) => onChange({ ...value, [c.def.id]: e.target.checked ? [...chosen, t.name] : chosen.filter((x) => x !== t.name) })}
                  />{' '}
                  {t.title} <small>{t.readOnly ? 'read-only' : 'can change things'}</small>
                </label>
              ))}
          </div>
        )
      })}
    </fieldset>
  )
}

/** Connectors a helper or a workflow step may use. `allLabel` is offered when null means "all". */
export function ConnectorList({
  app,
  value,
  onChange,
  label,
  allLabel
}: {
  app: AppState
  value: string[] | null
  onChange: (v: string[] | null) => void
  label: string
  allLabel?: string
}): React.JSX.Element | null {
  const list = app.connectors.filter((c) => c.enabled)
  if (!list.length) return null
  return (
    <fieldset className="guard-tools">
      <legend>{label}</legend>
      {allLabel && (
        <label>
          <input type="checkbox" checked={value === null} onChange={(e) => onChange(e.target.checked ? null : [])} /> {allLabel}
        </label>
      )}
      {value !== null &&
        list.map((c) => (
          <label key={c.def.id}>
            <input type="checkbox" checked={value.includes(c.def.id)} onChange={(e) => onChange(e.target.checked ? [...value, c.def.id] : value.filter((x) => x !== c.def.id))} />{' '}
            {c.def.name}
          </label>
        ))}
    </fieldset>
  )
}

// ——— Versions ———

export function VersionsPanel({
  kind,
  id,
  current,
  teamVersion,
  canPublish,
  onState,
  publish
}: {
  kind: Kind
  id: string
  current: number
  teamVersion: number | null
  canPublish: boolean
  onState: (s: AppState) => void
  publish: (version: number) => Promise<AppState>
}): React.JSX.Element {
  const [rows, setRows] = useState<{ version: number; savedAt: number; changes: string[] }[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [compare, setCompare] = useState<{ from: number; to: number; changes: string[] } | null>(null)
  useEffect(() => {
    void api.listVersions(kind, id).then(setRows, (e) => setError(errorMessage(e)))
  }, [kind, id, current])
  const act = async (fn: () => Promise<AppState>): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      onState(await fn())
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="studio-versions">
      {error && <p className="approval-error">{error}</p>}
      {!rows ? (
        <p className="panel-empty">Loading…</p>
      ) : (
        <table className="usage-table">
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.version}>
                <td>
                  <strong>v{r.version}</strong>
                  {r.version === current && <span className="role-tag">current</span>}
                  {r.version === teamVersion && <span className="role-tag">published</span>}
                </td>
                <td>{when(r.savedAt)}</td>
                <td>{r.changes.join('; ')}</td>
                <td className="studio-actions">
                  {r.version !== current && (
                    <button className="link" disabled={busy} onClick={() => void act(() => api.restoreVersion(kind, id, r.version))}>
                      Go back to this
                    </button>
                  )}
                  {canPublish && r.version !== teamVersion && (
                    <button className="link" disabled={busy} onClick={() => void act(() => publish(r.version))}>
                      Publish this version
                    </button>
                  )}
                  {i > 0 && (
                    <button
                      className="link"
                      onClick={() =>
                        void api.compareVersions(kind, id, r.version, current).then(
                          (c) => setCompare({ from: r.version, to: current, changes: c }),
                          (e) => setError(errorMessage(e))
                        )
                      }
                    >
                      Compare with current
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {compare && (
        <p className="studio-compare">
          From v{compare.from} to v{compare.to}: {compare.changes.join('; ')}.
        </p>
      )}
      <p className="panel-empty">Saving a change makes a new version. Going back saves the old version as the newest, so nothing is lost.</p>
    </div>
  )
}

/** On a team profile or workflow: the version you use, and updating. */
export function TeamVersionBar({
  kind,
  id,
  version,
  teamVersion,
  updateAvailable,
  followLatest,
  onState
}: {
  kind: Kind
  id: string
  version: number
  teamVersion: number | null
  updateAvailable: boolean
  followLatest: boolean
  onState: (s: AppState) => void
}): React.JSX.Element {
  const [error, setError] = useState<string | null>(null)
  const act = (fn: () => Promise<AppState>): void => void fn().then(onState, (e) => setError(errorMessage(e)))
  return (
    <div className={`team-version${updateAvailable ? ' update' : ''}`}>
      <span>
        You use version {version}
        {teamVersion !== null && teamVersion !== version ? `; the team has published version ${teamVersion}` : ''}.
      </span>{' '}
      {updateAvailable && (
        <button className="approve" onClick={() => act(() => api.useLatestTeamVersion(kind, id))}>
          Update to version {teamVersion}
        </button>
      )}{' '}
      <label>
        <input type="checkbox" checked={followLatest} onChange={(e) => act(() => api.followTeamLatest(kind, id, e.target.checked))} /> Always use the latest
      </label>
      {error && <p className="approval-error">{error}</p>}
    </div>
  )
}

// ——— Experiments ———

export function ExperimentsPanel({
  kind,
  id,
  name,
  ownModel,
  latest,
  hasTests,
  hasScorers
}: {
  kind: Kind
  id: string
  name: string
  ownModel: string | null
  latest: number
  hasTests: boolean
  hasScorers: boolean
}): React.JSX.Element {
  const [list, setList] = useState<Experiment[]>([])
  const [versions, setVersions] = useState<number[]>([latest])
  const [version, setVersion] = useState(latest)
  const [model, setModel] = useState<string>('')
  const [running, setRunning] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picked, setPicked] = useState<string[]>([])
  const target = kind === 'profile' ? `mine:${id}` : `workflow:mine:${id}`

  useEffect(() => {
    setVersion(latest)
    void api.listExperiments(kind, id).then(setList, (e) => setError(errorMessage(e)))
    void api.listVersions(kind, id).then((v) => setVersions(v.map((x) => x.version)), () => {})
  }, [kind, id, latest])
  useEffect(() => api.onExperimentProgress((p) => p.target === target && setRunning({ done: p.done, total: p.total })), [target])

  const run = async (): Promise<void> => {
    setError(null)
    setRunning({ done: 0, total: 1 })
    try {
      const e = await api.runExperiment(kind, id, { version, model: model || null })
      setList((l) => [e, ...l])
      setPicked([e.id])
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setRunning(null)
    }
  }

  const chosen = picked.map((p) => list.find((e) => e.id === p)).filter((e): e is Experiment => Boolean(e))
  const label = (e: Experiment): string => variantLabel(e.variant, ownModel)

  return (
    <div className="studio-experiments">
      {!hasTests ? (
        <p className="panel-empty">
          Add {kind === 'profile' ? 'test prompts' : 'test cases'} first (Edit), with a rubric or expected answers to score them. Cost and time are always measured.
        </p>
      ) : (
        <div className="team-inline">
          <span>Run the test set with</span>
          <select value={version} onChange={(e) => setVersion(Number(e.target.value))} aria-label="Version">
            {versions.map((v) => (
              <option key={v} value={v}>
                version {v}
              </option>
            ))}
          </select>
          <select value={model} onChange={(e) => setModel(e.target.value)} aria-label="Model">
            <option value="">its own model ({modelName(ownModel)})</option>
            {MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} instead
              </option>
            ))}
          </select>
          <button className="approve" disabled={running !== null} onClick={() => void run()}>
            {running ? `Running ${Math.min(running.done + 1, running.total)} of ${running.total}…` : 'Run an experiment'}
          </button>
        </div>
      )}
      {hasTests && !hasScorers && <p className="panel-empty">No rubric or expected answers yet: only cost, time and checks are compared.</p>}
      {error && <p className="approval-error">{error}</p>}
      {list.length > 0 && (
        <table className="usage-table">
          <thead>
            <tr>
              <th />
              <th>Ran</th>
              <th>With</th>
              <th>Rubric</th>
              <th>Closeness</th>
              <th>Cost</th>
              <th>Time each</th>
            </tr>
          </thead>
          <tbody>
            {list.map((e) => {
              const s = summarize(e)
              return (
                <tr key={e.id}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label="Compare"
                      checked={picked.includes(e.id)}
                      onChange={(ev) => setPicked((p) => (ev.target.checked ? [...p.filter((x) => x !== e.id), e.id].slice(-2) : p.filter((x) => x !== e.id)))}
                    />
                  </td>
                  <td>{when(e.at)}</td>
                  <td>{label(e)}</td>
                  <td>{s.rubric === null ? '—' : s.rubric.toFixed(1)}</td>
                  <td>{s.closeness === null ? '—' : s.closeness.toFixed(1)}</td>
                  <td>{usd(s.costUsd)}</td>
                  <td>
                    {secs(s.ms)}
                    {s.errors ? ` · ${s.errors} failed` : ''}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      {chosen.length === 1 && <ExperimentTable e={chosen[0]!} label={label(chosen[0]!)} />}
      {chosen.length === 2 && <ExperimentCompare a={chosen[1]!} b={chosen[0]!} labelA={label(chosen[1]!)} labelB={label(chosen[0]!)} name={name} />}
      {list.length > 0 && chosen.length === 0 && <p className="panel-empty">Tick one experiment to see its scores, or two to compare them.</p>}
    </div>
  )
}

function scoreCell(s: { score: number; reason: string } | null): React.JSX.Element {
  return s ? <span title={s.reason}>{s.score}</span> : <span>—</span>
}

function ExperimentTable({ e, label }: { e: Experiment; label: string }): React.JSX.Element {
  return (
    <div className="experiment-detail">
      <div className="step-heading">{label}</div>
      <table className="usage-table">
        <thead>
          <tr>
            <th>Test</th>
            <th>Rubric</th>
            <th>Closeness</th>
            <th>Checks</th>
            <th>Cost</th>
            <th>Time</th>
          </tr>
        </thead>
        <tbody>
          {e.rows.map((r) => (
            <tr key={r.testId} title={r.error ?? r.answer.slice(0, 600)}>
              <td>{r.label.length > 80 ? `${r.label.slice(0, 80)}…` : r.label}</td>
              <td>{scoreCell(r.rubric)}</td>
              <td>{scoreCell(r.closeness)}</td>
              <td>{r.error ? 'failed' : r.checksPass === null ? '—' : r.checksPass ? 'pass' : 'fail'}</td>
              <td>{usd(r.costUsd)}</td>
              <td>{secs(r.ms)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="panel-empty">Hover over a score for the scorer&apos;s reason, or a row for the start of the answer.</p>
    </div>
  )
}

/** Two experiments side by side, differences highlighted. */
export function ExperimentCompare({ a, b, labelA, labelB, name }: { a: Experiment; b: Experiment; labelA: string; labelB: string; name: string }): React.JSX.Element {
  const sa = summarize(a)
  const sb = summarize(b)
  const diff = (x: number | null, y: number | null, higherIsBetter: boolean): string => {
    if (x === null || y === null || Math.abs(x - y) < 1e-9) return ''
    return (y > x) === higherIsBetter ? 'better' : 'worse'
  }
  const ids = [...new Set([...a.rows.map((r) => r.testId), ...b.rows.map((r) => r.testId)])]
  return (
    <div className="experiment-compare">
      <p className="studio-compare">
        <strong>{name}:</strong> {compareSentence(labelB, sb, labelA, sa)}
      </p>
      <table className="usage-table">
        <thead>
          <tr>
            <th>Test</th>
            <th colSpan={3}>{labelA}</th>
            <th colSpan={3}>{labelB}</th>
          </tr>
        </thead>
        <tbody>
          {ids.map((id) => {
            const x = a.rows.find((r) => r.testId === id)
            const y = b.rows.find((r) => r.testId === id)
            return (
              <tr key={id}>
                <td>{(x ?? y)!.label.slice(0, 60)}</td>
                <td>{scoreCell(x?.rubric ?? x?.closeness ?? null)}</td>
                <td>{x ? usd(x.costUsd) : '—'}</td>
                <td>{x ? secs(x.ms) : '—'}</td>
                <td className={diff(x?.rubric?.score ?? x?.closeness?.score ?? null, y?.rubric?.score ?? y?.closeness?.score ?? null, true)}>{scoreCell(y?.rubric ?? y?.closeness ?? null)}</td>
                <td className={diff(x?.costUsd ?? null, y?.costUsd ?? null, false)}>{y ? usd(y.costUsd) : '—'}</td>
                <td className={diff(x?.ms ?? null, y?.ms ?? null, false)}>{y ? secs(y.ms) : '—'}</td>
              </tr>
            )
          })}
          <tr className="experiment-total">
            <td>Overall</td>
            <td>{sa.rubric?.toFixed(1) ?? sa.closeness?.toFixed(1) ?? '—'}</td>
            <td>{usd(sa.costUsd)}</td>
            <td>{secs(sa.ms)}</td>
            <td className={diff(sa.rubric ?? sa.closeness, sb.rubric ?? sb.closeness, true)}>{sb.rubric?.toFixed(1) ?? sb.closeness?.toFixed(1) ?? '—'}</td>
            <td className={diff(sa.costUsd, sb.costUsd, false)}>{usd(sb.costUsd)}</td>
            <td className={diff(sa.ms, sb.ms, false)}>{secs(sb.ms)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  )
}

// ——— Playground ———

interface Side {
  instructions: string
  model: string | null
  result: PlaygroundResult | null
  running: boolean
}

/** Try a profile on one message, with two variations side by side; nothing is saved as a chat. */
export function PlaygroundPanel({ def }: { def: ProfileDef }): React.JSX.Element {
  const [message, setMessage] = useState('')
  const [sides, setSides] = useState<Side[]>(() => [
    { instructions: def.instructions, model: def.model, result: null, running: false },
    { instructions: def.instructions, model: def.model, result: null, running: false }
  ])
  const [error, setError] = useState<string | null>(null)
  const setSide = (i: number, patch: Partial<Side>): void => setSides((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)))

  const tryIt = (i: number): void => {
    const side = sides[i]!
    setSide(i, { running: true, result: null })
    setError(null)
    void api
      .playground({ ...def, instructions: side.instructions, model: side.model }, message)
      .then((r) => setSide(i, { result: r, running: false }))
      .catch((e) => {
        setError(errorMessage(e))
        setSide(i, { running: false })
      })
  }

  return (
    <div className="studio-playground">
      <label className="team-field">
        <span>The message to try</span>
        <textarea rows={3} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Write a two-line summary of what a playground is." />
      </label>
      <div className="team-inline">
        <button className="approve" disabled={!message.trim() || sides.some((s) => s.running)} onClick={() => sides.forEach((_, i) => tryIt(i))}>
          Try both
        </button>
        <small className="muted">Each runs in its own empty folder, without you (anything that needs approval is refused), and isn&apos;t saved as a chat.</small>
      </div>
      {error && <p className="approval-error">{error}</p>}
      <div className="playground-sides">
        {sides.map((s, i) => (
          <div key={i} className="playground-side">
            <div className="step-heading">{i === 0 ? 'A' : 'B'}</div>
            <select value={s.model ?? ''} onChange={(e) => setSide(i, { model: e.target.value || null })} aria-label={`Model ${i === 0 ? 'A' : 'B'}`}>
              <option value="">Default model</option>
              {MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            <textarea rows={4} value={s.instructions} onChange={(e) => setSide(i, { instructions: e.target.value })} aria-label={`Instructions ${i === 0 ? 'A' : 'B'}`} />
            <button disabled={!message.trim() || s.running} onClick={() => tryIt(i)}>
              {s.running ? 'Running…' : `Try ${i === 0 ? 'A' : 'B'}`}
            </button>
            {s.result && (
              <div className="playground-result">
                <div className="muted">
                  {modelName(s.result.model)} · {usd(s.result.costUsd)} · {secs(s.result.ms)}
                </div>
                {s.result.steps.length > 0 && (
                  <ul className="playground-steps">
                    {s.result.steps.map((st, j) => (
                      <li key={j}>
                        {st.label} <small>({st.status})</small>
                      </li>
                    ))}
                  </ul>
                )}
                {s.result.error && <p className="approval-error">{s.result.error}</p>}
                <pre className="playground-answer">{s.result.answer || '(no answer)'}</pre>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
