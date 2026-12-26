// Daily backups of the chat database (Stage 31): SQLite's online backup, the
// last seven kept, and restoring one (checked first). Kept free of Electron
// so it can be tested.

import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'

export interface BackupInfo {
  name: string
  at: number
  size: number
}

const NAME = /^chats-(\d{4}-\d{2}-\d{2})(?:-(\d+))?\.sqlite$/
export const KEEP_BACKUPS = 7
export const BACKUP_EVERY_MS = 24 * 60 * 60 * 1000

/** Backups in `dir`, newest first. */
export function listBackups(dir: string): BackupInfo[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((n) => NAME.test(n))
    .map((name) => {
      const st = statSync(join(dir, name))
      return { name, at: st.mtimeMs, size: st.size }
    })
    .sort((a, b) => b.at - a.at)
}

function dayName(now: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return `chats-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`
}

/** Back the database up if the newest backup is older than a day; keep the last seven. Resolves with the new backup, or null. */
export async function backupIfDue(db: DatabaseSync, dir: string, now = new Date(), every = BACKUP_EVERY_MS): Promise<BackupInfo | null> {
  const newest = listBackups(dir)[0]
  if (newest && now.getTime() - newest.at < every) return null
  mkdirSync(dir, { recursive: true })
  let name = `${dayName(now)}.sqlite`
  for (let i = 2; existsSync(join(dir, name)); i++) name = `${dayName(now)}-${i}.sqlite`
  const tmp = join(dir, `.${name}.part`)
  rmSync(tmp, { force: true })
  await backup(db, tmp)
  renameSync(tmp, join(dir, name))
  for (const old of listBackups(dir).slice(KEEP_BACKUPS)) rmSync(join(dir, old.name), { force: true })
  return listBackups(dir).find((b) => b.name === name) ?? null
}

/** Whether a database file opens and passes SQLite's quick check. Null if fine, otherwise why not. */
export function databaseProblem(path: string): string | null {
  if (!existsSync(path)) return null
  let db: DatabaseSync | null = null
  try {
    db = new DatabaseSync(path, { readOnly: true })
    const row = db.prepare('PRAGMA quick_check').get() as Record<string, unknown> | undefined
    const result = row ? String(Object.values(row)[0]) : 'no answer'
    return result === 'ok' ? null : `SQLite's check found a problem: ${result.slice(0, 200)}`
  } catch (err) {
    return (err as Error).message
  } finally {
    db?.close()
  }
}

/**
 * Put a backup in place of the database (the database must be closed). The
 * backup is checked first; the damaged file is kept beside it, renamed.
 */
export function restoreBackup(dir: string, name: string, dbPath: string, now = Date.now()): void {
  if (!NAME.test(name)) throw new Error('That isn’t one of the backups.')
  const src = join(dir, name)
  if (!existsSync(src)) throw new Error('That backup isn’t there any more.')
  const problem = databaseProblem(src)
  if (problem) throw new Error(`That backup is damaged too: ${problem}`)
  if (existsSync(dbPath)) renameSync(dbPath, `${dbPath}.replaced-${now}`)
  for (const extra of ['-wal', '-shm']) rmSync(`${dbPath}${extra}`, { force: true })
  copyFileSync(src, dbPath)
}
