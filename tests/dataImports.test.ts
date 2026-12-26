import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { describeSource, formatOf, parseImportDef, rowsFromToolResult } from '../src/shared/dataImports'
import { ChatStore } from '../src/main/chatStore'
import { DataEngine } from '../src/main/data/engine'
import { download, ImportStore, type ImportDeps } from '../src/main/data/imports'
import { withDataTools } from '../src/main/agent/session'
import { writeXlsx } from '../src/main/data/xlsx'

let dir: string
beforeAll(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'clippy-imports-')))
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const NO_RULES = { allowedSites: [], blockedSites: [] }
const CSV = 'city,sales\nPune,10\nDelhi,20\nPune,5\n'

/** A fake web: address → response. */
function web(routes: Record<string, () => Response>): { fetch: typeof fetch; seen: { url: string; headers: Record<string, string> }[] } {
  const seen: { url: string; headers: Record<string, string> }[] = []
  return {
    seen,
    fetch: (async (url: string | URL, init?: RequestInit) => {
      seen.push({ url: String(url), headers: { ...(init?.headers as Record<string, string>) } })
      const r = routes[String(url)]
      return r ? r() : new Response('not found', { status: 404 })
    }) as typeof fetch
  }
}
const publicDns = async (): Promise<string[]> => ['93.184.216.34']

describe('import definitions', () => {
  it('are checked', () => {
    expect(parseImportDef({ name: ' Sales ', source: { kind: 'url', url: 'https://example.com/s.csv' }, cadence: { kind: 'hours', every: 1 } })).toEqual({
      name: 'Sales',
      source: { kind: 'url', url: 'https://example.com/s.csv', format: 'auto', headerName: null },
      cadence: { kind: 'hours', every: 1 }
    })
    expect(() => parseImportDef({ name: '', source: { kind: 'url', url: 'https://x.com' } })).toThrow(/name/)
    expect(() => parseImportDef({ name: 'a', source: { kind: 'url', url: 'ftp://x.com/a.csv' } })).toThrow(/http/)
    expect(() => parseImportDef({ name: 'a', source: { kind: 'url', url: 'https://x.com/a.csv', headerName: 'Cookie' } })).toThrow(/header/)
    expect(() => parseImportDef({ name: 'a', source: { kind: 'file', path: 'relative.csv' } })).toThrow(/Choose a CSV/)
    expect(() => parseImportDef({ name: 'a', source: { kind: 'file', path: '/x/a.docx' } })).toThrow(/Choose a CSV/)
    expect(() => parseImportDef({ name: 'a', source: { kind: 'connector', connector: 'GitHub!', tool: 'x' } })).toThrow(/connector/)
    expect(() => parseImportDef({ name: 'a', source: { kind: 'url', url: 'https://x.com/a.csv' }, cadence: { kind: 'minutes', every: 5 } })).toThrow(/15 minutes/)
    expect(describeSource({ kind: 'connector', connector: 'github', tool: 'list_issues', args: {} })).toBe('from github: list_issues')
  })

  it('work out a download’s format', () => {
    const none = new Uint8Array()
    expect(formatOf('auto', 'https://docs.google.com/spreadsheets/d/e/x/pub?gid=0&single=true&output=csv', 'text/plain', none)).toBe('csv')
    expect(formatOf('auto', 'https://x.com/data', 'application/json; charset=utf-8', none)).toBe('json')
    expect(formatOf('auto', 'https://x.com/a.parquet', null, none)).toBe('parquet')
    expect(formatOf('auto', 'https://x.com/report', null, new TextEncoder().encode('PAR1....'))).toBe('parquet')
    expect(formatOf('auto', 'https://x.com/report', null, new TextEncoder().encode('  [{"a":1}]'))).toBe('json')
    expect(formatOf('json', 'https://x.com/a.csv', 'text/csv', none)).toBe('json')
  })

  it('take the list out of a connector’s answer', () => {
    expect(rowsFromToolResult('{"total": 2, "issues": [{"id": 1}, {"id": 2}]}')).toEqual([{ id: 1 }, { id: 2 }])
    expect(rowsFromToolResult('["a", "b"]')).toEqual([{ value: 'a' }, { value: 'b' }])
    expect(() => rowsFromToolResult('Here are your issues')).toThrow(/JSON/)
    expect(() => rowsFromToolResult('{"ok": true}')).toThrow(/no list/)
  })
})

describe('downloads', () => {
  const dest = (): string => join(dir, `d-${Math.random()}.csv`)

  it('refuse this Mac, the local network and blocked sites, also after a redirect or a lookup', async () => {
    const w = web({
      'https://example.com/a.csv': () => new Response(null, { status: 302, headers: { location: 'http://192.168.1.1/admin.csv' } }),
      'https://example.com/b.csv': () => new Response(CSV)
    })
    await expect(download('http://localhost:8080/a.csv', dest(), { rules: NO_RULES, fetch: w.fetch, resolve: publicDns })).rejects.toThrow(/this Mac or the local network, which imports can’t reach/)
    await expect(download('https://example.com/a.csv', dest(), { rules: NO_RULES, fetch: w.fetch, resolve: publicDns })).rejects.toThrow(/192.168.1.1/)
    await expect(download('https://example.com/b.csv', dest(), { rules: NO_RULES, fetch: w.fetch, resolve: async () => ['10.0.0.5'] })).rejects.toThrow(/leads to this Mac/)
    await expect(download('https://example.com/b.csv', dest(), { rules: { allowedSites: [], blockedSites: ['example.com'] }, teamName: 'Acme', fetch: w.fetch, resolve: publicDns })).rejects.toThrow(/Acme blocks example.com/)
  })

  it('send a key only to the address it was given for, and stop at the size limit', async () => {
    const w = web({
      'https://api.example.com/export': () => new Response(null, { status: 301, headers: { location: 'https://cdn.example.net/file.csv' } }),
      'https://cdn.example.net/file.csv': () => new Response(CSV, { headers: { 'content-type': 'text/csv' } }),
      'https://example.com/big.csv': () => new Response('x'.repeat(5000))
    })
    const d = await download('https://api.example.com/export', dest(), { rules: NO_RULES, header: { name: 'Authorization', value: 'Bearer k' }, fetch: w.fetch, resolve: publicDns })
    expect(d).toMatchObject({ contentType: 'text/csv', bytes: CSV.length, finalUrl: 'https://cdn.example.net/file.csv' })
    expect(w.seen[0]!.headers.Authorization).toBe('Bearer k')
    expect(w.seen[1]!.headers.Authorization).toBeUndefined()
    await expect(download('https://example.com/big.csv', dest(), { rules: NO_RULES, fetch: w.fetch, resolve: publicDns, maxBytes: 1000 })).rejects.toThrow(/bigger than/)
  })
})

describe('imports', () => {
  let store: ImportStore
  let now = Date.parse('2026-10-14T10:00:00')
  let connectorAnswer = '{"issues": [{"number": 1, "title": "Crash", "state": "open"}, {"number": 2, "title": "Typo", "state": "closed"}]}'
  const w = web({
    'https://example.com/sales.csv': () => new Response(CSV, { headers: { 'content-type': 'text/csv' } }),
    'https://example.com/private.json': () => new Response('[{"a": 1}, {"a": 2}]', { headers: { 'content-type': 'application/json' } })
  })
  const secrets: Record<string, string> = {}

  beforeAll(() => {
    const db = new ChatStore(':memory:')
    const deps: ImportDeps = {
      dir: join(dir, 'imports'),
      tempDir: join(dir, 'temp'),
      webRules: () => NO_RULES,
      teamName: () => undefined,
      callConnector: async (id, tool) => {
        if (id !== 'github' || tool !== 'list_issues') throw new Error('no such tool')
        return connectorAnswer
      },
      secret: (id) => secrets[id] ?? null,
      fetch: w.fetch,
      resolve: publicDns,
      now: () => now
    }
    store = new ImportStore(db.database, deps)
  })

  it('bring a web address in as a table, and Data Studio loads it', async () => {
    const id = store.save(null, { name: 'Sales sheet', source: { kind: 'url', url: 'https://example.com/sales.csv' }, cadence: null })
    const run = await store.run(id)
    expect(run).toMatchObject({ rows: 3, error: null, bytes: CSV.length })
    expect(store.get(id)).toMatchObject({ lastRows: 3, lastError: null, versions: 1 })
    const work = join(dir, 'work')
    mkdirSync(work, { recursive: true })
    const engine = await DataEngine.open(work, [`import:${id}`, 'import:00000000-0000-4000-8000-000000000000'], join(dir, 'temp'), (x) => store.latest(x))
    try {
      expect(engine.tables.map((t) => [t.name, t.rows, t.file])).toEqual([['sales_sheet', 3, `import:${id}`]])
      expect(engine.problems).toHaveLength(1)
      const r = await engine.query('SELECT city, sum(sales) AS total FROM sales_sheet GROUP BY city ORDER BY total DESC')
      expect(r.rows).toEqual([['Delhi', 20], ['Pune', 15]])
    } finally {
      engine.close()
    }
  })

  it('need the header’s key, and send it', async () => {
    const id = store.save(null, { name: 'Private', source: { kind: 'url', url: 'https://example.com/private.json', headerName: 'X-Api-Key' }, cadence: null })
    expect((await store.run(id)).error).toMatch(/Add the key for the X-Api-Key header/)
    secrets[id] = 'k-123'
    expect(await store.run(id)).toMatchObject({ rows: 2, error: null })
    expect(w.seen.at(-1)!.headers['X-Api-Key']).toBe('k-123')
    expect(store.get(id)!.hasSecret).toBe(true)
  })

  it('bring in a connector’s list, and a file from elsewhere (Excel too)', async () => {
    const issues = store.save(null, { name: 'Issues', source: { kind: 'connector', connector: 'github', tool: 'list_issues', args: { state: 'all' } }, cadence: null })
    expect(await store.run(issues)).toMatchObject({ rows: 2, error: null })
    connectorAnswer = 'Something went wrong'
    expect((await store.run(issues)).error).toMatch(/JSON/)
    // A failed run keeps the last good version and row count.
    expect(store.get(issues)).toMatchObject({ lastRows: 2, versions: 1 })
    const xlsx = join(dir, 'People.xlsx')
    writeFileSync(xlsx, writeXlsx(['name', 'age'], [['Ada', 36], ['Bo', 41], ['Cy', 29]]))
    const people = store.save(null, { name: 'People', source: { kind: 'file', path: xlsx }, cadence: null })
    expect(await store.run(people)).toMatchObject({ rows: 3, error: null })
    rmSync(xlsx)
    expect((await store.run(people)).error).toMatch(/isn’t there any more/)
  })

  it('keep the last ten versions, and run on their schedule', async () => {
    const id = store.save(null, { name: 'Hourly', source: { kind: 'url', url: 'https://example.com/sales.csv' }, cadence: { kind: 'hours', every: 1 } })
    for (let i = 0; i < 12; i++) {
      now += 1000
      await store.run(id)
    }
    expect(store.versions(id)).toHaveLength(10)
    expect(readdirSync(join(dir, 'imports', id))).toHaveLength(10)
    expect(store.runs(id)).toHaveLength(12)
    // Not due yet; then due once, however long it's been.
    const before = store.runs(id).length
    expect(await store.tick()).toBe(0)
    now += 5 * 3_600_000
    expect(await store.tick()).toBe(1)
    expect(store.runs(id).length).toBe(before + 1)
    expect(await store.tick()).toBe(0)
    store.delete(id)
    expect(store.get(id)).toBeNull()
    expect(store.versions(id)).toEqual([])
  })
})

describe('the data tools in chats', () => {
  it('are added like a connector whose tools only read', () => {
    const setup = withDataTools({ servers: {}, info: { ids: new Set(['github']), readOnly: new Map() }, labels: new Map(), problems: [] }, { type: 'sdk', name: 'data' } as never)
    expect(Object.keys(setup.servers)).toEqual(['data'])
    expect([...setup.info.ids]).toEqual(['github', 'data'])
    expect(setup.info.readOnly.get('mcp__data__run_query')).toBe(true)
    expect(setup.labels.get('mcp__data__list_tables')).toBe('Data: List tables')
  })
})
