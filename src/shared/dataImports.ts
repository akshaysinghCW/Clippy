// Data imports (Stage 45): data from a web address, a connector or a file
// elsewhere on the Mac, copied into Parquet tables in the app's data folder,
// by hand or on a schedule. Kept free of Electron and the DOM so it can be
// unit-tested and used by the UI.

import { findList } from './proactive'
import { parseCadence, type Cadence } from './schedule'

export type ImportFormat = 'auto' | 'csv' | 'json' | 'parquet'

export type ImportSource =
  /** A CSV, JSON or Parquet address. `headerName`: a header sent with a key, whose value is kept in the Keychain. */
  | { kind: 'url'; url: string; format: ImportFormat; headerName: string | null }
  /** A connector tool that only reads; the list in its answer becomes the table. */
  | { kind: 'connector'; connector: string; tool: string; args: Record<string, unknown> }
  /** A data file elsewhere on this Mac (chosen in a dialog). */
  | { kind: 'file'; path: string }

export interface ImportDef {
  name: string
  source: ImportSource
  /** How often it runs while the app is open; null: by hand. */
  cadence: Cadence | null
}

export interface DataImport extends ImportDef {
  id: string
  createdAt: number
  nextRunAt: number | null
  lastRunAt: number | null
  lastRows: number | null
  lastError: string | null
  /** The versions kept (up to KEEP_VERSIONS). */
  versions: number
  /** A key is stored for its header. */
  hasSecret: boolean
}

export interface ImportRun {
  at: number
  rows: number | null
  bytes: number | null
  error: string | null
}

/** In the files lists of Data Studio and saved queries, an import is "import:<id>". */
export const IMPORT_PREFIX = 'import:'
export const KEEP_VERSIONS = 10
export const MAX_IMPORT_BYTES = 200 * 1024 ** 2
export const MAX_IMPORTS = 50
export const IMPORT_TIMEOUT_MS = 120_000

const HEADER_NAME = /^[A-Za-z0-9-]{1,64}$/
const FORBIDDEN_HEADERS = new Set(['host', 'content-length', 'content-type', 'cookie', 'connection', 'transfer-encoding', 'accept-encoding'])

/** Check an import from the UI or storage. Throws with an explanation. */
export function parseImportDef(raw: unknown): ImportDef {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const name = typeof r.name === 'string' ? r.name.trim() : ''
  if (!name || name.length > 80) throw new Error('Give the import a name (up to 80 characters).')
  const s = (r.source && typeof r.source === 'object' ? r.source : {}) as Record<string, unknown>
  let source: ImportSource
  if (s.kind === 'url') {
    const url = typeof s.url === 'string' ? s.url.trim() : ''
    let u: URL
    try {
      u = new URL(url)
    } catch {
      throw new Error('Give the web address of a CSV, JSON or Parquet file.')
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Only http and https addresses can be imported.')
    if (url.length > 2000) throw new Error('That address is too long.')
    const format = s.format === 'csv' || s.format === 'json' || s.format === 'parquet' ? s.format : 'auto'
    const headerName = typeof s.headerName === 'string' && s.headerName.trim() ? s.headerName.trim() : null
    if (headerName && (!HEADER_NAME.test(headerName) || FORBIDDEN_HEADERS.has(headerName.toLowerCase()))) throw new Error('That header name can’t be used.')
    source = { kind: 'url', url, format, headerName }
  } else if (s.kind === 'connector') {
    const connector = typeof s.connector === 'string' ? s.connector : ''
    const tool = typeof s.tool === 'string' ? s.tool : ''
    if (!/^[a-z0-9-]{1,40}$/.test(connector) || !/^[A-Za-z0-9_.-]{1,100}$/.test(tool)) throw new Error('Choose a connector and one of its tools.')
    const args = s.args && typeof s.args === 'object' && !Array.isArray(s.args) ? (s.args as Record<string, unknown>) : {}
    if (JSON.stringify(args).length > 4000) throw new Error('The tool’s settings are too long.')
    source = { kind: 'connector', connector, tool, args }
  } else if (s.kind === 'file') {
    const path = typeof s.path === 'string' ? s.path : ''
    if (!path.startsWith('/') || path.length > 1000 || !importFileKind(path)) throw new Error('Choose a CSV, Excel, JSON or Parquet file.')
    source = { kind: 'file', path }
  } else throw new Error('Choose where the data comes from.')
  const cadence = r.cadence === null || r.cadence === undefined ? null : parseCadence(r.cadence)
  if (cadence?.kind === 'minutes' && cadence.every < 15) throw new Error('Imports run at most every 15 minutes.')
  return { name, source, cadence }
}

/** A file's kind for importing, from its name. */
export function importFileKind(name: string): 'csv' | 'json' | 'parquet' | 'xlsx' | null {
  const n = name.toLowerCase().replace(/[?#].*$/, '')
  if (n.endsWith('.csv') || n.endsWith('.tsv') || n.endsWith('.txt')) return 'csv'
  if (n.endsWith('.json') || n.endsWith('.jsonl') || n.endsWith('.ndjson')) return 'json'
  if (n.endsWith('.parquet')) return 'parquet'
  if (n.endsWith('.xlsx')) return 'xlsx'
  return null
}

/**
 * What a download is: the format chosen, or from its content type, or from
 * its address, or from its first bytes (Parquet files start with "PAR1"; JSON
 * with "[" or "{"). Google Sheets' "publish to the web" CSV links end in
 * "output=csv".
 */
export function formatOf(chosen: ImportFormat, url: string, contentType: string | null, head: Uint8Array): 'csv' | 'json' | 'parquet' {
  if (chosen !== 'auto') return chosen
  const ct = (contentType ?? '').toLowerCase()
  if (ct.includes('parquet')) return 'parquet'
  if (ct.includes('json')) return 'json'
  if (ct.includes('csv') || /[?&](output|format|tqx)=(out:)?csv\b/i.test(url)) return 'csv'
  const byName = importFileKind(new URL(url).pathname)
  if (byName && byName !== 'xlsx') return byName
  const start = new TextDecoder().decode(head.slice(0, 64)).trimStart()
  if (start.startsWith('PAR1')) return 'parquet'
  if (start.startsWith('[') || start.startsWith('{')) return 'json'
  return 'csv'
}

/** A connector's answer as rows: the list in it (objects, or values as { value }). Throws if there's none. */
export function rowsFromToolResult(text: string): Record<string, unknown>[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('The tool didn’t answer with JSON, so there’s no table to make.')
  }
  const list = findList(parsed)
  if (!list) throw new Error('The tool’s answer has no list in it.')
  return list.slice(0, 100_000).map((e) => (e && typeof e === 'object' && !Array.isArray(e) ? (e as Record<string, unknown>) : { value: e }))
}

/** Where an import comes from, in words. */
export function describeSource(s: ImportSource): string {
  if (s.kind === 'url') {
    try {
      return `from ${new URL(s.url).host}`
    } catch {
      return 'from the web'
    }
  }
  if (s.kind === 'connector') return `from ${s.connector}: ${s.tool}`
  return `from ${s.path.split('/').pop()}`
}

/** "import:<id>" → the id, or null. */
export function importRef(file: string): string | null {
  return file.startsWith(IMPORT_PREFIX) ? file.slice(IMPORT_PREFIX.length) : null
}
