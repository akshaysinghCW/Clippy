// Your workflows (Stage 35), in the chat database. Kept free of Electron so it
// can be tested with an in-memory database.

import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { VersionStore } from '../versions'
import { parseWorkflowDef, type WorkflowDef } from '@shared/workflows'

export interface StoredWorkflow {
  id: string
  def: WorkflowDef
  updatedAt: number
}

export class WorkflowStore {
  constructor(private readonly db: DatabaseSync) {}

  list(): StoredWorkflow[] {
    const rows = this.db.prepare('SELECT id, data, updated_at FROM workflows').all() as { id: string; data: string; updated_at: number }[]
    const out: StoredWorkflow[] = []
    for (const r of rows) {
      try {
        out.push({ id: r.id, def: parseWorkflowDef(JSON.parse(r.data)), updatedAt: r.updated_at })
      } catch {
        // A workflow that no longer reads is left out.
      }
    }
    return out.sort((a, b) => a.def.name.localeCompare(b.def.name))
  }

  get(id: string): StoredWorkflow | null {
    return this.list().find((w) => w.id === id) ?? null
  }

  /** Add (no id) or change a workflow. */
  save(id: string | null, raw: unknown, now = Date.now()): StoredWorkflow {
    const def = parseWorkflowDef(raw)
    if (id && !this.get(id)) throw new Error('That workflow doesn’t exist any more.')
    const key = id ?? randomUUID()
    this.db
      .prepare('INSERT INTO workflows (id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at')
      .run(key, JSON.stringify(def), now)
    new VersionStore(this.db).record('workflow', key, def, now)
    return this.get(key)!
  }

  /** Delete it; tasks that ran it are left without one (they say so when they run). */
  delete(id: string): void {
    this.db.prepare('DELETE FROM workflows WHERE id = ?').run(id)
    new VersionStore(this.db).remove('workflow', id)
    new VersionStore(this.db).removeExperiments(`workflow:mine:${id}`)
  }
}
