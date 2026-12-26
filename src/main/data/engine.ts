// Data Studio's engine (Stage 37): DuckDB in this process, with the chosen
// data files of the working folder loaded as tables. Once they're loaded,
// file and network access are switched off and the settings locked, so a
// query can only read those tables: it can't read other files, write files,
// reach the network or load extensions. Kept free of Electron so it can be
// tested on real files.

import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'
import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api'
import {
  dataKind,
  MAX_EXPORT_ROWS,
  MAX_LOAD_BYTES,
  MAX_SHOWN_ROWS,
  QUERY_TIMEOUT_MS,
  sqlProblem,
  sqlString,
  tableNameFor,
  toCsv,
  type Cell,
  type QueryResult,
  type TableInfo
} from '@shared/dataStudio'
import { importRef } from '@shared/dataImports'
import { readXlsx } from './xlsx'

const NUMERIC = /^(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT|UTINYINT|USMALLINT|UINTEGER|UBIGINT|FLOAT|DOUBLE|REAL|DECIMAL)/i

function cell(v: unknown, type: string): Cell {
  if (v === null || v === undefined) return null
  if (typeof v === 'number' || typeof v === 'boolean') return v
  if (typeof v === 'string') {
    if (NUMERIC.test(type)) {
      const n = Number(v)
      return Number.isSafeInteger(n) || (Number.isFinite(n) && !/^-?\d+$/.test(v)) ? n : v
    }
    return v
  }
  return JSON.stringify(v)
}

/** A file inside the folder (following links), or null. */
function inside(root: string, rel: string): string | null {
  try {
    const abs = realpathSync(join(root, rel))
    const r = relative(root, abs)
    return r && !r.startsWith('..') && !isAbsolute(r) ? abs : null
  } catch {
    return null
  }
}

export class DataEngine {
  private constructor(
    private readonly db: DuckDBInstance,
    private readonly conn: DuckDBConnection,
    readonly tables: TableInfo[],
    /** Files that couldn't be loaded, and why. */
    readonly problems: string[]
  ) {}

  /**
   * Load these files (paths relative to `folder`) as tables, then lock
   * everything else away. Stage 45: "import:<id>" entries are imports, found
   * by `imports` (their latest Parquet file, in the app's data folder).
   */
  static async open(folder: string, files: string[], tempDir: string, imports?: (id: string) => { name: string; path: string } | null): Promise<DataEngine> {
    const root = realpathSync(folder)
    const db = await newInstance(tempDir)
    const conn = await db.connect()
    const tables: TableInfo[] = []
    const problems: string[] = []
    const taken = new Set<string>()
    let total = 0
    for (const rel of files) {
      const importId = importRef(rel)
      if (importId) {
        const imp = imports?.(importId) ?? null
        if (!imp) {
          problems.push('An import isn\u2019t there any more, or hasn\u2019t run yet.')
          continue
        }
        try {
          total += statSync(imp.path).size
          if (total > MAX_LOAD_BYTES) {
            problems.push(`${imp.name}: left out, to keep the loaded data under 2 GB.`)
            continue
          }
          const name = tableNameFor(imp.name, taken)
          await conn.run(`CREATE TABLE "${name}" AS SELECT * FROM read_parquet(${sqlString(imp.path)})`)
          taken.add(name)
          tables.push(await describe(conn, name, rel, null))
        } catch (err) {
          problems.push(`${imp.name}: ${(err as Error).message.split('\n')[0]}`)
        }
        continue
      }
      const abs = inside(root, rel)
      const kind = dataKind(rel)
      if (!abs || !kind) {
        problems.push(`${rel}: not a data file in the working folder.`)
        continue
      }
      const size = statSync(abs).size
      if (total + size > MAX_LOAD_BYTES) {
        problems.push(`${rel}: left out, to keep the loaded files under 2 GB.`)
        continue
      }
      total += size
      try {
        if (kind === 'xlsx') {
          for (const sheet of readXlsx(readFileSync(abs))) {
            if (!sheet.rows.length) continue
            const width = Math.max(...sheet.rows.map((r) => r.length))
            const header = sheet.rows[0]!.map((h, i) => h.trim() || `column${i + 1}`)
            while (header.length < width) header.push(`column${header.length + 1}`)
            const tmp = join(tempDir, `${randomUUID()}.csv`)
            writeFileSync(tmp, toCsv(header, sheet.rows.slice(1)))
            try {
              const name = tableNameFor(rel, taken, sheet.name)
              await conn.run(`CREATE TABLE "${name}" AS SELECT * FROM read_csv(${sqlString(tmp)}, header = true, auto_detect = true, sample_size = 20480)`)
              taken.add(name)
              tables.push(await describe(conn, name, rel, sheet.name))
            } finally {
              rmSync(tmp, { force: true })
            }
          }
          continue
        }
        const name = tableNameFor(rel, taken)
        const reader =
          kind === 'csv'
            ? `read_csv(${sqlString(abs)}, auto_detect = true, sample_size = 20480)`
            : kind === 'json'
              ? `read_json_auto(${sqlString(abs)})`
              : `read_parquet(${sqlString(abs)})`
        await conn.run(`CREATE TABLE "${name}" AS SELECT * FROM ${reader}`)
        taken.add(name)
        tables.push(await describe(conn, name, rel, null))
      } catch (err) {
        problems.push(`${rel}: ${(err as Error).message.split('\n')[0]}`)
      }
    }
    // From here on, queries can only read the tables above.
    await conn.run('SET enable_external_access = false')
    await conn.run('SET lock_configuration = true')
    return new DataEngine(db, conn, tables, problems)
  }

  /** Run a query: the first `limit` rows, how many there are in all, and how long it took. */
  async query(sql: string, limit = MAX_SHOWN_ROWS, timeoutMs = QUERY_TIMEOUT_MS): Promise<QueryResult> {
    const problem = sqlProblem(sql)
    if (problem) throw new Error(problem)
    const text = sql.trim().replace(/;\s*$/, '')
    const started = Date.now()
    const timer = setTimeout(() => this.conn.interrupt(), timeoutMs)
    try {
      const r = await this.conn.runAndReadUntil(text, limit + 1)
      const types = r.columnTypes().map((t) => t.toString())
      const columns = r.columnNames().map((name, i) => ({ name, type: types[i] ?? '' }))
      const rows = r.getRowsJson().slice(0, limit).map((row) => row.map((v, i) => cell(v, types[i] ?? '')))
      let total = r.currentRowCount
      if (!r.done || total > limit) {
        try {
          const c = await this.conn.runAndReadAll(`SELECT count(*) FROM (${text})`)
          total = Number(c.getRowsJson()[0]?.[0] ?? total)
        } catch {
          // Not a query that can be counted (DESCRIBE, say): say "more than".
        }
      }
      return { columns, rows, total, ms: Date.now() - started }
    } catch (err) {
      const msg = (err as Error).message
      throw new Error(/interrupt/i.test(msg) ? `The query took longer than ${Math.round(timeoutMs / 1000)} seconds and was stopped.` : msg.split('\n')[0]!)
    } finally {
      clearTimeout(timer)
    }
  }

  /** All the rows (up to the export limit), for exporting. */
  async all(sql: string): Promise<QueryResult> {
    return this.query(sql, MAX_EXPORT_ROWS, QUERY_TIMEOUT_MS * 5)
  }

  /** Stop the query that's running, if any. */
  interrupt(): void {
    this.conn.interrupt()
  }

  close(): void {
    try {
      this.conn.closeSync()
      this.db.closeSync()
    } catch {
      // already closed
    }
  }
}

/** A DuckDB instance that can't install or load extensions. */
async function newInstance(tempDir: string): Promise<DuckDBInstance> {
  mkdirSync(tempDir, { recursive: true })
  return DuckDBInstance.create(':memory:', {
    autoinstall_known_extensions: 'false',
    autoload_known_extensions: 'false',
    allow_community_extensions: 'false',
    extension_directory: join(tempDir, 'extensions'),
    threads: '4',
    memory_limit: '4GB',
    temp_directory: join(tempDir, 'spill')
  })
}

/**
 * Stage 45: turn a downloaded or copied file into a Parquet file (for an
 * import's new version). Returns its rows and columns. Only the two paths
 * given are read and written.
 */
export async function toParquet(src: string, kind: 'csv' | 'json' | 'parquet' | 'xlsx', dest: string, tempDir: string): Promise<{ rows: number; columns: number }> {
  const db = await newInstance(tempDir)
  const conn = await db.connect()
  let tmp: string | null = null
  try {
    let source = src
    let k = kind
    if (kind === 'xlsx') {
      // The first sheet with rows.
      const sheet = readXlsx(readFileSync(src)).find((x) => x.rows.length)
      if (!sheet) throw new Error('The workbook has no rows.')
      const width = Math.max(...sheet.rows.map((r) => r.length))
      const header = sheet.rows[0]!.map((h, i) => h.trim() || `column${i + 1}`)
      while (header.length < width) header.push(`column${header.length + 1}`)
      tmp = join(tempDir, `${randomUUID()}.csv`)
      writeFileSync(tmp, toCsv(header, sheet.rows.slice(1)))
      source = tmp
      k = 'csv'
    }
    const reader =
      k === 'csv' ? `read_csv(${sqlString(source)}, auto_detect = true, sample_size = 20480)` : k === 'json' ? `read_json_auto(${sqlString(source)})` : `read_parquet(${sqlString(source)})`
    await conn.run(`COPY (SELECT * FROM ${reader}) TO ${sqlString(dest)} (FORMAT parquet)`)
    const r = await conn.runAndReadAll(`SELECT count(*) FROM read_parquet(${sqlString(dest)})`)
    const d = await conn.runAndReadAll(`DESCRIBE SELECT * FROM read_parquet(${sqlString(dest)})`)
    return { rows: Number(r.getRowsJson()[0]?.[0] ?? 0), columns: d.currentRowCount }
  } catch (err) {
    rmSync(dest, { force: true })
    throw new Error((err as Error).message.split('\n')[0]!)
  } finally {
    if (tmp) rmSync(tmp, { force: true })
    try {
      conn.closeSync()
      db.closeSync()
    } catch {
      // closed
    }
  }
}

async function describe(conn: DuckDBConnection, name: string, file: string, sheet: string | null): Promise<TableInfo> {
  const cols = await conn.runAndReadAll(`DESCRIBE "${name}"`)
  const count = await conn.runAndReadAll(`SELECT count(*) FROM "${name}"`)
  return {
    name,
    file,
    sheet,
    rows: Number(count.getRowsJson()[0]?.[0] ?? 0),
    columns: cols.getRowsJson().map((r) => ({ name: String(r[0]), type: String(r[1]) }))
  }
}
