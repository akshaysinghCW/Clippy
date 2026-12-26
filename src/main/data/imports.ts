// Data imports (Stage 45): each import's definition and runs in the chat
// database, its versions as Parquet files in the app's data folder (the last
// KEEP_VERSIONS), and the runner that fetches, converts and keeps them, by
// hand or on a schedule while the app is open. Kept free of Electron
// (everything it reaches is passed in) so it can be tested.

import { randomUUID } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { copyFileSync, createWriteStream, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import {
  formatOf,
  importFileKind,
  IMPORT_TIMEOUT_MS,
  KEEP_VERSIONS,
  MAX_IMPORT_BYTES,
  MAX_IMPORTS,
  parseImportDef,
  rowsFromToolResult,
  type DataImport,
  type ImportDef,
  type ImportRun
} from '@shared/dataImports'
import { dueAction, nextRun } from '@shared/schedule'
import { fetchProblem, isPrivateHost, type WebRules } from '@shared/web'
import { toParquet } from './engine'

interface Row {
  id: string
  name: string
  source: string
  cadence: string | null
  created_at: number
  next_run_at: number | null
  last_run_at: number | null
  last_rows: number | null
  last_error: string | null
}

export interface ImportDeps {
  /** Where versions are kept: <dir>/<id>/<time>.parquet. */
  dir: string
  tempDir: string
  /** The team's web rules (blocked and allowed sites). */
  webRules(): WebRules
  teamName(): string | undefined
  /** Run a connector tool that only reads (refuses others), returning its text. */
  callConnector(id: string, tool: string, args: Record<string, unknown>): Promise<string>
  /** The key for an import's header (kept in the Keychain). */
  secret(id: string): string | null
  /** For tests: fetch and name lookup. */
  fetch?: typeof fetch
  resolve?: (host: string) => Promise<string[]>
  now?: () => number
}

/** Download an address into a file, following the web rules at every redirect, refusing private addresses. */
export async function download(
  url: string,
  dest: string,
  opts: { rules: WebRules; teamName?: string; header?: { name: string; value: string } | null; fetch?: typeof fetch; resolve?: (host: string) => Promise<string[]>; maxBytes?: number }
): Promise<{ contentType: string | null; bytes: number; head: Uint8Array; finalUrl: string }> {
  const doFetch = opts.fetch ?? fetch
  const resolve = opts.resolve ?? (async (h: string) => (await lookup(h, { all: true })).map((a) => a.address))
  const max = opts.maxBytes ?? MAX_IMPORT_BYTES
  let current = url
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), IMPORT_TIMEOUT_MS)
  try {
    for (let hop = 0; hop < 6; hop++) {
      const problem = fetchProblem({ url: current }, opts.rules, opts.teamName)
      if (problem) throw new Error(problem.replace(/^Refused: /, '').replace('web tools', 'imports'))
      const host = new URL(current).hostname
      // The name must not lead to this Mac or the local network either.
      const addresses = await resolve(host.replace(/^\[|\]$/g, ''))
      if (!addresses.length || addresses.some((a) => isPrivateHost(a))) throw new Error(`${host} leads to this Mac or the local network, which imports can’t reach.`)
      const headers: Record<string, string> = { 'user-agent': 'Clippy (data imports)' }
      // The key only goes to the address it was given for.
      if (opts.header && hop === 0) headers[opts.header.name] = opts.header.value
      const res = await doFetch(current, { redirect: 'manual', headers, signal: abort.signal })
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        current = new URL(res.headers.get('location')!, current).toString()
        continue
      }
      if (!res.ok) throw new Error(`The address answered ${res.status}${res.statusText ? ` ${res.statusText}` : ''}.`)
      const declared = Number(res.headers.get('content-length') ?? 0)
      if (declared > max) throw new Error(`The file is bigger than ${Math.round(max / 1024 ** 2)} MB.`)
      if (!res.body) throw new Error('The address sent nothing.')
      const out = createWriteStream(dest)
      let bytes = 0
      let head = new Uint8Array(0)
      try {
        for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
          bytes += chunk.length
          if (bytes > max) throw new Error(`The file is bigger than ${Math.round(max / 1024 ** 2)} MB.`)
          if (head.length < 64) head = new Uint8Array([...head, ...chunk.slice(0, 64 - head.length)])
          if (!out.write(chunk)) await new Promise((r) => out.once('drain', r))
        }
      } finally {
        await new Promise<void>((r) => out.end(r))
      }
      return { contentType: res.headers.get('content-type'), bytes, head, finalUrl: current }
    }
    throw new Error('The address redirected too many times.')
  } catch (err) {
    rmSync(dest, { force: true })
    if (abort.signal.aborted) throw new Error(`The download took longer than ${IMPORT_TIMEOUT_MS / 1000} seconds.`)
    throw err
  } finally {
    clearTimeout(timer)
  }
}

export class ImportStore {
  private running = new Set<string>()

  constructor(
    private readonly db: DatabaseSync,
    private readonly deps: ImportDeps
  ) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  private parse(r: Row): DataImport | null {
    try {
      const def = parseImportDef({ name: r.name, source: JSON.parse(r.source), cadence: r.cadence ? JSON.parse(r.cadence) : null })
      return {
        ...def,
        id: r.id,
        createdAt: r.created_at,
        nextRunAt: r.next_run_at,
        lastRunAt: r.last_run_at,
        lastRows: r.last_rows,
        lastError: r.last_error,
        versions: this.versions(r.id).length,
        hasSecret: def.source.kind === 'url' && def.source.headerName !== null && this.deps.secret(r.id) !== null
      }
    } catch {
      return null
    }
  }

  list(): DataImport[] {
    return (this.db.prepare('SELECT * FROM data_imports ORDER BY name').all() as unknown as Row[]).map((r) => this.parse(r)).filter((x): x is DataImport => x !== null)
  }

  get(id: string): DataImport | null {
    const r = this.db.prepare('SELECT * FROM data_imports WHERE id = ?').get(id) as unknown as Row | undefined
    return r ? this.parse(r) : null
  }

  /** Add (id null) or change an import. Returns its id. */
  save(id: string | null, raw: unknown): string {
    const def: ImportDef = parseImportDef(raw)
    const now = this.now()
    const next = def.cadence ? nextRun(def.cadence, new Date(now), new Date(now)).getTime() : null
    if (id) {
      const old = this.get(id)
      if (!old) throw new Error('That import isn’t there any more.')
      const same = JSON.stringify(old.cadence) === JSON.stringify(def.cadence)
      this.db
        .prepare('UPDATE data_imports SET name = ?, source = ?, cadence = ?, next_run_at = ? WHERE id = ?')
        .run(def.name, JSON.stringify(def.source), def.cadence ? JSON.stringify(def.cadence) : null, same ? old.nextRunAt : next, id)
      return id
    }
    if ((this.db.prepare('SELECT count(*) AS n FROM data_imports').get() as { n: number }).n >= MAX_IMPORTS) throw new Error(`You can keep up to ${MAX_IMPORTS} imports.`)
    const newId = randomUUID()
    this.db
      .prepare('INSERT INTO data_imports (id, name, source, cadence, created_at, next_run_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(newId, def.name, JSON.stringify(def.source), def.cadence ? JSON.stringify(def.cadence) : null, now, next)
    return newId
  }

  delete(id: string): void {
    this.db.prepare('DELETE FROM data_imports WHERE id = ?').run(id)
    rmSync(join(this.deps.dir, id), { recursive: true, force: true })
  }

  runs(id: string): ImportRun[] {
    return (this.db.prepare('SELECT at, rows, bytes, error FROM data_import_runs WHERE import_id = ? ORDER BY at DESC, id DESC LIMIT 20').all(id) as unknown as ImportRun[]).map((r) => ({ ...r }))
  }

  /** The kept versions, newest first. */
  versions(id: string): string[] {
    const dir = join(this.deps.dir, id)
    if (!/^[0-9a-f-]{36}$/.test(id) || !existsSync(dir)) return []
    return readdirSync(dir)
      .filter((f) => /^\d+\.parquet$/.test(f))
      .sort((a, b) => Number(b.split('.')[0]) - Number(a.split('.')[0]))
      .map((f) => join(dir, f))
  }

  /** The latest version, for loading as a table. */
  latest(id: string): { name: string; path: string } | null {
    const imp = this.get(id)
    const path = imp ? this.versions(id)[0] : undefined
    return imp && path ? { name: imp.name, path } : null
  }

  isRunning(id: string): boolean {
    return this.running.has(id)
  }

  /** Run an import now: fetch, convert to Parquet, keep the last versions. Returns the run. */
  async run(id: string): Promise<ImportRun> {
    const imp = this.get(id)
    if (!imp) throw new Error('That import isn’t there any more.')
    if (this.running.has(id)) throw new Error('It’s already running.')
    this.running.add(id)
    const at = this.now()
    mkdirSync(this.deps.tempDir, { recursive: true })
    const dir = join(this.deps.dir, id)
    mkdirSync(dir, { recursive: true })
    const raw = join(this.deps.tempDir, `${randomUUID()}.download`)
    let dest = join(dir, `${at}.parquet`)
    for (let n = 1; existsSync(dest); n++) dest = join(dir, `${at + n}.parquet`)
    let run: ImportRun
    try {
      const s = imp.source
      let kind: 'csv' | 'json' | 'parquet' | 'xlsx'
      let bytes: number
      if (s.kind === 'url') {
        const key = s.headerName ? this.deps.secret(id) : null
        if (s.headerName && !key) throw new Error(`Add the key for the ${s.headerName} header first.`)
        const d = await download(s.url, raw, {
          rules: this.deps.webRules(),
          teamName: this.deps.teamName(),
          header: s.headerName && key ? { name: s.headerName, value: key } : null,
          fetch: this.deps.fetch,
          resolve: this.deps.resolve
        })
        kind = formatOf(s.format, d.finalUrl, d.contentType, d.head)
        bytes = d.bytes
      } else if (s.kind === 'connector') {
        const rows = rowsFromToolResult(await this.deps.callConnector(s.connector, s.tool, s.args))
        if (!rows.length) throw new Error('The tool’s list is empty.')
        writeFileSync(raw, rows.map((r) => JSON.stringify(r)).join('\n'))
        kind = 'json'
        bytes = statSync(raw).size
      } else {
        const k = importFileKind(s.path)
        if (!k || !existsSync(s.path)) throw new Error('The file isn’t there any more.')
        bytes = statSync(s.path).size
        if (bytes > MAX_IMPORT_BYTES) throw new Error(`The file is bigger than ${MAX_IMPORT_BYTES / 1024 ** 2} MB.`)
        copyFileSync(s.path, raw)
        kind = k
      }
      const r = await toParquet(raw, kind, dest, this.deps.tempDir)
      run = { at, rows: r.rows, bytes, error: null }
      // Keep the last versions.
      for (const old of this.versions(id).slice(KEEP_VERSIONS)) rmSync(old, { force: true })
    } catch (err) {
      run = { at, rows: null, bytes: null, error: (err as Error).message.slice(0, 500) }
    } finally {
      rmSync(raw, { force: true })
      this.running.delete(id)
    }
    this.db.prepare('INSERT INTO data_import_runs (import_id, at, rows, bytes, file, error) VALUES (?, ?, ?, ?, ?, ?)').run(id, at, run.rows, run.bytes, run.error ? null : dest, run.error)
    this.db.prepare('DELETE FROM data_import_runs WHERE import_id = ? AND id NOT IN (SELECT id FROM data_import_runs WHERE import_id = ? ORDER BY at DESC, id DESC LIMIT 50)').run(id, id)
    this.db.prepare('UPDATE data_imports SET last_run_at = ?, last_rows = coalesce(?, last_rows), last_error = ? WHERE id = ?').run(at, run.rows, run.error, id)
    return run
  }

  /** Run the imports that are due (once each, however many runs were missed). Returns how many ran. */
  async tick(): Promise<number> {
    const now = this.now()
    let ran = 0
    for (const imp of this.list()) {
      if (!imp.cadence || imp.nextRunAt === null || this.running.has(imp.id)) continue
      const due = dueAction(imp.cadence, new Date(imp.nextRunAt), new Date(now), new Date(imp.createdAt))
      if (!due.run) continue
      this.db.prepare('UPDATE data_imports SET next_run_at = ? WHERE id = ?').run(due.next.getTime(), imp.id)
      await this.run(imp.id).catch(() => {})
      ran++
    }
    return ran
  }
}
