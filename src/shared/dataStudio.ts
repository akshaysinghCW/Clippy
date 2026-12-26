// Data Studio (Stage 37): data files in the working folder as tables, read-only
// SQL over them, and turning results into charts, widgets and exports. Kept
// free of Electron and the DOM so it can be unit-tested and used by the UI.

import type { ChartSpec } from './chartSpec'
import type { WidgetKind, WidgetResult } from './widgets'

/** The data tools' server, and its tools (all read-only): mcp__data__<name>. */
export const DATA_SERVER = 'data'
export const DATA_TOOLS = ['list_tables', 'sample_rows', 'run_query'] as const

export const DATA_EXTENSIONS = ['.csv', '.tsv', '.txt', '.json', '.jsonl', '.ndjson', '.parquet', '.xlsx'] as const

/** A data file's kind, from its name, or null if it isn't one Data Studio reads. */
export function dataKind(name: string): 'csv' | 'json' | 'parquet' | 'xlsx' | null {
  const n = name.toLowerCase()
  if (n.endsWith('.csv') || n.endsWith('.tsv')) return 'csv'
  if (n.endsWith('.json') || n.endsWith('.jsonl') || n.endsWith('.ndjson')) return 'json'
  if (n.endsWith('.parquet')) return 'parquet'
  if (n.endsWith('.xlsx')) return 'xlsx'
  return null
}

/** Most files listed, total size loaded, rows shown, and how long a query may run. */
export const MAX_FILES = 200
export const MAX_LOAD_BYTES = 2 * 1024 ** 3
export const MAX_SHOWN_ROWS = 10_000
export const MAX_EXPORT_ROWS = 1_000_000
export const QUERY_TIMEOUT_MS = 60_000

export interface DataFile {
  /** Relative to the working folder, with "/". */
  path: string
  size: number
}

export interface TableInfo {
  name: string
  /** The file it was loaded from (relative to the working folder), and the sheet for Excel. */
  file: string
  sheet: string | null
  rows: number
  columns: { name: string; type: string }[]
}

export type Cell = string | number | boolean | null

export interface QueryResult {
  columns: { name: string; type: string }[]
  rows: Cell[][]
  /** All the rows the query gives (rows holds the first MAX_SHOWN_ROWS). */
  total: number
  ms: number
}

export interface SavedQuery {
  id: string
  name: string
  sql: string
  folder: string
  /** On the Today page as this, or null. */
  widget: WidgetKind | null
  lastResult: WidgetResult | null
  lastRunAt: number | null
  lastError: string | null
}

/** A table name for a file: its name without the extension, as an SQL identifier ("Sales 2026.csv" → sales_2026). */
export function tableNameFor(path: string, taken: ReadonlySet<string>, sheet: string | null = null): string {
  const file = path.split('/').pop() ?? path
  const stem = file.replace(/\.[^.]+$/, '') + (sheet ? `_${sheet}` : '')
  let base = stem
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 50)
  if (!base || /^\d/.test(base)) base = `t_${base}`
  let name = base
  for (let i = 2; taken.has(name); i++) name = `${base}_${i}`
  return name
}

/** A string as an SQL literal. */
export function sqlString(s: string): string {
  return `'${s.replace(/'/g, "''")}'`
}

const READ_START = /^(select|with|from|values|describe|summarize|show|pivot|unpivot|table|explain)\b/i

/**
 * Why a query can't run, or null. Queries run with file and network access
 * switched off, so they can't touch files whatever they say; this keeps them
 * to one statement that reads, so a saved query means the same thing each time.
 */
export function sqlProblem(sql: string): string | null {
  const text = stripComments(sql).trim().replace(/;\s*$/, '')
  if (!text) return 'Write a query first.'
  if (text.length > 100_000) return 'That query is too long.'
  if (hasStatementBreak(text)) return 'Run one query at a time.'
  if (!READ_START.test(text)) return 'Data Studio only reads: start the query with SELECT, WITH, FROM, DESCRIBE or SUMMARIZE.'
  return null
}

function stripComments(sql: string): string {
  return sql.replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '')
}

/** A ";" outside quotes followed by more text. */
function hasStatementBreak(sql: string): boolean {
  let quote: string | null = null
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i]!
    if (quote) {
      if (c === quote) quote = null
    } else if (c === "'" || c === '"') quote = c
    else if (c === ';' && sql.slice(i + 1).trim()) return true
  }
  return false
}

const numeric = (type: string): boolean => /^(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT|UTINYINT|USMALLINT|UINTEGER|UBIGINT|FLOAT|DOUBLE|REAL|DECIMAL)/i.test(type)

const toNumber = (c: Cell): number | null => {
  if (typeof c === 'number') return c
  if (typeof c === 'string' && c.trim() && Number.isFinite(Number(c))) return Number(c)
  return null
}

/** A chart of a result: the first text column labels the rows, numeric columns are the series. */
export function chartFor(r: Pick<QueryResult, 'columns' | 'rows'>, type: ChartSpec['type'] = 'bar', title = ''): { spec: ChartSpec } | { error: string } {
  if (!r.rows.length) return { error: 'There are no rows to chart.' }
  const labelIdx = Math.max(0, r.columns.findIndex((c) => !numeric(c.type)))
  const series = r.columns.map((c, i) => ({ c, i })).filter(({ c, i }) => i !== labelIdx && numeric(c.type)).slice(0, type === 'pie' ? 1 : 8)
  if (!series.length) return { error: 'A chart needs a column of numbers.' }
  const label = r.columns[labelIdx]!.name
  const data = r.rows.slice(0, 500).map((row) => {
    const o: Record<string, string | number> = { [label]: String(row[labelIdx] ?? '') }
    for (const { c, i } of series) o[c.name] = toNumber(row[i] ?? null) ?? 0
    return o
  })
  return { spec: { type, title, x: label, series: series.map(({ c }) => ({ key: c.name, name: c.name })), data } }
}

/** A result as a Today widget's answer. */
export function widgetFor(kind: WidgetKind, r: Pick<QueryResult, 'columns' | 'rows'>, name: string): { result: WidgetResult } | { error: string } {
  if (kind === 'number') {
    const v = toNumber(r.rows[0]?.[0] ?? null)
    if (v === null) return { error: 'The query’s first value isn’t a number.' }
    return { result: { kind: 'number', value: v, label: r.columns[0]?.name ?? name, unit: '', note: '' } }
  }
  if (kind === 'list') {
    return { result: { kind: 'list', items: r.rows.slice(0, 50).map((row) => ({ title: String(row[0] ?? ''), detail: row.slice(1, 3).map((c) => String(c ?? '')).join(' · ') })) } }
  }
  if (kind === 'chart') {
    const c = chartFor(r, 'bar', name)
    return 'error' in c ? c : { result: { kind: 'chart', spec: c.spec } }
  }
  return {
    result: {
      kind: 'table',
      columns: r.columns.slice(0, 8).map((c) => c.name),
      rows: r.rows.slice(0, 100).map((row) => row.slice(0, 8).map((c) => (typeof c === 'number' ? c : String(c ?? ''))))
    }
  }
}

/** Rows as CSV text (RFC 4180). */
export function toCsv(columns: string[], rows: Cell[][]): string {
  const cell = (c: Cell): string => {
    const s = c === null ? '' : String(c)
    return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return [columns.map(cell).join(','), ...rows.map((r) => r.map(cell).join(','))].join('\r\n') + '\r\n'
}

/** The tables, for the agent: names, columns and row counts. */
export function describeTables(tables: TableInfo[]): string {
  return tables
    .map((t) => `${t.name} (${t.rows} rows, from ${t.file}${t.sheet ? `, sheet ${t.sheet}` : ''}): ${t.columns.map((c) => `${c.name} ${c.type}`).join(', ')}`)
    .join('\n')
}
