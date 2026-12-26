import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { chartFor, MAX_SHOWN_ROWS, type Cell, type DataFile, type QueryResult, type SavedQuery, type TableInfo } from '@shared/dataStudio'
import type { ChartType } from '@shared/chartSpec'
import { WIDGET_KINDS, type WidgetKind } from '@shared/widgets'
import type { AppState } from '@shared/types'
import { errorMessage } from '../errors'
import { ImportsPanel } from './ImportsPanel'

const api = window.clippy
const ChartBlock = lazy(() => import('./ChartBlock').then((m) => ({ default: m.ChartBlock })))

const ROW_HEIGHT = 26
const VISIBLE_ROWS = 18

function size(n: number): string {
  return n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(0)} KB` : n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(2)} GB`
}

function show(c: Cell): string {
  return c === null ? '' : typeof c === 'number' ? c.toLocaleString(undefined, { maximumFractionDigits: 6 }) : String(c)
}

/** The rows, sortable, drawing only the ones in view so long results scroll smoothly. */
function ResultGrid({ result }: { result: QueryResult }): React.JSX.Element {
  const [sort, setSort] = useState<{ col: number; desc: boolean } | null>(null)
  const [top, setTop] = useState(0)
  const rows = useMemo(() => {
    if (!sort) return result.rows
    const { col, desc } = sort
    return [...result.rows].sort((a, b) => {
      const x = a[col] ?? null
      const y = b[col] ?? null
      if (x === y) return 0
      if (x === null) return 1
      if (y === null) return -1
      const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })
      return desc ? -r : r
    })
  }, [result, sort])
  const first = Math.max(0, Math.floor(top / ROW_HEIGHT) - 5)
  const last = Math.min(rows.length, first + VISIBLE_ROWS + 10)
  return (
    <div className="data-grid" onScroll={(e) => setTop(e.currentTarget.scrollTop)} style={{ maxHeight: ROW_HEIGHT * (VISIBLE_ROWS + 1) }}>
      <table>
        <thead>
          <tr>
            {result.columns.map((c, i) => (
              <th key={i} title={c.type} onClick={() => setSort((s) => (s?.col === i ? { col: i, desc: !s.desc } : { col: i, desc: false }))}>
                {c.name}
                {sort?.col === i ? (sort.desc ? ' ▼' : ' ▲') : ''}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {first > 0 && (
            <tr style={{ height: first * ROW_HEIGHT }}>
              <td colSpan={result.columns.length} />
            </tr>
          )}
          {rows.slice(first, last).map((row, i) => (
            <tr key={first + i} style={{ height: ROW_HEIGHT }}>
              {row.map((c, j) => (
                <td key={j} className={typeof c === 'number' ? 'num' : undefined}>
                  {show(c)}
                </td>
              ))}
            </tr>
          ))}
          {last < rows.length && (
            <tr style={{ height: (rows.length - last) * ROW_HEIGHT }}>
              <td colSpan={result.columns.length} />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}

/** Data Studio (Stage 37): data files in the working folder as tables, asked about in plain words or SQL. */
export function DataStudioView({ app }: { app: AppState }): React.JSX.Element {
  const [files, setFiles] = useState<DataFile[] | null>(null)
  const [chosen, setChosen] = useState<string[]>([])
  const [tables, setTables] = useState<TableInfo[]>([])
  const [problems, setProblems] = useState<string[]>([])
  const [question, setQuestion] = useState('')
  const [sql, setSql] = useState('')
  const [explanation, setExplanation] = useState('')
  const [result, setResult] = useState<QueryResult | null>(null)
  const [lastError, setLastError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'load' | 'ask' | 'run' | 'export' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [chart, setChart] = useState<ChartType | null>(null)
  const [saved, setSaved] = useState<SavedQuery[]>([])
  const [saving, setSaving] = useState<{ id: string | null; name: string } | null>(null)
  const [openTable, setOpenTable] = useState<string | null>(null)
  const folder = app.folder
  const loadedFor = useRef<string | null>(null)

  useEffect(() => {
    if (!folder) return
    setTables([])
    setResult(null)
    setFiles(null)
    void api.dataFiles().then(
      (f) => {
        setFiles(f)
        setChosen(f.filter((x) => x.size < 200 * 1024 ** 2).slice(0, 20).map((x) => x.path))
      },
      (e) => setError(errorMessage(e))
    )
    void api.savedQueries().then(setSaved, () => {})
  }, [folder])

  const act = async (what: typeof busy, fn: () => Promise<void>): Promise<void> => {
    setBusy(what)
    setError(null)
    setNotice(null)
    try {
      await fn()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  const load = (): Promise<void> =>
    act('load', async () => {
      const r = await api.dataOpen(chosen)
      setTables(r.tables)
      setProblems(r.problems)
      loadedFor.current = folder
    })

  const run = (text = sql): Promise<void> =>
    act('run', async () => {
      setChart(null)
      try {
        setResult(await api.dataQuery(text))
        setLastError(null)
      } catch (e) {
        setLastError(errorMessage(e))
        throw e
      }
    })

  const ask = (fix = false): Promise<void> =>
    act('ask', async () => {
      const p = await api.dataAsk(question, fix || sql.trim() ? { sql, error: lastError } : null)
      setSql(p.sql)
      setExplanation(p.explanation)
    })

  const chartSpec = chart && result ? chartFor(result, chart, '') : null

  if (!folder) return <main className="data-studio"><p className="panel-empty">Choose a working folder first: Data Studio looks at the data files in it.</p></main>

  return (
    <main className="data-studio">
      <div className="today-head">
        <h2>Data Studio</h2>
        <small className="muted">Reads CSV, Excel, JSON and Parquet files in this folder, and your imports. Queries only read: your files are never changed.</small>
      </div>
      {error && (
        <p className="approval-error memory-banner" role="alert">
          {error}
        </p>
      )}
      {notice && <p className="notice info">{notice}</p>}
      <div className="data-body">
        <aside className="data-side">
          <div className="step-heading">Files</div>
          {files === null ? (
            <p className="panel-empty">Looking…</p>
          ) : files.length === 0 ? (
            <p className="panel-empty">No CSV, Excel, JSON or Parquet files in this folder.</p>
          ) : (
            <>
              <ul className="data-files">
                {files.map((f) => (
                  <li key={f.path}>
                    <label>
                      <input type="checkbox" checked={chosen.includes(f.path)} onChange={(e) => setChosen((c) => (e.target.checked ? [...c, f.path] : c.filter((x) => x !== f.path)))} />{' '}
                      <span className="mono">{f.path}</span> <small className="muted">{size(f.size)}</small>
                    </label>
                  </li>
                ))}
              </ul>
            </>
          )}
          <ImportsPanel chosen={chosen} setChosen={setChosen} />
          <button className="approve" disabled={busy !== null || !chosen.length} onClick={() => void load()}>
            {busy === 'load' ? 'Loading…' : tables.length ? 'Load again' : 'Load as tables'}
          </button>
          {problems.map((p) => (
            <small key={p} className="warn">
              {p}
            </small>
          ))}
          {tables.length > 0 && (
            <>
              <div className="step-heading">Tables</div>
              <ul className="data-tables">
                {tables.map((t) => (
                  <li key={t.name}>
                    <button className="link" onClick={() => setOpenTable(openTable === t.name ? null : t.name)}>
                      <span className="mono">{t.name}</span>
                    </button>{' '}
                    <small className="muted">{t.rows.toLocaleString()} rows</small>
                    {openTable === t.name && (
                      <ul className="data-columns">
                        {t.columns.map((c) => (
                          <li key={c.name}>
                            <span className="mono">{c.name}</span> <small className="muted">{c.type.toLowerCase()}</small>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="step-heading">Saved queries</div>
          {saved.length === 0 && <p className="panel-empty">None yet.</p>}
          <ul className="data-saved">
            {saved.map((q) => (
              <li key={q.id}>
                <button
                  className="link"
                  disabled={!tables.length}
                  title={tables.length ? 'Open and run it' : 'Load the files first'}
                  onClick={() => {
                    setSql(q.sql)
                    setExplanation('')
                    void run(q.sql)
                  }}
                >
                  {q.name}
                </button>
                <div className="team-inline">
                  <select
                    value={q.widget ?? ''}
                    aria-label="On the Today page"
                    onChange={(e) => void act(null, async () => setSaved(await api.setQueryWidget(q.id, (e.target.value || null) as WidgetKind | null)))}
                  >
                    <option value="">Not on Today</option>
                    {WIDGET_KINDS.map((k) => (
                      <option key={k.kind} value={k.kind}>
                        On Today as {k.name.toLowerCase()}
                      </option>
                    ))}
                  </select>
                  <button className="link danger" onClick={() => void act(null, async () => setSaved(await api.deleteQuery(q.id)))}>
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </aside>

        <section className="data-main">
          <form
            className="data-ask"
            onSubmit={(e) => {
              e.preventDefault()
              void ask()
            }}
          >
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={tables.length ? 'Ask in plain words, like “top five customers by total order value”' : 'Load some files first'}
              disabled={!tables.length}
              aria-label="Ask about the data"
            />
            <button type="submit" className="approve" disabled={!tables.length || !question.trim() || busy !== null}>
              {busy === 'ask' ? 'Writing the query…' : sql.trim() ? 'Ask again' : 'Ask'}
            </button>
            {busy === 'ask' && (
              <button type="button" onClick={() => void api.dataStop()}>
                Stop
              </button>
            )}
          </form>
          {explanation && <p className="data-explanation">{explanation}</p>}
          <textarea
            className="data-sql mono"
            value={sql}
            onChange={(e) => setSql(e.target.value)}
            rows={Math.min(14, Math.max(4, sql.split('\n').length + 1))}
            placeholder="SELECT … (the agent writes it, or write your own)"
            spellCheck={false}
            aria-label="SQL query"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                void run()
              }
            }}
          />
          <div className="team-inline">
            <button className="approve" disabled={!tables.length || !sql.trim() || busy !== null} onClick={() => void run()}>
              {busy === 'run' ? 'Running…' : 'Run (⌘↩)'}
            </button>
            {busy === 'run' && <button onClick={() => void api.dataStop()}>Stop</button>}
            {lastError && question.trim() && (
              <button disabled={busy !== null} onClick={() => void ask(true)}>
                Ask the agent to fix it
              </button>
            )}
            <button className="link" disabled={!sql.trim() || !tables.length} onClick={() => setSaving({ id: null, name: '' })}>
              Save query…
            </button>
          </div>
          {saving && (
            <form
              className="team-inline"
              onSubmit={(e) => {
                e.preventDefault()
                void act(null, async () => {
                  setSaved(await api.saveQuery(saving.id, saving.name, sql))
                  setSaving(null)
                  setNotice('Saved. Choose “On Today as …” beside it to show it on the Today page.')
                })
              }}
            >
              <input autoFocus value={saving.name} onChange={(e) => setSaving({ ...saving, name: e.target.value })} placeholder="Top customers" maxLength={80} aria-label="Query name" />
              <button type="submit" className="approve" disabled={!saving.name.trim()}>
                Save
              </button>
              <button type="button" onClick={() => setSaving(null)}>
                Cancel
              </button>
            </form>
          )}

          {result && (
            <div className="data-result">
              <div className="team-inline">
                <small className="muted">
                  {result.total > result.rows.length
                    ? `Showing the first ${result.rows.length.toLocaleString()} of ${result.total.toLocaleString()} rows`
                    : `${result.rows.length.toLocaleString()} row${result.rows.length === 1 ? '' : 's'}`}{' '}
                  · {result.ms} ms{result.rows.length >= MAX_SHOWN_ROWS ? ' (exports include every row)' : ''}
                </small>
                <select value={chart ?? ''} onChange={(e) => setChart((e.target.value || null) as ChartType | null)} aria-label="Chart">
                  <option value="">Table</option>
                  <option value="bar">Bar chart</option>
                  <option value="line">Line chart</option>
                  <option value="area">Area chart</option>
                  <option value="pie">Pie chart</option>
                </select>
                <button
                  className="link"
                  disabled={busy !== null}
                  onClick={() => void act('export', async () => {
                    const p = await api.dataExport(sql, 'csv')
                    if (p) setNotice(`Saved ${p}.`)
                  })}
                >
                  Export CSV
                </button>
                <button
                  className="link"
                  disabled={busy !== null}
                  onClick={() => void act('export', async () => {
                    const p = await api.dataExport(sql, 'xlsx')
                    if (p) setNotice(`Saved ${p}.`)
                  })}
                >
                  Export Excel
                </button>
              </div>
              {chartSpec ? (
                'error' in chartSpec ? (
                  <p className="panel-empty">{chartSpec.error}</p>
                ) : (
                  <Suspense fallback={<p className="panel-empty">Loading the chart…</p>}>
                    <ChartBlock source={JSON.stringify(chartSpec.spec)} />
                  </Suspense>
                )
              ) : (
                <ResultGrid result={result} />
              )}
            </div>
          )}
        </section>
      </div>
    </main>
  )
}
