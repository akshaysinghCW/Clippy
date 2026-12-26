// Versions of profiles and workflows (Stage 36): every save that changes one
// makes a new version; experiments' results; and, for the team's profiles
// and workflows, the version you use. Kept free of Electron so it can be
// tested with an in-memory database.

import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Experiment, VersionInfo } from '@shared/experiments'

export type VersionedKind = 'profile' | 'workflow'

const TABLE: Record<VersionedKind, string> = { profile: 'profile_versions', workflow: 'workflow_versions' }

export class VersionStore {
  constructor(private readonly db: DatabaseSync) {}

  /** Record a save: a new version if it differs from the latest. Returns the latest version number. */
  record(kind: VersionedKind, id: string, def: unknown, now = Date.now()): number {
    const data = JSON.stringify(def)
    const last = this.db.prepare(`SELECT version, data FROM ${TABLE[kind]} WHERE id = ? ORDER BY version DESC LIMIT 1`).get(id) as { version: number; data: string } | undefined
    if (last && last.data === data) return last.version
    const version = (last?.version ?? 0) + 1
    this.db.prepare(`INSERT INTO ${TABLE[kind]} (id, version, data, saved_at) VALUES (?, ?, ?, ?)`).run(id, version, data, now)
    return version
  }

  list(kind: VersionedKind, id: string): VersionInfo[] {
    return (this.db.prepare(`SELECT version, saved_at FROM ${TABLE[kind]} WHERE id = ? ORDER BY version DESC`).all(id) as { version: number; saved_at: number }[]).map((r) => ({
      version: r.version,
      savedAt: r.saved_at
    }))
  }

  latest(kind: VersionedKind, id: string): number {
    const r = this.db.prepare(`SELECT MAX(version) AS v FROM ${TABLE[kind]} WHERE id = ?`).get(id) as { v: number | null }
    return r.v ?? 0
  }

  get(kind: VersionedKind, id: string, version: number): unknown {
    const r = this.db.prepare(`SELECT data FROM ${TABLE[kind]} WHERE id = ? AND version = ?`).get(id, version) as { data: string } | undefined
    return r ? (JSON.parse(r.data) as unknown) : null
  }

  remove(kind: VersionedKind, id: string): void {
    this.db.prepare(`DELETE FROM ${TABLE[kind]} WHERE id = ?`).run(id)
  }

  // ——— Experiments ———

  /** Keep an experiment (the last 30 for each profile or workflow are kept). */
  addExperiment(e: Omit<Experiment, 'id'>): Experiment {
    const full = { ...e, id: randomUUID() }
    this.db.prepare('INSERT INTO experiments (id, target, data, at) VALUES (?, ?, ?, ?)').run(full.id, full.target, JSON.stringify(full), full.at)
    this.db
      .prepare('DELETE FROM experiments WHERE target = ? AND id NOT IN (SELECT id FROM experiments WHERE target = ? ORDER BY at DESC LIMIT 30)')
      .run(full.target, full.target)
    return full
  }

  experiments(target: string): Experiment[] {
    return (this.db.prepare('SELECT data FROM experiments WHERE target = ? ORDER BY at DESC').all(target) as { data: string }[]).map((r) => JSON.parse(r.data) as Experiment)
  }

  removeExperiment(id: string): void {
    this.db.prepare('DELETE FROM experiments WHERE id = ?').run(id)
  }

  removeExperiments(target: string): void {
    this.db.prepare('DELETE FROM experiments WHERE target = ?').run(target)
  }

  // ——— The team's versions you use ———

  pin(kind: VersionedKind, itemId: string): { version: number; def: unknown; followLatest: boolean } | null {
    const r = this.db.prepare('SELECT version, data, follow_latest FROM team_pins WHERE kind = ? AND item_id = ?').get(kind, itemId) as
      | { version: number; data: string; follow_latest: number }
      | undefined
    return r ? { version: r.version, def: JSON.parse(r.data) as unknown, followLatest: r.follow_latest === 1 } : null
  }

  setPin(kind: VersionedKind, itemId: string, version: number, def: unknown, followLatest: boolean): void {
    this.db
      .prepare(
        'INSERT INTO team_pins (kind, item_id, version, data, follow_latest) VALUES (?, ?, ?, ?, ?) ' +
          'ON CONFLICT (kind, item_id) DO UPDATE SET version = excluded.version, data = excluded.data, follow_latest = excluded.follow_latest'
      )
      .run(kind, itemId, version, JSON.stringify(def), followLatest ? 1 : 0)
  }
}
