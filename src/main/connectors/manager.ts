// Connectors on this Mac (Stage 15): adding, testing, signing in, switching
// on, team publishing, and preparing them for each run. Electron is kept out
// (the browser, confirmations and team access are passed in).

import { auth } from '@modelcontextprotocol/sdk/client/auth.js'
import {
  definitionChanged,
  describeCommand,
  RESERVED_IDS,
  validateConnector,
  wrappedCommand,
  type ConnectorDef
} from '@shared/connectors'
import { blockedHost, type Guardrails } from '@shared/guardrails'
import type { ConnectorInfo, ConnectorSecrets, TeamConnectorInfo, TeamSummary } from '@shared/types'
import type { ConnectorSetup } from '../agent/session'
import { LoopbackCallback } from '../backend/loopback'
import type { TeamData } from '../backend/teamData'
import { CONNECTOR_CALLBACK_PATH, CONNECTOR_CALLBACK_PORT, ConnectorOAuthProvider } from './oauth'
import { callConnectorTool, listConnectorTools } from './probe'
import { commandKey, type ConnectorStore, type StoredConnector } from './store'

/** How long an OAuth sign-in may take in the browser. */
const SIGN_IN_WINDOW_MS = 15 * 60 * 1000

export interface ConnectorDeps {
  store: ConnectorStore
  version: string
  /** PATH for local connectors (so npx, uvx and similar are found). */
  path: () => string | undefined
  openExternal: (url: string) => Promise<void>
  confirm: (message: string, detail: string, action: string) => Promise<boolean>
  onChange: () => void
  guardrails: () => Guardrails | null
  team: () => TeamSummary | null
  teamData: () => TeamData | null
}

export class ConnectorManager {
  private teamRows: { def: ConnectorDef; updatedAt: string }[] = []
  private pendingSignIn: { id: string; since: number } | null = null
  private readonly callback = new LoopbackCallback((url) => void this.finishSignIn(url), CONNECTOR_CALLBACK_PORT, CONNECTOR_CALLBACK_PATH)

  constructor(private readonly deps: ConnectorDeps) {}

  private get store(): ConnectorStore {
    return this.deps.store
  }

  private provider(id: string, interactive: boolean): ConnectorOAuthProvider {
    return new ConnectorOAuthProvider(id, this.store, this.deps.openExternal, interactive)
  }

  /** Why the team's rules stop a connector, if they do. */
  private teamBlock(def: ConnectorDef): string | null {
    const g = this.deps.guardrails()
    if (!g) return null
    if (g.blockedTools.includes('Connectors')) return 'Your team has turned connectors off.'
    if (def.kind === 'remote' && def.url) {
      const hit = blockedHost(new URL(def.url).hostname, g.blockedHosts)
      if (hit) return `Your team blocks ${hit}.`
    }
    return null
  }

  info(): ConnectorInfo[] {
    return this.store.list().map((c) => {
      const def = c.def
      const oauth = def.kind === 'remote' && def.auth === 'oauth' ? this.provider(def.id, false) : null
      return {
        def,
        enabled: c.enabled,
        command: def.kind === 'local' ? describeCommand(def) : null,
        needsAccept: def.kind === 'local' && c.acceptedCommand !== commandKey(def),
        missingEnv: def.kind === 'local' ? this.store.envFor(def).missing : [],
        hasKey: def.kind === 'remote' && def.auth === 'header' ? Boolean(this.store.getSecret(`${def.id}/header`)) : false,
        signedIn: Boolean(oauth?.tokens()?.access_token),
        signingIn: this.pendingSignIn?.id === def.id && Date.now() - this.pendingSignIn.since < SIGN_IN_WINDOW_MS,
        tools: c.tools,
        toolsCheckedAt: c.toolsCheckedAt,
        fromTeam: c.fromTeam !== null,
        teamChanged: c.teamChanged,
        blockedByTeam: this.teamBlock(def)
      }
    })
  }

  teamInfo(): TeamConnectorInfo[] {
    const team = this.deps.team()
    const local = this.store.list()
    return this.teamRows.map((r) => ({
      def: r.def,
      updatedAt: r.updatedAt,
      added: local.some((c) => c.def.id === r.def.id && c.fromTeam?.teamId === team?.id)
    }))
  }

  /** Reload the team's published connectors, and flag local copies the team has changed. */
  async refreshTeam(): Promise<void> {
    const team = this.deps.team()
    const td = this.deps.teamData()
    if (!team || !td) {
      this.teamRows = []
      return
    }
    this.teamRows = await td.teamConnectors(team.id)
    for (const c of this.store.list()) {
      if (c.fromTeam?.teamId !== team.id) continue
      const row = this.teamRows.find((r) => r.def.id === c.def.id)
      if (row && definitionChanged(c.def, row.def) && !c.teamChanged) this.store.update(c.def.id, { teamChanged: true, enabled: false })
    }
  }

  /** Ask before a local command runs for the first time (or after it changed). */
  private async acceptCommand(def: ConnectorDef, fromTeam: string | null): Promise<boolean> {
    return this.deps.confirm(
      `Run “${def.name}” on your Mac?`,
      `${fromTeam ? `Your team (${fromTeam}) published this connector. ` : ''}It starts this program whenever the agent runs, with your ` +
        `permissions and outside the sandbox:\n\n${describeCommand(def)}\n\nOnly accept programs you trust.`,
      'Accept and save'
    )
  }

  async save(raw: unknown, secrets: ConnectorSecrets): Promise<void> {
    const def = validateConnector(raw)
    if (RESERVED_IDS.has(def.id)) throw new Error(`“${def.id}” is the name of Clippy’s own tools; give the connector another name.`)
    const old = this.store.get(def.id)
    if (old?.fromTeam && definitionChanged(old.def, def)) throw new Error('This connector comes from your team. Ask an owner or admin to change it, or remove it and add your own.')
    let accepted = old?.acceptedCommand === commandKey(def)
    if (def.kind === 'local' && !accepted) {
      if (!(await this.acceptCommand(def, null))) return
      accepted = true
    }
    this.store.save(def)
    if (def.kind === 'local') this.store.update(def.id, { acceptedCommand: commandKey(def) })
    for (const [name, value] of Object.entries(secrets.env ?? {})) {
      if (value && (def.envNames ?? []).includes(name)) this.store.setSecret(`${def.id}/env/${name}`, value)
    }
    if (def.kind === 'remote' && def.auth === 'header' && secrets.headerValue) this.store.setSecret(`${def.id}/header`, secrets.headerValue)
    this.deps.onChange()
  }

  /** Headers for a remote connector (API key, or a fresh OAuth token), or a reason it can't connect. */
  private async headers(def: ConnectorDef, interactive: boolean): Promise<{ headers: Record<string, string> } | { problem: string }> {
    if (def.auth === 'header') {
      const key = this.store.getSecret(`${def.id}/header`)
      return key ? { headers: { [def.headerName ?? 'Authorization']: key } } : { problem: `“${def.name}” has no key saved.` }
    }
    if (def.auth === 'oauth') {
      const p = this.provider(def.id, interactive)
      if (!p.tokens()?.access_token) return { problem: `Sign in to “${def.name}” first (Connectors → Sign in).` }
      if (p.tokensExpired()) {
        try {
          if ((await auth(p, { serverUrl: def.url! })) !== 'AUTHORIZED') return { problem: `Sign in to “${def.name}” again.` }
        } catch (err) {
          return { problem: `“${def.name}”: ${(err as Error).message}` }
        }
      }
      const token = p.tokens()?.access_token
      return token ? { headers: { Authorization: `Bearer ${token}` } } : { problem: `Sign in to “${def.name}” again.` }
    }
    return { headers: {} }
  }

  async test(id: string): Promise<void> {
    const c = this.mustGet(id)
    const block = this.teamBlock(c.def)
    if (block) throw new Error(block)
    if (c.def.kind === 'local') {
      if (c.acceptedCommand !== commandKey(c.def)) throw new Error('Accept the connector’s command first (Edit, then Save).')
      const { env, missing } = this.store.envFor(c.def)
      if (missing.length) throw new Error(`Add ${missing.join(', ')} first.`)
      const tools = await listConnectorTools(c.def, { env, path: this.deps.path(), version: this.deps.version })
      this.store.update(id, { tools, toolsCheckedAt: Date.now() })
    } else {
      const h = await this.headers(c.def, true)
      if ('problem' in h) throw new Error(h.problem)
      const tools = await listConnectorTools(c.def, { headers: h.headers, version: this.deps.version })
      this.store.update(id, { tools, toolsCheckedAt: Date.now() })
    }
    this.deps.onChange()
  }

  /**
   * Run one of a connector's tools for a watcher (Stage 33). Only tools the
   * connector marks as read-only (as of its last test), and only while it's
   * on and allowed, so a watcher can never change anything.
   */
  async callReadOnly(id: string, tool: string, args: Record<string, unknown>): Promise<string> {
    const c = this.mustGet(id)
    if (!c.enabled) throw new Error(`“${c.def.name}” is switched off in Connectors.`)
    if (RESERVED_IDS.has(c.def.id)) throw new Error('That connector can\u2019t be used.')
    if (this.deps.guardrails()?.blockedTools.includes('Connectors')) throw new Error('Your team has turned connectors off.')
    const block = this.teamBlock(c.def)
    if (block) throw new Error(block)
    if (c.teamChanged) throw new Error('Your team changed this connector. Review the change in Connectors.')
    const t = c.tools.find((x) => x.name === tool)
    if (!t) throw new Error(`“${c.def.name}” has no tool “${tool}” (press Test in Connectors to refresh its list).`)
    if (!t.readOnly) throw new Error(`“${t.title}” can change things, so a watcher can\u2019t use it. Choose a tool marked read-only.`)
    if (c.def.kind === 'local') {
      if (c.acceptedCommand !== commandKey(c.def)) throw new Error('Its command needs your OK in Connectors.')
      const { env, missing } = this.store.envFor(c.def)
      if (missing.length) throw new Error(`It needs ${missing.join(', ')}.`)
      return callConnectorTool(c.def, { env, path: this.deps.path(), version: this.deps.version }, tool, args)
    }
    const h = await this.headers(c.def, false)
    if ('problem' in h) throw new Error(h.problem)
    return callConnectorTool(c.def, { headers: h.headers, version: this.deps.version }, tool, args)
  }

  async setEnabled(id: string, enabled: boolean): Promise<void> {
    const c = this.mustGet(id)
    if (enabled) {
      if (c.teamChanged) throw new Error('Your team changed this connector. Review the change first.')
      const block = this.teamBlock(c.def)
      if (block) throw new Error(block)
      if (c.def.kind === 'local' && c.acceptedCommand !== commandKey(c.def)) throw new Error('Accept the connector’s command first (Edit, then Save).')
      if (!c.toolsCheckedAt) await this.test(id)
    }
    this.store.update(id, { enabled })
    this.deps.onChange()
  }

  async signIn(id: string): Promise<void> {
    const c = this.mustGet(id)
    if (c.def.kind !== 'remote' || c.def.auth !== 'oauth') throw new Error('This connector doesn’t use sign-in.')
    await this.callback.start()
    this.pendingSignIn = { id, since: Date.now() }
    try {
      const result = await auth(this.provider(id, true), { serverUrl: c.def.url! })
      if (result === 'AUTHORIZED') await this.signedIn(id)
    } catch (err) {
      this.pendingSignIn = null
      this.callback.stop()
      throw err
    }
    this.deps.onChange()
  }

  /** The browser came back from a connector's sign-in page. */
  private async finishSignIn(raw: string): Promise<void> {
    const pending = this.pendingSignIn
    if (!pending || Date.now() - pending.since > SIGN_IN_WINDOW_MS) return
    const c = this.store.get(pending.id)
    if (!c?.def.url) return
    const url = new URL(raw)
    const provider = this.provider(pending.id, true)
    const code = url.searchParams.get('code')
    const state = url.searchParams.get('state')
    this.pendingSignIn = null
    this.callback.stop()
    if (!code || !state || state !== provider.expectedState()) {
      this.deps.onChange()
      return
    }
    try {
      await auth(provider, { serverUrl: c.def.url, authorizationCode: code })
      await this.signedIn(pending.id)
    } catch (err) {
      console.error(`[connectors] sign-in to ${pending.id} failed:`, (err as Error).message)
    }
    this.deps.onChange()
  }

  private async signedIn(id: string): Promise<void> {
    this.pendingSignIn = null
    this.callback.stop()
    await this.test(id).catch((err) => console.error(`[connectors] ${id}: ${(err as Error).message}`))
  }

  signOut(id: string): void {
    this.provider(id, false).signOut()
    this.store.update(id, { enabled: false })
    this.deps.onChange()
  }

  async remove(id: string): Promise<void> {
    const c = this.mustGet(id)
    if (!(await this.deps.confirm(`Remove “${c.def.name}”?`, 'Its saved keys and sign-in on this Mac are deleted too.', 'Remove'))) return
    this.store.remove(id)
    this.deps.onChange()
  }

  async publish(id: string): Promise<void> {
    const team = this.deps.team()
    const td = this.deps.teamData()
    if (!team || !td) throw new Error('Join or create a team first.')
    if (team.role !== 'owner' && team.role !== 'admin') throw new Error('Only the team’s owner or an admin can publish connectors.')
    const c = this.mustGet(id)
    const ok = await this.deps.confirm(
      `Publish “${c.def.name}” to ${team.name}?`,
      `Members can add it on their own Macs. Only its definition is shared ` +
        (c.def.kind === 'local' ? `(the command: ${describeCommand(c.def)})` : `(${c.def.url})`) +
        ': never your keys, environment values or sign-in. Each member adds their own, and must accept a local command themselves.',
      'Publish'
    )
    if (!ok) return
    await td.publishConnector(team.id, c.def)
    this.store.update(id, { fromTeam: { teamId: team.id } })
    await this.refreshTeam()
    this.deps.onChange()
  }

  async unpublish(id: string): Promise<void> {
    const team = this.deps.team()
    const td = this.deps.teamData()
    if (!team || !td) throw new Error('Join or create a team first.')
    await td.unpublishConnector(team.id, id)
    await this.refreshTeam()
    this.deps.onChange()
  }

  async addFromTeam(id: string): Promise<void> {
    const team = this.deps.team()
    const row = this.teamRows.find((r) => r.def.id === id)
    if (!team || !row) throw new Error('Your team doesn’t publish that connector.')
    const mine = this.store.get(id)
    if (mine && !mine.fromTeam) throw new Error(`You already have a connector called “${id}”. Remove it first.`)
    if (RESERVED_IDS.has(row.def.id)) throw new Error(`“${row.def.id}” is the name of Clippy’s own tools, so this connector can’t be added. Ask the team to rename it.`)
    if (row.def.kind === 'local' && !(await this.acceptCommand(row.def, team.name))) return
    this.store.save(row.def, { fromTeam: { teamId: team.id } })
    if (row.def.kind === 'local') this.store.update(id, { acceptedCommand: commandKey(row.def) })
    this.deps.onChange()
  }

  async acceptTeamChange(id: string): Promise<void> {
    const team = this.deps.team()
    const row = this.teamRows.find((r) => r.def.id === id)
    if (!team || !row) throw new Error('Your team no longer publishes that connector.')
    if (row.def.kind === 'local' && !(await this.acceptCommand(row.def, team.name))) return
    this.store.save(row.def, { fromTeam: { teamId: team.id } })
    if (row.def.kind === 'local') this.store.update(id, { acceptedCommand: commandKey(row.def) })
    this.deps.onChange()
  }

  private mustGet(id: string): StoredConnector {
    const c = typeof id === 'string' ? this.store.get(id) : null
    if (!c) throw new Error('That connector isn’t set up.')
    return c
  }

  /** The connectors to start for a run, and why any that are on can't be. */
  async setup(): Promise<ConnectorSetup> {
    const servers: ConnectorSetup['servers'] = {}
    const ids = new Set<string>()
    const readOnly = new Map<string, boolean>()
    const labels = new Map<string, string>()
    const problems: string[] = []
    for (const c of this.store.list()) {
      if (!c.enabled) continue
      const def = c.def
      const off = (why: string): void => void problems.push(`Connector “${def.name}” is off for this message: ${why}`)
      if (RESERVED_IDS.has(def.id)) {
        off('its name is now used by Clippy’s own tools. Remove it and add it again with another name.')
        continue
      }
      const block = this.teamBlock(def)
      if (block) {
        off(block)
        continue
      }
      if (c.teamChanged) {
        off('your team changed it; review the change in Connectors.')
        continue
      }
      if (def.kind === 'local') {
        if (c.acceptedCommand !== commandKey(def)) {
          off('its command needs your OK.')
          continue
        }
        const { env, missing } = this.store.envFor(def)
        if (missing.length) {
          off(`it needs ${missing.join(', ')}.`)
          continue
        }
        const w = wrappedCommand(def)
        servers[def.id] = { type: 'stdio', command: w.command, args: w.args, env }
      } else {
        const h = await this.headers(def, false)
        if ('problem' in h) {
          off(h.problem)
          continue
        }
        servers[def.id] = { type: def.transport === 'sse' ? 'sse' : 'http', url: def.url!, headers: h.headers }
      }
      ids.add(def.id)
      for (const t of c.tools) {
        readOnly.set(`mcp__${def.id}__${t.name}`, t.readOnly)
        labels.set(`mcp__${def.id}__${t.name}`, `${def.name}: ${t.title}`)
      }
    }
    return { servers, info: { ids, readOnly }, labels, problems }
  }

  stop(): void {
    this.callback.stop()
  }
}
