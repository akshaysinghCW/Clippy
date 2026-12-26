import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DuckDBInstance } from '@duckdb/node-api'
import { chartFor, dataKind, describeTables, sqlProblem, tableNameFor, toCsv, widgetFor } from '../src/shared/dataStudio'
import { DataEngine } from '../src/main/data/engine'
import { columnIndex, excelDate, readXlsx, writeXlsx, zipFiles } from '../src/main/data/xlsx'

let dir: string
let folder: string
let temp: string

beforeAll(async () => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'clippy-data-')))
  folder = join(dir, 'work')
  temp = join(dir, 'temp')
  mkdirSync(join(folder, 'sub'), { recursive: true })
  writeFileSync(join(folder, 'orders.csv'), 'order_id,customer_id,amount\n1,10,25.5\n2,11,100\n3,10,40\n4,12,5\n5,11,60\n')
  writeFileSync(join(folder, 'customers.csv'), 'customer_id,name\n10,Ada\n11,Bo\n12,Cy\n')
  writeFileSync(join(folder, 'sub', 'events.json'), '[{"kind":"open","n":3},{"kind":"close","n":1}]')
  writeFileSync(join(folder, 'People list.xlsx'), writeXlsx(['name', 'age'], [['Ada', 36], ['Bo', 41]]))
  writeFileSync(join(dir, 'secret.csv'), 'password\nhunter2\n')
  symlinkSync(join(dir, 'secret.csv'), join(folder, 'link.csv'))
  // A Parquet file, made by DuckDB itself.
  const db = await DuckDBInstance.create(':memory:')
  const c = await db.connect()
  await c.run(`COPY (SELECT range AS id, range * 2 AS twice FROM range(1000)) TO '${join(folder, 'numbers.parquet')}' (FORMAT parquet)`)
  c.closeSync()
  db.closeSync()
}, 30_000)

afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('data files and queries', () => {
  it('names tables and checks queries', () => {
    expect(dataKind('a.CSV')).toBe('csv')
    expect(dataKind('a.ndjson')).toBe('json')
    expect(dataKind('a.docx')).toBeNull()
    expect(tableNameFor('Sales 2026.csv', new Set())).toBe('sales_2026')
    expect(tableNameFor('dir/2026.csv', new Set())).toBe('t_2026')
    expect(tableNameFor('orders.csv', new Set(['orders']))).toBe('orders_2')
    expect(tableNameFor('book.xlsx', new Set(), 'Q1 Sales')).toBe('book_q1_sales')
    expect(sqlProblem('SELECT 1;')).toBeNull()
    expect(sqlProblem('-- note\nWITH x AS (SELECT 1) SELECT * FROM x')).toBeNull()
    expect(sqlProblem("SELECT ';'")).toBeNull()
    expect(sqlProblem('SELECT 1; DROP TABLE x')).toMatch(/one query/)
    expect(sqlProblem('COPY orders TO \'x.csv\'')).toMatch(/only reads/)
    expect(sqlProblem('  ')).toMatch(/Write a query/)
  })

  it('loads CSV, JSON, Parquet and Excel files from the folder, and joins them', async () => {
    const e = await DataEngine.open(folder, ['orders.csv', 'customers.csv', 'sub/events.json', 'numbers.parquet', 'People list.xlsx'], temp)
    try {
      expect(e.problems).toEqual([])
      expect(e.tables.map((t) => [t.name, t.rows])).toEqual([['orders', 5], ['customers', 3], ['events', 2], ['numbers', 1000], ['people_list_results', 2]])
      expect(describeTables(e.tables)).toContain('orders (5 rows, from orders.csv): order_id BIGINT, customer_id BIGINT, amount DOUBLE')
      const top = await e.query('SELECT c.name, sum(o.amount) AS total FROM orders o JOIN customers c USING (customer_id) GROUP BY c.name ORDER BY total DESC')
      expect(top.rows).toEqual([['Bo', 160], ['Ada', 65.5], ['Cy', 5]])
      expect(top.columns.map((c) => c.type)).toEqual(['VARCHAR', 'DOUBLE'])
      const people = await e.query('SELECT name, age + 1 AS next FROM people_list_results ORDER BY name')
      expect(people.rows).toEqual([['Ada', 37], ['Bo', 42]])
      const many = await e.query('SELECT * FROM numbers', 100)
      expect(many.rows).toHaveLength(100)
      expect(many.total).toBe(1000)
      expect(chartFor(top, 'bar', 'Totals')).toMatchObject({ spec: { x: 'name', series: [{ key: 'total' }], data: [{ name: 'Bo', total: 160 }, { name: 'Ada', total: 65.5 }, { name: 'Cy', total: 5 }] } })
      expect(widgetFor('number', await e.query('SELECT count(*) AS orders FROM orders'), 'Orders')).toEqual({ result: { kind: 'number', value: 5, label: 'orders', unit: '', note: '' } })
      expect(widgetFor('table', top, 'x')).toMatchObject({ result: { kind: 'table', columns: ['name', 'total'] } })
    } finally {
      e.close()
    }
  }, 30_000)

  it('can only read the loaded tables: no other files, no writing, no network', async () => {
    const e = await DataEngine.open(folder, ['orders.csv', 'link.csv', '../secret.csv', 'notes.docx'], temp)
    try {
      expect(e.tables.map((t) => t.name)).toEqual(['orders'])
      expect(e.problems).toHaveLength(3)
      for (const sql of [
        `SELECT * FROM read_csv('${join(dir, 'secret.csv')}')`,
        `SELECT * FROM '${join(folder, 'customers.csv')}'`,
        `SELECT * FROM 'https://example.com/x.csv'`,
        `SELECT * FROM glob('${folder}/*')`
      ]) {
        await expect(e.query(sql)).rejects.toThrow(/disabled|Permission/)
      }
      await expect(e.query(`COPY orders TO '${join(folder, 'out.csv')}'`)).rejects.toThrow(/only reads/)
      await expect(e.query('SELECT 1; INSTALL httpfs')).rejects.toThrow(/one query/)
    } finally {
      e.close()
    }
    expect(() => readFileSync(join(folder, 'out.csv'))).toThrow()
  }, 30_000)

  it('stops a query that runs too long', async () => {
    const e = await DataEngine.open(folder, [], temp)
    try {
      await expect(e.query('SELECT count(*) FROM range(100000000000) WHERE range % 7 = 3', 10, 300)).rejects.toThrow(/longer than 0 seconds|stopped/)
      expect((await e.query('SELECT 42 AS ok')).rows).toEqual([[42]])
    } finally {
      e.close()
    }
  }, 30_000)
})

describe('Excel files', () => {
  it('read shared strings, inline strings, booleans, gaps and dates', () => {
    const x = (s: string): Buffer => Buffer.from(s)
    const file = zipFiles([
      { name: 'xl/workbook.xml', data: x('<workbook><sheets><sheet name="Data &amp; more" sheetId="1" r:id="rId1"/></sheets></workbook>') },
      { name: 'xl/_rels/workbook.xml.rels', data: x('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>') },
      { name: 'xl/sharedStrings.xml', data: x('<sst><si><t>Name</t></si><si><r><t>Wh</t></r><r><t>en</t></r></si><si><t>A &lt;b&gt;</t></si></sst>') },
      { name: 'xl/styles.xml', data: x('<styleSheet><numFmts><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/></cellXfs></styleSheet>') },
      {
        name: 'xl/worksheets/sheet1.xml',
        data: x(
          '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>' +
            '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" t="b"><v>1</v></c><c r="C2" s="1"><v>46309</v></c></row>' +
            '<row r="3"><c r="A3" t="inlineStr"><is><t>Cy</t></is></c><c r="C3" s="2"><v>46310.5</v></c></row></sheetData></worksheet>'
        )
      }
    ])
    expect(readXlsx(file)).toEqual([
      {
        name: 'Data & more',
        rows: [
          ['Name', '', 'When'],
          ['A <b>', 'true', '2026-10-14'],
          ['Cy', '', '2026-10-15 12:00:00']
        ]
      }
    ])
    expect(columnIndex('AB12')).toBe(27)
    expect(excelDate(45658)).toBe('2025-01-01')
  })

  it('are written so they read back the same', () => {
    const buf = writeXlsx(['name', 'n', 'ok'], [['Ada & "Bo" <x>', 1.5, true], [null, 2, false]])
    expect(readXlsx(buf)).toEqual([{ name: 'Results', rows: [['name', 'n', 'ok'], ['Ada & "Bo" <x>', '1.5', 'true'], ['', '2', 'false']] }])
    expect(toCsv(['a', 'b'], [['x,y', null], [' pad', 'q"t']])).toBe('a,b\r\n"x,y",\r\n" pad","q""t"\r\n')
  })
})

describe('saved queries', () => {
  it('are kept per folder, can be on Today, and keep their latest result', async () => {
    const { ChatStore } = await import('../src/main/chatStore')
    const { QueryStore } = await import('../src/main/data/queryStore')
    const { pageItems, parseLayout } = await import('../src/shared/widgets')
    const store = new QueryStore(new ChatStore(':memory:').database)
    const q = store.save(null, '/work', 'Top customers', 'SELECT 1', ['orders.csv', 'orders.csv', 'customers.csv'])
    expect(q).toMatchObject({ name: 'Top customers', files: ['orders.csv', 'customers.csv'], widget: null })
    expect(() => store.save(null, '/work', 'Bad', 'DELETE FROM orders', [])).toThrow(/only reads/)
    expect(() => store.save(null, '/work', ' ', 'SELECT 1', [])).toThrow(/name/)
    expect(store.list('/elsewhere')).toEqual([])
    store.setWidget(q.id, 'table')
    store.setResult(q.id, { kind: 'table', columns: ['a'], rows: [[1]] }, null, 5)
    expect(store.get(q.id)).toMatchObject({ widget: 'table', lastResult: { kind: 'table' }, lastRunAt: 5, lastError: null })
    // On the Today page: kept in the layout while it's a widget, added at the end if missing.
    const layout = parseLayout([{ key: `query:${q.id}`, wide: true }, { key: 'query:nonsense' }])
    expect(layout).toEqual([{ key: `query:${q.id}`, wide: true }])
    expect(pageItems([], [], [q.id])).toEqual([{ key: `query:${q.id}`, wide: false }])
    expect(pageItems(layout, [], [])).toEqual([])
    store.delete(q.id)
    expect(store.get(q.id)).toBeNull()
  })
})
