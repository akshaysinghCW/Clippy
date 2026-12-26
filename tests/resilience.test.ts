import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { backupIfDue, databaseProblem, KEEP_BACKUPS, listBackups, restoreBackup } from '../src/main/backups'
import { dataFolderProblem, supabaseProblem } from '../src/main/startupChecks'
import { Connectivity } from '../src/main/connectivity'

const base = mkdtempSync(join(tmpdir(), 'clippy-resilience-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))

function makeDb(path: string, value: string): DatabaseSync {
  const db = new DatabaseSync(path)
  db.exec('CREATE TABLE IF NOT EXISTS t (v TEXT); DELETE FROM t;')
  db.prepare('INSERT INTO t VALUES (?)').run(value)
  return db
}

describe('backups', () => {
  it('backs up once a day, keeps seven, and restores one after checking it', async () => {
    const dir = join(base, 'backups')
    const dbPath = join(base, 'chats.sqlite')
    const db = makeDb(dbPath, 'first')
    const day = (n: number) => new Date(2026, 9, n, 12)
    expect((await backupIfDue(db, dir, day(1)))?.name).toBe('chats-2026-10-01.sqlite')
    // Same day: not due.
    expect(await backupIfDue(db, dir, day(1))).toBeNull()
    for (let n = 2; n <= 10; n++) {
      // Make the newest backup look a day old, so the next one is due.
      for (const b of listBackups(dir)) utimesSync(join(dir, b.name), day(n - 1), day(n - 1))
      await backupIfDue(db, dir, day(n))
    }
    expect(listBackups(dir)).toHaveLength(KEEP_BACKUPS)
    expect(readdirSync(dir).some((n) => n.endsWith('.part'))).toBe(false)
    const newest = listBackups(dir)[0]!
    expect(databaseProblem(join(dir, newest.name))).toBeNull()

    db.prepare('UPDATE t SET v = ?').run('changed')
    db.close()
    restoreBackup(dir, newest.name, dbPath, 123)
    const back = new DatabaseSync(dbPath)
    expect((back.prepare('SELECT v FROM t').get() as { v: string }).v).toBe('first')
    back.close()
    expect(existsSync(`${dbPath}.replaced-123`)).toBe(true)
    expect(() => restoreBackup(dir, '../../etc/passwd', dbPath)).toThrow(/isn’t one of the backups/)
  })

  it('tells a damaged database, and refuses to restore a damaged backup', () => {
    const bad = join(base, 'bad.sqlite')
    writeFileSync(bad, Buffer.concat([Buffer.from('SQLite format 3\0'), Buffer.alloc(4096, 7)]))
    expect(databaseProblem(bad)).toBeTruthy()
    expect(databaseProblem(join(base, 'missing.sqlite'))).toBeNull()
    const dir = join(base, 'bad-backups')
    mkdirSync(dir)
    writeFileSync(join(dir, 'chats-2026-10-01.sqlite'), 'not a database at all, really')
    expect(() => restoreBackup(dir, 'chats-2026-10-01.sqlite', join(base, 'x.sqlite'))).toThrow(/damaged too/)
  })
})

describe('startup checks', () => {
  it('finds a data folder that can’t be written', () => {
    expect(dataFolderProblem(join(base, 'ok-data'))).toBeNull()
    const locked = join(base, 'locked')
    mkdirSync(locked)
    chmodSync(locked, 0o500)
    try {
      expect(dataFolderProblem(locked)).toMatchObject({ kind: 'data-folder', path: locked })
    } finally {
      chmodSync(locked, 0o700)
    }
  })

  it('finds Supabase settings that can’t be used, and refuses secret keys', () => {
    expect(supabaseProblem(undefined, undefined)).toBeNull()
    expect(supabaseProblem('https://x.supabase.co', 'sb_publishable_abcdefghijklmnop')).toBeNull()
    expect(supabaseProblem('https://x.supabase.co', 'sb_secret_abcdefghijklmnop')).toEqual({ kind: 'supabase-secret' })
    const jwt = (role: string) => `x.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.y`
    expect(supabaseProblem('https://x.supabase.co', jwt('service_role'))).toEqual({ kind: 'supabase-secret' })
    expect(supabaseProblem('https://x.supabase.co', jwt('anon'))).toBeNull()
    expect(supabaseProblem('http://x.supabase.co', 'sb_publishable_abcdefghijklmnop')).toMatchObject({ kind: 'supabase-invalid' })
    expect(supabaseProblem('https://x.supabase.co', '')).toMatchObject({ kind: 'supabase-invalid', message: expect.stringMatching(/ANON_KEY is missing/) })
  })
})

describe('connectivity', () => {
  it('reports going offline and coming back, once each', async () => {
    vi.useFakeTimers()
    let up = true
    const changes: boolean[] = []
    const c = new Connectivity(async () => up, (s) => changes.push(s.online), () => 5)
    await c.check()
    up = false
    await c.check()
    await c.check()
    up = true
    await c.check()
    expect(changes).toEqual([false, true])
    expect(c.current).toEqual({ online: true, since: 5 })
    // A failing check counts as offline.
    const d = new Connectivity(async () => { throw new Error('dns') }, (s) => changes.push(s.online))
    await d.check()
    expect(d.current.online).toBe(false)
    c.stop()
    d.stop()
    vi.useRealTimers()
  })
})

describe('the configuration-error screen’s words', async () => {
  const { canContinue, explainProblem } = await import('../src/shared/startup')
  it('explains each problem with steps, and only Supabase problems can be skipped', () => {
    const db = { kind: 'database' as const, path: '/d/chats.sqlite', message: 'malformed' }
    expect(explainProblem(db).title).toMatch(/damaged/)
    expect(explainProblem({ kind: 'supabase-secret' }).fix.join(' ')).toMatch(/rotate the secret key/)
    expect(explainProblem({ kind: 'data-folder', path: '/d', message: 'EACCES' }).detail).toContain('/d')
    expect(canContinue([{ kind: 'supabase-secret' }])).toBe(true)
    expect(canContinue([{ kind: 'supabase-secret' }, db])).toBe(false)
  })
})
