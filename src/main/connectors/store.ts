// The connectors on this Mac (Stage 15): definitions in connectors.json, and
// their secrets (environment values, API keys, OAuth tokens) in a separate
// file encrypted with the Keychain. Kept free of Electron so it can be tested.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { validateConnector, type ConnectorDef, type ConnectorTool } from '@shared/connectors'
import type { EncryptedSessionStore } from '../backend/sessionStore'

export interface StoredConnector {
  def: ConnectorDef
  enabled: boolean
  /** For a local connector: the exact command line you accepted (it's only started if it still matches). */
  acceptedCommand: string | null
  tools: ConnectorTool[]
  toolsCheckedAt: number | null
  /** Added from a team's published connector. */
  fromTeam: { teamId: string } | null
  /** The team changed what this connector runs or where it connects; off until you review it. */
  teamChanged: boolean
}

/** The accepted-command fingerprint for a local definition. */
export function commandKey(def: ConnectorDef): string {
  return JSON.stringify([def.command ?? '', def.args ?? []])
}

export class ConnectorStore {
  constructor(
    private readonly path: string,
    readonly secrets: EncryptedSessionStore
  ) {}

  list(): StoredConnector[] {
    try {
      const raw = JSON.parse(readFileSync(this.path, 'utf8')) as { connectors?: unknown[] }
      const out: StoredConnector[] = []
      for (const r of raw.connectors ?? []) {
        try {
          const c = r as Partial<StoredConnector>
          out.push({
            def: validateConnector(c.def),
            enabled: c.enabled === true,
            acceptedCommand: typeof c.acceptedCommand === 'string' ? c.acceptedCommand : null,
            tools: Array.isArray(c.tools) ? (c.tools as ConnectorTool[]).slice(0, 500) : [],
            toolsCheckedAt: typeof c.toolsCheckedAt === 'number' ? c.toolsCheckedAt : null,
            fromTeam: c.fromTeam && typeof c.fromTeam.teamId === 'string' ? { teamId: c.fromTeam.teamId } : null,
            teamChanged: c.teamChanged === true
          })
        } catch {
          // A broken entry is skipped rather than breaking the list.
        }
      }
      return out
    } catch {
      return []
    }
  }

  private write(list: StoredConnector[]): void {
    mkdirSync(dirname(this.path), { recursive: true })
    const tmp = `${this.path}.tmp`
    writeFileSync(tmp, JSON.stringify({ connectors: list }, null, 2), { mode: 0o600 })
    renameSync(tmp, this.path)
  }

  get(id: string): StoredConnector | null {
    return this.list().find((c) => c.def.id === id) ?? null
  }

  /** Add or replace a connector. A changed local command needs accepting again; a changed definition needs testing again. */
  save(def: ConnectorDef, opts: { fromTeam?: { teamId: string } | null } = {}): StoredConnector {
    const list = this.list()
    const i = list.findIndex((c) => c.def.id === def.id)
    const old = i >= 0 ? list[i]! : null
    const sameTarget = old !== null && JSON.stringify(old.def) === JSON.stringify(def)
    const next: StoredConnector = {
      def,
      enabled: old?.enabled ?? false,
      acceptedCommand: old && old.acceptedCommand === commandKey(def) ? old.acceptedCommand : null,
      tools: sameTarget ? old.tools : [],
      toolsCheckedAt: sameTarget ? old.toolsCheckedAt : null,
      fromTeam: opts.fromTeam !== undefined ? opts.fromTeam : (old?.fromTeam ?? null),
      teamChanged: false
    }
    if (i >= 0) list[i] = next
    else list.push(next)
    this.write(list)
    return next
  }

  update(id: string, change: Partial<Omit<StoredConnector, 'def'>>): void {
    const list = this.list()
    const c = list.find((x) => x.def.id === id)
    if (!c) throw new Error('That connector isn’t set up.')
    Object.assign(c, change)
    this.write(list)
  }

  /** Remove a connector and all its secrets. */
  remove(id: string): void {
    // Collect the secret keys while the definition (with its variable names) is still here.
    const keys = [...this.secretKeys(id)]
    this.write(this.list().filter((c) => c.def.id !== id))
    for (const key of keys) this.secrets.removeItem(key)
  }

  // Secrets: "<id>/env/<NAME>", "<id>/header", "<id>/oauth/…"

  private *secretKeys(id: string): Generator<string> {
    const c = this.get(id)
    for (const n of c?.def.envNames ?? []) yield `${id}/env/${n}`
    yield `${id}/header`
    for (const k of ['tokens', 'client', 'verifier', 'state']) yield `${id}/oauth/${k}`
  }

  setSecret(key: string, value: string | null): void {
    if (value === null || value === '') this.secrets.removeItem(key)
    else this.secrets.setItem(key, value)
  }

  getSecret(key: string): string | null {
    return this.secrets.getItem(key)
  }

  /** Environment values for a local connector; missing ones are listed in `missing`. */
  envFor(def: ConnectorDef): { env: Record<string, string>; missing: string[] } {
    const env: Record<string, string> = {}
    const missing: string[] = []
    for (const n of def.envNames ?? []) {
      const v = this.getSecret(`${def.id}/env/${n}`)
      if (v) env[n] = v
      else missing.push(n)
    }
    return { env, missing }
  }
}
