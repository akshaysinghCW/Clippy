// Your agent profiles (Stage 21), in the chat database. Kept free of Electron
// so it can be tested with an in-memory database.

import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { VersionStore } from '../versions'
import { parseProfileDef, type ProfileDef, type ProfileTestRun } from '@shared/profiles'

export interface StoredProfile {
  id: string
  def: ProfileDef
  lastRun: ProfileTestRun | null
  updatedAt: number
}

export class ProfileStore {
  constructor(private readonly db: DatabaseSync) {}

  list(): StoredProfile[] {
    const rows = this.db.prepare('SELECT id, data, last_run, updated_at FROM profiles').all() as {
      id: string
      data: string
      last_run: string | null
      updated_at: number
    }[]
    const out: StoredProfile[] = []
    for (const r of rows) {
      try {
        out.push({ id: r.id, def: parseProfileDef(JSON.parse(r.data)), lastRun: r.last_run ? (JSON.parse(r.last_run) as ProfileTestRun) : null, updatedAt: r.updated_at })
      } catch {
        // A profile that no longer reads is left out.
      }
    }
    return out.sort((a, b) => a.def.name.localeCompare(b.def.name))
  }

  get(id: string): StoredProfile | null {
    return this.list().find((p) => p.id === id) ?? null
  }

  /** Add (no id) or change a profile. Changing it clears the last test run, which was for the old version. */
  save(id: string | null, raw: unknown, now = Date.now()): StoredProfile {
    const def = parseProfileDef(raw)
    const key = id ?? randomUUID()
    const old = id ? this.get(id) : null
    if (id && !old) throw new Error('That profile doesn’t exist any more.')
    const sameTests = old && JSON.stringify(old.def) === JSON.stringify(def)
    this.db
      .prepare(
        'INSERT INTO profiles (id, data, last_run, updated_at) VALUES (?, ?, NULL, ?) ' +
          'ON CONFLICT (id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at' +
          (sameTests ? '' : ', last_run = NULL')
      )
      .run(key, JSON.stringify(def), now)
    new VersionStore(this.db).record('profile', key, def, now)
    return this.get(key)!
  }

  setLastRun(id: string, run: ProfileTestRun): void {
    this.db.prepare('UPDATE profiles SET last_run = ? WHERE id = ?').run(JSON.stringify(run), id)
  }

  /** Delete it; chats and tasks that used it go back to the default. */
  delete(id: string): void {
    const ref = `mine:${id}`
    this.db.prepare('DELETE FROM profiles WHERE id = ?').run(id)
    new VersionStore(this.db).remove('profile', id)
    new VersionStore(this.db).removeExperiments(`mine:${id}`)
    this.db.prepare('UPDATE chats SET profile_ref = NULL WHERE profile_ref = ?').run(ref)
    this.db.prepare('UPDATE tasks SET profile_ref = NULL WHERE profile_ref = ?').run(ref)
  }
}
