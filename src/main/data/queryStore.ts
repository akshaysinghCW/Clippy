// Data Studio's saved queries (Stage 37), in the chat database: a name, the
// SQL, the files it reads, and, when it's on the Today page, how it shows and
// its latest result. Kept free of Electron so it can be tested.

import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { sqlProblem, type SavedQuery } from '@shared/dataStudio'
import { isWidgetKind, type WidgetKind, type WidgetResult } from '@shared/widgets'

interface Row {
  id: string
  folder: string
  name: string
  sql: string
  files: string
  widget: string | null
  last_result: string | null
  last_run_at: number | null
  last_error: string | null
}

export interface StoredQuery extends SavedQuery {
  /** The files (relative to its folder) it loads before running. */
  files: string[]
}

function parse(r: Row): StoredQuery {
  let files: string[] = []
  let result: WidgetResult | null = null
  try {
    files = (JSON.parse(r.files) as unknown[]).filter((f): f is string => typeof f === 'string')
  } catch {
    files = []
  }
  try {
    result = r.last_result ? (JSON.parse(r.last_result) as WidgetResult) : null
  } catch {
    result = null
  }
  return {
    id: r.id,
    folder: r.folder,
    name: r.name,
    sql: r.sql,
    files,
    widget: isWidgetKind(r.widget) ? r.widget : null,
    lastResult: result,
    lastRunAt: r.last_run_at,
    lastError: r.last_error
  }
}

export class QueryStore {
  constructor(private readonly db: DatabaseSync) {}

  list(folder?: string): StoredQuery[] {
    const rows = (folder
      ? this.db.prepare('SELECT * FROM saved_queries WHERE folder = ? ORDER BY name').all(folder)
      : this.db.prepare('SELECT * FROM saved_queries ORDER BY name').all()) as unknown as Row[]
    return rows.map(parse)
  }

  get(id: string): StoredQuery | null {
    const r = this.db.prepare('SELECT * FROM saved_queries WHERE id = ?').get(id) as unknown as Row | undefined
    return r ? parse(r) : null
  }

  /** Add (no id) or change a saved query. Throws with an explanation if it isn't usable. */
  save(id: string | null, folder: string, name: string, sql: string, files: string[], now = Date.now()): StoredQuery {
    const n = name.trim()
    if (!n || n.length > 80) throw new Error('Give the query a name (up to 80 characters).')
    const problem = sqlProblem(sql)
    if (problem) throw new Error(problem)
    const list = JSON.stringify([...new Set(files)].slice(0, 200))
    if (id) {
      const done = this.db.prepare('UPDATE saved_queries SET name = ?, sql = ?, files = ? WHERE id = ?').run(n, sql.trim(), list, id)
      if (!done.changes) throw new Error('That query isn’t saved any more.')
      return this.get(id)!
    }
    const key = randomUUID()
    this.db.prepare('INSERT INTO saved_queries (id, folder, name, sql, files, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(key, folder, n, sql.trim(), list, now)
    return this.get(key)!
  }

  setWidget(id: string, kind: WidgetKind | null): void {
    this.db.prepare('UPDATE saved_queries SET widget = ?, last_result = NULL, last_error = NULL, last_run_at = NULL WHERE id = ?').run(kind, id)
  }

  setResult(id: string, result: WidgetResult | null, error: string | null, at = Date.now()): void {
    this.db.prepare('UPDATE saved_queries SET last_result = ?, last_error = ?, last_run_at = ? WHERE id = ?').run(result ? JSON.stringify(result) : null, error, at, id)
  }

  delete(id: string): void {
    this.db.prepare('DELETE FROM saved_queries WHERE id = ?').run(id)
  }
}
