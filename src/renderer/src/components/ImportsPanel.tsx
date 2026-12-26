// Data imports in Data Studio (Stage 45): the Imported list beside the
// folder's files, a form to add or change one, and the switch for the data
// tools in chats.

import { useEffect, useState } from 'react'
import { describeSource, IMPORT_PREFIX, type DataImport, type ImportFormat, type ImportRun } from '@shared/dataImports'
import { describeCadence, type Cadence } from '@shared/schedule'
import { errorMessage } from '../errors'

const api = window.clippy

type Listed = DataImport & { running: boolean }

/** The schedules offered (Stage 16's cadences). */
export const IMPORT_CADENCES: { label: string; cadence: Cadence | null }[] = [
  { label: 'By hand', cadence: null },
  { label: 'Every hour', cadence: { kind: 'hours', every: 1 } },
  { label: 'Every 6 hours', cadence: { kind: 'hours', every: 6 } },
  { label: 'Every day at 07:00', cadence: { kind: 'daily', at: '07:00' } },
  { label: 'Weekdays at 07:00', cadence: { kind: 'weekdays', at: '07:00' } },
  { label: 'Mondays at 07:00', cadence: { kind: 'weekly', day: 1, at: '07:00' } }
]

function when(ms: number): string {
  return new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
}

interface Form {
  id: string | null
  name: string
  kind: 'url' | 'connector' | 'file'
  url: string
  format: ImportFormat
  headerName: string
  secret: string
  connectorTool: string
  args: string
  path: string
  cadence: number
}

const EMPTY: Form = { id: null, name: '', kind: 'url', url: '', format: 'auto', headerName: '', secret: '', connectorTool: '', args: '{}', path: '', cadence: 0 }

function formFor(i: DataImport): Form {
  const s = i.source
  const cadence = Math.max(0, IMPORT_CADENCES.findIndex((c) => JSON.stringify(c.cadence) === JSON.stringify(i.cadence)))
  return {
    ...EMPTY,
    id: i.id,
    name: i.name,
    kind: s.kind,
    cadence,
    ...(s.kind === 'url' ? { url: s.url, format: s.format, headerName: s.headerName ?? '' } : {}),
    ...(s.kind === 'connector' ? { connectorTool: `${s.connector}/${s.tool}`, args: JSON.stringify(s.args) } : {}),
    ...(s.kind === 'file' ? { path: s.path } : {})
  }
}

/** The Imported list, with checkboxes that add them to the tables to load. */
export function ImportsPanel({ chosen, setChosen }: { chosen: string[]; setChosen: (f: (c: string[]) => string[]) => void }): React.JSX.Element {
  const [list, setList] = useState<Listed[] | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [runs, setRuns] = useState<{ id: string; runs: ImportRun[] } | null>(null)
  const [tools, setTools] = useState<{ connector: string; connectorName: string; tool: string; title: string }[]>([])
  const [dataTools, setDataTools] = useState<boolean | null>(null)
  const [error, setError] = useState<string | null>(null)

  const reload = (): void => void api.dataImports().then(setList, (e) => setError(errorMessage(e)))
  useEffect(() => {
    reload()
    void api.dataTools().then(setDataTools, () => setDataTools(null))
    const t = setInterval(reload, 15_000)
    return () => clearInterval(t)
  }, [])

  const act = (fn: () => Promise<unknown>): void => {
    setError(null)
    void fn()
      .catch((e) => setError(errorMessage(e)))
      .finally(reload)
  }

  const save = (): void =>
    act(async () => {
      if (!form) return
      const cadence = IMPORT_CADENCES[form.cadence]?.cadence ?? null
      let source: unknown
      if (form.kind === 'url') source = { kind: 'url', url: form.url, format: form.format, headerName: form.headerName.trim() || null }
      else if (form.kind === 'connector') {
        const [connector, tool] = form.connectorTool.split('/')
        let args: unknown
        try {
          args = JSON.parse(form.args || '{}')
        } catch {
          throw new Error('The tool’s settings must be JSON, like {"state": "open"}.')
        }
        source = { kind: 'connector', connector, tool, args }
      } else source = { kind: 'file', path: form.path }
      const id = await api.saveDataImport(form.id, { name: form.name, source, cadence }, form.kind === 'url' && form.headerName.trim() && form.secret ? form.secret : undefined)
      setForm(null)
      // Run a new one at once, so it has a table.
      if (!form.id) {
        await api.runDataImport(id)
        setChosen((c) => [...c, `${IMPORT_PREFIX}${id}`])
      }
    })

  const open = (f: Form): void => {
    setForm(f)
    if (f.kind === 'connector' || !tools.length) void api.importConnectorTools().then(setTools, () => setTools([]))
  }

  return (
    <div className="imports-panel">
      <div className="step-heading">Imported</div>
      {error && <small className="approval-error">{error}</small>}
      {list === null ? (
        <p className="panel-empty">Looking…</p>
      ) : list.length === 0 ? (
        <p className="panel-empty">None yet. Bring in a CSV, JSON or Parquet file from a web address, a connector, or elsewhere on your Mac.</p>
      ) : (
        <ul className="data-files imports-list">
          {list.map((i) => {
            const ref = `${IMPORT_PREFIX}${i.id}`
            return (
              <li key={i.id}>
                <label>
                  <input
                    type="checkbox"
                    disabled={!i.versions}
                    checked={chosen.includes(ref)}
                    onChange={(e) => setChosen((c) => (e.target.checked ? [...c, ref] : c.filter((x) => x !== ref)))}
                  />{' '}
                  <strong>{i.name}</strong> <small className="muted">{describeSource(i.source)}</small>
                </label>
                <small className="muted">
                  {i.running
                    ? 'Running…'
                    : i.lastRunAt
                      ? `${i.lastError ? 'Failed' : `${(i.lastRows ?? 0).toLocaleString()} rows`} · ${when(i.lastRunAt)}`
                      : 'Not run yet'}
                  {' · '}
                  {i.cadence ? describeCadence(i.cadence) : 'by hand'}
                  {i.versions > 1 ? ` · ${i.versions} versions kept` : ''}
                </small>
                {i.lastError && <small className="warn">{i.lastError}</small>}
                <div className="team-inline">
                  <button className="link" disabled={i.running} onClick={() => act(() => api.runDataImport(i.id))}>
                    Run now
                  </button>
                  <button className="link" onClick={() => open(formFor(i))}>
                    Change
                  </button>
                  <button
                    className="link"
                    onClick={() => (runs?.id === i.id ? setRuns(null) : void api.dataImportRuns(i.id).then((r) => setRuns({ id: i.id, runs: r })))}
                  >
                    {runs?.id === i.id ? 'Hide runs' : 'Runs'}
                  </button>
                  <button className="link danger" onClick={() => act(() => api.deleteDataImport(i.id))}>
                    Delete
                  </button>
                </div>
                {runs?.id === i.id && (
                  <ul className="import-runs">
                    {runs.runs.length === 0 && <li className="muted">No runs yet.</li>}
                    {runs.runs.map((r, n) => (
                      <li key={n}>
                        {when(r.at)}: {r.error ? <span className="warn">{r.error}</span> : `${(r.rows ?? 0).toLocaleString()} rows`}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {!form && (
        <button onClick={() => open(EMPTY)} disabled={(list?.length ?? 0) >= 50}>
          New import…
        </button>
      )}
      {form && <ImportForm form={form} setForm={setForm} tools={tools} onSave={save} />}

      <div className="step-heading">In chats</div>
      <label className="data-tools-switch">
        <input type="checkbox" checked={dataTools === true} disabled={dataTools === null} onChange={(e) => void api.setDataTools(e.target.checked).then(setDataTools)} /> Let the agent in chats query
        this folder’s data files and your imports (read-only)
      </label>
      <small className="muted">Off by default. It follows the same approvals as connectors that only read, and a profile that lists its connectors needs “Data tools” in the list.</small>
    </div>
  )
}

/** The form to add or change an import (rendered in tests). */
export function ImportForm({
  form,
  setForm,
  tools,
  onSave
}: {
  form: Form
  setForm: (f: Form | null) => void
  tools: { connector: string; connectorName: string; tool: string; title: string }[]
  onSave: () => void
}): React.JSX.Element {
  const set = (p: Partial<Form>): void => setForm({ ...form, ...p })
  return (
    <form
      className="import-form"
      onSubmit={(e) => {
        e.preventDefault()
        onSave()
      }}
    >
      <input value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="Name, like Sales sheet" aria-label="Import name" />
      <select value={form.kind} onChange={(e) => set({ kind: e.target.value as Form['kind'] })} aria-label="Where it comes from">
        <option value="url">From a web address</option>
        <option value="connector">From a connector</option>
        <option value="file">From a file on this Mac</option>
      </select>
      {form.kind === 'url' && (
        <>
          <input value={form.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://… (a CSV, JSON or Parquet file, or a published Google Sheet’s CSV link)" aria-label="Web address" />
          <select value={form.format} onChange={(e) => set({ format: e.target.value as ImportFormat })} aria-label="Format">
            <option value="auto">Format: work it out</option>
            <option value="csv">CSV</option>
            <option value="json">JSON</option>
            <option value="parquet">Parquet</option>
          </select>
          <input value={form.headerName} onChange={(e) => set({ headerName: e.target.value })} placeholder="Header for a key (optional), like Authorization" aria-label="Header name" />
          {form.headerName.trim() && (
            <input type="password" value={form.secret} onChange={(e) => set({ secret: e.target.value })} placeholder={form.id ? 'Its value (leave empty to keep the saved one)' : 'Its value (kept in the Keychain)'} aria-label="Header value" />
          )}
          <small className="muted">Addresses on this Mac or the local network can’t be imported, nor sites your team blocks.</small>
        </>
      )}
      {form.kind === 'connector' && (
        <>
          <select value={form.connectorTool} onChange={(e) => set({ connectorTool: e.target.value })} aria-label="Connector tool">
            <option value="">{tools.length ? 'Choose a tool that only reads' : 'No connector tools that only read (test a connector first)'}</option>
            {tools.map((t) => (
              <option key={`${t.connector}/${t.tool}`} value={`${t.connector}/${t.tool}`}>
                {t.connectorName}: {t.title}
              </option>
            ))}
          </select>
          <input value={form.args} onChange={(e) => set({ args: e.target.value })} placeholder='Its settings as JSON, like {"state": "open"}' aria-label="Tool settings" className="mono" />
          <small className="muted">The list in its answer (issues, items…) becomes the table.</small>
        </>
      )}
      {form.kind === 'file' && (
        <div className="team-inline">
          <span className="mono">{form.path || 'No file chosen'}</span>
          <button type="button" onClick={() => void api.chooseImportFile().then((p) => p && set({ path: p, name: form.name || (p.split('/').pop() ?? '') }))}>
            Choose file…
          </button>
        </div>
      )}
      <select value={form.cadence} onChange={(e) => set({ cadence: Number(e.target.value) })} aria-label="How often">
        {IMPORT_CADENCES.map((c, i) => (
          <option key={c.label} value={i}>
            {c.label}
          </option>
        ))}
      </select>
      {form.cadence > 0 && <small className="muted">Scheduled imports run while the app is open.</small>}
      <div className="team-inline">
        <button type="submit" className="approve" disabled={!form.name.trim()}>
          {form.id ? 'Save' : 'Import'}
        </button>
        <button type="button" onClick={() => setForm(null)}>
          Cancel
        </button>
      </div>
    </form>
  )
}
