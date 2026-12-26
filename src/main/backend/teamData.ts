// Projects and shared chats (Stage 13), through the signed-in account's
// Supabase client: the same session, so the same row-level security decides
// what's visible and allowed. Kept free of Electron so it can be tested.

import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js'
import { dropDoubledReplies, type Turn } from '@shared/chatState'
import { turnForSharing } from '@shared/sharing'
import { createHash } from 'node:crypto'
import { parseGuardrails, type Guardrails } from '@shared/guardrails'
import { validateConnector, type ConnectorDef } from '@shared/connectors'
import { parseProfileDef, type ProfileDef } from '@shared/profiles'
import { parseTemplate, type PageTemplate } from '@shared/widgets'
import { parseWorkflowDef, type WorkflowDef } from '@shared/workflows'
import type { AuditEntry } from '@shared/audit'
import { companyMissing, type CompanySetup } from '@shared/companySignIn'
import { reportsMissing, type ProblemReport, type ReceivedReport } from '@shared/problemReport'
import type { LiveChatInfo, LiveMessage } from '@shared/liveShare'
import { threadsMissing, type Discussion, type ThreadNotification } from '@shared/threads'
import { parseTeamTaskDef, type TeamTaskDef, type TeamTaskInfo, type TeamTaskVersion } from '@shared/teamTasks'
import type { Project, SharedChat, SharedChatSummary, SharedSearchHit, TeamRole, TeamSettingsInfo } from '@shared/types'
import type { UsageRecord } from '../chatStore'

export interface TeamSkillRow {
  skillId: string
  name: string
  description: string
  sha256: string
  sizeBytes: number
  updatedAt: string
}

export const sha256 = (data: Buffer): string => createHash('sha256').update(data).digest('hex')

/** How often to push the turn in progress while a shared chat's run goes on. */
export const LIVE_PUSH_MS = 3000

function fail(error: { message: string } | null): void {
  if (error) throw new Error(error.message)
}

function one<T>(v: T | T[] | null | undefined): T | null {
  return Array.isArray(v) ? (v[0] ?? null) : (v ?? null)
}

interface ProjectRow {
  id: string
  team_id: string
  name: string
  instructions: string
  created_by: string | null
}

interface SharedRow {
  id: string
  team_id: string
  project_id: string | null
  owner_id: string
  title: string
  folder_name: string
  turn_count: number
  updated_at: string
  profiles: { display_name: string; email: string } | { display_name: string; email: string }[] | null
  projects: { name: string } | { name: string }[] | null
}

export class TeamData {
  private teamChannel: RealtimeChannel | null = null
  private chatChannel: RealtimeChannel | null = null

  constructor(
    private readonly client: () => SupabaseClient,
    private readonly userId: () => string | null
  ) {}

  private uid(): string {
    const id = this.userId()
    if (!id) throw new Error('Sign in first.')
    return id
  }

  // Projects

  async projects(teamId: string, role: TeamRole, folders: Record<string, string>): Promise<Project[]> {
    const { data, error } = await this.client()
      .from('projects')
      .select('id, team_id, name, instructions, created_by')
      .eq('team_id', teamId)
      .order('name')
    fail(error)
    const uid = this.userId()
    return ((data ?? []) as ProjectRow[]).map((p) => ({
      id: p.id,
      teamId: p.team_id,
      name: p.name,
      instructions: p.instructions,
      canEdit: p.created_by === uid || role === 'owner' || role === 'admin',
      localFolder: folders[p.id] ?? null
    }))
  }

  async createProject(teamId: string, name: string, instructions: string): Promise<string> {
    const { data, error } = await this.client()
      .from('projects')
      .insert({ team_id: teamId, name: name.trim(), instructions, created_by: this.uid() })
      .select('id')
      .single()
    fail(error)
    return (data as { id: string }).id
  }

  async updateProject(projectId: string, name: string, instructions: string): Promise<void> {
    const { data, error } = await this.client()
      .from('projects')
      .update({ name: name.trim(), instructions, updated_at: new Date().toISOString() })
      .eq('id', projectId)
      .select('id')
    fail(error)
    if (!data?.length) throw new Error('Only the project’s creator, the team’s owner or an admin can change it.')
  }

  async deleteProject(projectId: string): Promise<void> {
    const { data, error } = await this.client().from('projects').delete().eq('id', projectId).select('id')
    fail(error)
    if (!data?.length) throw new Error('Only the project’s creator, the team’s owner or an admin can delete it.')
  }

  // Shared chats

  private summary(r: SharedRow, role: TeamRole): SharedChatSummary {
    const who = one(r.profiles)
    const uid = this.userId()
    return {
      id: r.id,
      teamId: r.team_id,
      projectId: r.project_id,
      projectName: one(r.projects)?.name ?? null,
      title: r.title,
      folderName: r.folder_name,
      sharedBy: who?.display_name || who?.email || 'Someone',
      mine: r.owner_id === uid,
      canRemove: r.owner_id === uid || role === 'owner' || role === 'admin',
      turnCount: r.turn_count,
      updatedAt: r.updated_at
    }
  }

  private static readonly SHARED_COLUMNS =
    'id, team_id, project_id, owner_id, title, folder_name, turn_count, updated_at, profiles(display_name, email), projects(name)'

  async sharedChats(teamId: string, role: TeamRole): Promise<SharedChatSummary[]> {
    const { data, error } = await this.client()
      .from('shared_chats')
      .select(TeamData.SHARED_COLUMNS)
      .eq('team_id', teamId)
      .order('updated_at', { ascending: false })
      .limit(200)
    fail(error)
    return ((data ?? []) as unknown as SharedRow[]).map((r) => this.summary(r, role))
  }

  /** Shared chats in the team whose title or text has every word of `query` (Stage 20), best first. */
  async searchShared(teamId: string, query: string): Promise<SharedSearchHit[]> {
    const { data, error } = await this.client().rpc('search_shared_chats', { p_team: teamId, p_query: query })
    fail(error)
    return ((data ?? []) as { shared_chat_id: string; title: string; snippet: string | null }[]).map((r) => ({
      sharedId: r.shared_chat_id,
      title: r.title,
      snippet: r.snippet ?? ''
    }))
  }

  async sharedChat(sharedId: string, role: TeamRole): Promise<SharedChat | null> {
    const client = this.client()
    const [chat, turns] = await Promise.all([
      client.from('shared_chats').select(TeamData.SHARED_COLUMNS).eq('id', sharedId).maybeSingle(),
      client.from('shared_turns').select('data').eq('shared_chat_id', sharedId).order('seq')
    ])
    fail(chat.error)
    fail(turns.error)
    if (!chat.data) return null
    return {
      ...this.summary(chat.data as unknown as SharedRow, role),
      turns: ((turns.data ?? []) as { data: Turn }[])
        .map((r) => r.data)
        .filter((t) => t && typeof t.id === 'string' && Array.isArray(t.items))
        .map(dropDoubledReplies)
    }
  }

  /** Share a chat: create the shared copy and upload all its turns. Returns the shared copy's id. */
  async share(opts: { teamId: string; projectId: string | null; title: string; folderName: string; turns: Turn[]; teamTaskId?: string }): Promise<string> {
    const { data, error } = await this.client()
      .from('shared_chats')
      .insert({
        team_id: opts.teamId,
        project_id: opts.projectId,
        owner_id: this.uid(),
        title: opts.title.slice(0, 200) || 'Chat',
        folder_name: opts.folderName.slice(0, 200),
        turn_count: opts.turns.length,
        ...(opts.teamTaskId ? { team_task_id: opts.teamTaskId } : {})
      })
      .select('id')
      .single()
    fail(error)
    const sharedId = (data as { id: string }).id
    try {
      for (let seq = 0; seq < opts.turns.length; seq++) await this.pushTurn(sharedId, seq, opts.turns[seq]!, opts.turns.length)
    } catch (err) {
      // Don't leave a half-uploaded chat behind.
      await this.unshare(sharedId).catch(() => {})
      throw err
    }
    return sharedId
  }

  /**
   * Upload (or replace) one turn of a shared chat. Returns false if the shared
   * copy no longer exists (unshared elsewhere, or taken down), so the caller
   * can stop sharing it locally.
   */
  async pushTurn(sharedId: string, seq: number, turn: Turn, turnCount: number): Promise<boolean> {
    if (seq > 999) return true
    const client = this.client()
    const now = new Date().toISOString()
    const head = await client.from('shared_chats').update({ turn_count: turnCount, updated_at: now }).eq('id', sharedId).select('id')
    fail(head.error)
    if (!head.data?.length) return false
    const { error } = await client
      .from('shared_turns')
      .upsert({ shared_chat_id: sharedId, turn_id: turn.id, seq, data: turnForSharing(turn), updated_at: now }, { onConflict: 'shared_chat_id,turn_id' })
    fail(error)
    return true
  }

  async unshare(sharedId: string): Promise<void> {
    const { error } = await this.client().from('shared_chats').delete().eq('id', sharedId)
    fail(error)
  }

  /** Remove someone's shared chat (team owner or admin). */
  async removeShared(sharedId: string): Promise<void> {
    const { data, error } = await this.client().from('shared_chats').delete().eq('id', sharedId).select('id')
    fail(error)
    if (!data?.length) throw new Error('Only the person who shared it, the team’s owner or an admin can remove it.')
  }

  /** The ids of shared chats that still exist, for tidying local share marks. */
  async existingShares(ids: string[]): Promise<Set<string>> {
    if (ids.length === 0) return new Set()
    const { data, error } = await this.client().from('shared_chats').select('id').in('id', ids)
    fail(error)
    return new Set(((data ?? []) as { id: string }[]).map((r) => r.id))
  }

  // Team settings (Stage 14)

  async settings(teamId: string, role: TeamRole): Promise<TeamSettingsInfo> {
    const { data, error } = await this.client()
      .from('team_settings')
      .select('instructions, guardrails, updated_at')
      .eq('team_id', teamId)
      .maybeSingle()
    fail(error)
    const row = data as { instructions: string; guardrails: unknown; updated_at: string } | null
    return {
      instructions: row?.instructions ?? '',
      guardrails: parseGuardrails(row?.guardrails),
      canEdit: role === 'owner' || role === 'admin',
      updatedAt: row?.updated_at ?? null
    }
  }

  /**
   * Update a row if it exists, otherwise insert it. (PostgREST's upsert would
   * also try to update the key columns, which the database doesn't allow.)
   */
  private async save(table: string, match: Record<string, string>, values: Record<string, unknown>): Promise<void> {
    let update = this.client().from(table).update(values)
    for (const [k, v] of Object.entries(match)) update = update.eq(k, v)
    const updated = await update.select()
    fail(updated.error)
    if (updated.data?.length) return
    const { error } = await this.client().from(table).insert({ ...match, ...values })
    fail(error)
  }

  async saveSettings(teamId: string, instructions: string, guardrails: Guardrails): Promise<void> {
    await this.save('team_settings', { team_id: teamId }, {
      instructions,
      guardrails: parseGuardrails(guardrails),
      updated_by: this.uid(),
      updated_at: new Date().toISOString()
    })
  }

  // Team skills

  async teamSkills(teamId: string): Promise<TeamSkillRow[]> {
    const { data, error } = await this.client()
      .from('team_skills')
      .select('skill_id, name, description, sha256, size_bytes, updated_at')
      .eq('team_id', teamId)
      .order('name')
    fail(error)
    return ((data ?? []) as { skill_id: string; name: string; description: string; sha256: string; size_bytes: number; updated_at: string }[]).map((r) => ({
      skillId: r.skill_id,
      name: r.name,
      description: r.description,
      sha256: r.sha256,
      sizeBytes: r.size_bytes,
      updatedAt: r.updated_at
    }))
  }

  private static skillObject(teamId: string, skillId: string): string {
    return `${teamId}/${skillId}.tar.gz`
  }

  async publishSkill(teamId: string, skill: { id: string; name: string; description: string }, archive: Buffer): Promise<void> {
    const { error } = await this.client()
      .storage.from('team-skills')
      .upload(TeamData.skillObject(teamId, skill.id), archive, { upsert: true, contentType: 'application/gzip' })
    fail(error)
    await this.save('team_skills', { team_id: teamId, skill_id: skill.id }, {
      name: skill.name.slice(0, 120) || skill.id,
      description: skill.description.slice(0, 2000),
      sha256: sha256(archive),
      size_bytes: archive.length,
      updated_by: this.uid(),
      updated_at: new Date().toISOString()
    })
  }

  async removeSkill(teamId: string, skillId: string): Promise<void> {
    const { error } = await this.client().from('team_skills').delete().eq('team_id', teamId).eq('skill_id', skillId)
    fail(error)
    await this.client().storage.from('team-skills').remove([TeamData.skillObject(teamId, skillId)])
  }

  async downloadSkill(teamId: string, skillId: string): Promise<Buffer> {
    const { data, error } = await this.client().storage.from('team-skills').download(TeamData.skillObject(teamId, skillId))
    fail(error)
    if (!data) throw new Error('The skill file is missing.')
    return Buffer.from(await data.arrayBuffer())
  }

  // Team connectors (Stage 15): definitions only, never secrets.

  async teamConnectors(teamId: string): Promise<{ def: ConnectorDef; updatedAt: string }[]> {
    const { data, error } = await this.client()
      .from('team_connectors')
      .select('connector_id, name, definition, updated_at')
      .eq('team_id', teamId)
      .order('name')
    fail(error)
    const out: { def: ConnectorDef; updatedAt: string }[] = []
    for (const r of (data ?? []) as { connector_id: string; name: string; definition: unknown; updated_at: string }[]) {
      try {
        out.push({ def: validateConnector({ ...(r.definition as object), id: r.connector_id, name: r.name }), updatedAt: r.updated_at })
      } catch {
        // A definition this version can't use is skipped.
      }
    }
    return out
  }

  async publishConnector(teamId: string, def: ConnectorDef): Promise<void> {
    const { id, name, ...definition } = def
    await this.save('team_connectors', { team_id: teamId, connector_id: id }, {
      name,
      definition,
      updated_by: this.uid(),
      updated_at: new Date().toISOString()
    })
  }

  async unpublishConnector(teamId: string, connectorId: string): Promise<void> {
    const { data, error } = await this.client().from('team_connectors').delete().eq('team_id', teamId).eq('connector_id', connectorId).select('connector_id')
    fail(error)
    if (!data?.length) throw new Error('Only the team\u2019s owner or an admin can do that.')
  }

  // Agent profiles (Stage 21)

  /** Rows of a team table, with their version when the Stage 36 database update is there (otherwise 1). */
  private async withVersions(table: string, columns: string, teamId: string): Promise<Record<string, unknown>[]> {
    const client = this.client()
    const first = await client.from(table).select(`${columns}, version`).eq('team_id', teamId).order('name')
    if (!first.error) {
      this.versionsReady = true
      return (first.data ?? []) as unknown as Record<string, unknown>[]
    }
    if (!/version/.test(first.error.message)) fail(first.error)
    this.versionsReady = false
    const second = await client.from(table).select(columns).eq('team_id', teamId).order('name')
    fail(second.error)
    return ((second.data ?? []) as unknown as Record<string, unknown>[]).map((r) => ({ ...r, version: 1 }))
  }

  /** The Stage 36 database update (team versions) is there, as of the last load. */
  versionsReady = false

  async teamProfiles(teamId: string): Promise<{ id: string; def: ProfileDef; updatedAt: string; version: number }[]> {
    const data = await this.withVersions('team_profiles', 'profile_id, name, definition, updated_at', teamId)
    const out: { id: string; def: ProfileDef; updatedAt: string; version: number }[] = []
    for (const r of data as { profile_id: string; name: string; definition: unknown; updated_at: string; version: number }[]) {
      try {
        out.push({ id: r.profile_id, def: parseProfileDef({ ...(r.definition as object), name: r.name }), updatedAt: r.updated_at, version: r.version })
      } catch {
        // A profile this version can't use is skipped.
      }
    }
    return out
  }

  async publishProfile(teamId: string, profileId: string, def: ProfileDef, version = 1): Promise<void> {
    await this.save('team_profiles', { team_id: teamId, profile_id: profileId }, {
      name: def.name,
      definition: def,
      updated_by: this.uid(),
      updated_at: new Date().toISOString(),
      ...(this.versionsReady ? { version } : {})
    })
  }

  async unpublishProfile(teamId: string, profileId: string): Promise<void> {
    const { data, error } = await this.client().from('team_profiles').delete().eq('team_id', teamId).eq('profile_id', profileId).select('profile_id')
    fail(error)
    if (!data?.length) throw new Error('Only the team\u2019s owner or an admin can do that.')
  }

  // Workflows (Stage 35)

  async teamWorkflows(teamId: string): Promise<{ id: string; def: WorkflowDef; updatedAt: string; version: number }[]> {
    const data = await this.withVersions('team_workflows', 'workflow_id, name, definition, updated_at', teamId)
    const out: { id: string; def: WorkflowDef; updatedAt: string; version: number }[] = []
    for (const r of data as { workflow_id: string; name: string; definition: unknown; updated_at: string; version: number }[]) {
      try {
        out.push({ id: r.workflow_id, def: parseWorkflowDef({ ...(r.definition as object), name: r.name }), updatedAt: r.updated_at, version: r.version })
      } catch {
        // A workflow this version can't use is skipped.
      }
    }
    return out
  }

  async publishWorkflow(teamId: string, workflowId: string, def: WorkflowDef, version = 1): Promise<void> {
    await this.save('team_workflows', { team_id: teamId, workflow_id: workflowId }, {
      name: def.name,
      definition: def,
      updated_by: this.uid(),
      updated_at: new Date().toISOString(),
      ...(this.versionsReady ? { version } : {})
    })
  }

  async unpublishWorkflow(teamId: string, workflowId: string): Promise<void> {
    const { data, error } = await this.client().from('team_workflows').delete().eq('team_id', teamId).eq('workflow_id', workflowId).select('workflow_id')
    fail(error)
    if (!data?.length) throw new Error('Only the team\u2019s owner or an admin can do that.')
  }

  // Today page templates (Stage 23)

  async teamPages(teamId: string): Promise<{ id: string; page: PageTemplate; updatedAt: string }[]> {
    const { data, error } = await this.client()
      .from('team_pages')
      .select('page_id, name, definition, updated_at')
      .eq('team_id', teamId)
      .order('name')
    fail(error)
    const out: { id: string; page: PageTemplate; updatedAt: string }[] = []
    for (const r of (data ?? []) as { page_id: string; name: string; definition: unknown; updated_at: string }[]) {
      try {
        out.push({ id: r.page_id, page: parseTemplate({ ...(r.definition as object), name: r.name }), updatedAt: r.updated_at })
      } catch {
        // A page this version can't use is skipped.
      }
    }
    return out
  }

  async publishPage(teamId: string, pageId: string, page: PageTemplate): Promise<void> {
    await this.save('team_pages', { team_id: teamId, page_id: pageId }, {
      name: page.name,
      definition: page,
      updated_by: this.uid(),
      updated_at: new Date().toISOString()
    })
  }

  async unpublishPage(teamId: string, pageId: string): Promise<void> {
    const { data, error } = await this.client().from('team_pages').delete().eq('team_id', teamId).eq('page_id', pageId).select('page_id')
    fail(error)
    if (!data?.length) throw new Error('Only the team\u2019s owner or an admin can do that.')
  }

  // Tasks for the team (Stage 34)

  /** The team tasks you can see (as owner, the team's owner or admin, or audience), with your subscriptions. */
  async teamTasks(teamId: string): Promise<Omit<TeamTaskInfo, 'localTaskId'>[]> {
    const me = this.uid()
    const client = this.client()
    const [tasks, subs, audience] = await Promise.all([
      client
        .from('team_tasks')
        .select('id, name, definition, owner_id, project_id, audience_all, version, last_status, last_run_at, last_result, last_shared_chat_id, profiles!team_tasks_owner_id_fkey(display_name, email), projects(name)')
        .eq('team_id', teamId)
        .order('name'),
      client.from('team_task_subscriptions').select('task_id').eq('team_id', teamId).eq('user_id', me),
      client.from('team_task_audience').select('task_id, user_id').eq('team_id', teamId)
    ])
    fail(tasks.error)
    fail(subs.error)
    fail(audience.error)
    const subscribed = new Set(((subs.data ?? []) as { task_id: string }[]).map((r) => r.task_id))
    const out: Omit<TeamTaskInfo, 'localTaskId'>[] = []
    for (const r of (tasks.data ?? []) as Record<string, any>[]) {
      let def: TeamTaskDef
      try {
        def = parseTeamTaskDef(r.definition)
      } catch {
        continue // a task this version can't use
      }
      const owner = one(r.profiles) as { display_name: string; email: string } | null
      out.push({
        id: r.id,
        name: r.name,
        def,
        ownerId: r.owner_id,
        ownerName: owner?.display_name || owner?.email || 'Someone',
        mine: r.owner_id === me,
        projectId: r.project_id,
        projectName: (one(r.projects) as { name: string } | null)?.name ?? 'a project',
        audienceAll: r.audience_all,
        audience: ((audience.data ?? []) as { task_id: string; user_id: string }[]).filter((a) => a.task_id === r.id).map((a) => a.user_id),
        version: r.version,
        lastStatus: r.last_status ?? null,
        lastRunAt: r.last_run_at ?? null,
        lastResult: r.last_result ?? null,
        lastSharedChatId: r.last_shared_chat_id ?? null,
        subscribed: subscribed.has(r.id)
      })
    }
    return out
  }

  /** Publish one of your tasks to the team (you run it). Returns its id. */
  async publishTask(teamId: string, opts: { name: string; def: TeamTaskDef; projectId: string; audienceAll: boolean; audience: string[] }): Promise<string> {
    const { data, error } = await this.client()
      .from('team_tasks')
      .insert({ team_id: teamId, owner_id: this.uid(), project_id: opts.projectId, name: opts.name, definition: opts.def, audience_all: opts.audienceAll, updated_by: this.uid() })
      .select('id')
      .single()
    fail(error)
    const id = (data as { id: string }).id
    try {
      await this.setAudience(teamId, id, opts.audienceAll ? [] : opts.audience)
    } catch (err) {
      await this.unpublishTask(id).catch(() => {})
      throw err
    }
    return id
  }

  /** Change a task you run: what it does, where its results go, who sees them. */
  async updateTask(teamId: string, id: string, change: { name: string; def: TeamTaskDef; projectId: string; audienceAll: boolean; audience?: string[] }): Promise<void> {
    const { data, error } = await this.client()
      .from('team_tasks')
      .update({ name: change.name, definition: change.def, project_id: change.projectId, audience_all: change.audienceAll, updated_by: this.uid(), updated_at: new Date().toISOString() })
      .eq('id', id)
      .select('id')
    fail(error)
    if (!data?.length) throw new Error('Only the person who runs this task can change it.')
    if (change.audience) await this.setAudience(teamId, id, change.audienceAll ? [] : change.audience)
  }

  private async setAudience(teamId: string, taskId: string, people: string[]): Promise<void> {
    const client = this.client()
    const del = await client.from('team_task_audience').delete().eq('task_id', taskId)
    fail(del.error)
    if (!people.length) return
    const { error } = await client.from('team_task_audience').insert([...new Set(people)].map((user_id) => ({ task_id: taskId, team_id: teamId, user_id })))
    fail(error)
  }

  /** Report a finished run of a task you run: its status, its widget answer, and its shared chat. */
  async reportTaskRun(id: string, run: { status: 'done' | 'error' | 'stopped' | 'skipped'; at: Date; result: unknown; sharedChatId: string | null }): Promise<void> {
    const { error } = await this.client()
      .from('team_tasks')
      .update({
        last_status: run.status,
        last_run_at: run.at.toISOString(),
        ...(run.result !== undefined && run.result !== null ? { last_result: run.result } : {}),
        ...(run.sharedChatId ? { last_shared_chat_id: run.sharedChatId } : {}),
        updated_by: this.uid()
      })
      .eq('id', id)
    fail(error)
  }

  /** Remove a team task (its owner, or the team's owner or an admin). Its shared results go with it. */
  async unpublishTask(id: string): Promise<void> {
    const { data, error } = await this.client().from('team_tasks').delete().eq('id', id).select('id')
    fail(error)
    if (!data?.length) throw new Error('Only the person who runs it, the team\u2019s owner or an admin can remove it.')
  }

  async subscribe(teamId: string, taskId: string, on: boolean): Promise<void> {
    const client = this.client()
    const { error } = on
      ? await client.from('team_task_subscriptions').upsert({ task_id: taskId, team_id: teamId, user_id: this.uid() }, { onConflict: 'task_id,user_id', ignoreDuplicates: true })
      : await client.from('team_task_subscriptions').delete().eq('task_id', taskId).eq('user_id', this.uid())
    fail(error)
  }

  /** Every version of a task, oldest first. */
  async taskVersions(taskId: string): Promise<TeamTaskVersion[]> {
    const { data, error } = await this.client()
      .from('team_task_versions')
      .select('version, name, definition, audience_all, changed_at, profiles(display_name, email), projects:project_id(name)')
      .eq('task_id', taskId)
      .order('version')
    fail(error)
    const out: TeamTaskVersion[] = []
    for (const r of (data ?? []) as Record<string, any>[]) {
      try {
        const who = one(r.profiles) as { display_name: string; email: string } | null
        out.push({
          version: r.version,
          name: r.name,
          def: parseTeamTaskDef(r.definition),
          projectName: (one(r.projects) as { name: string } | null)?.name ?? null,
          audienceAll: r.audience_all,
          changedBy: who?.display_name || who?.email || 'Someone',
          changedAt: r.changed_at
        })
      } catch {
        // skipped
      }
    }
    return out
  }

  // Live shared chats (Stage 42)

  /** The team's switch: on, off, or the database update isn't there ('missing'). */
  async liveEnabled(teamId: string): Promise<boolean | 'missing'> {
    const { data, error } = await this.client().from('team_settings').select('live_chats').eq('team_id', teamId).maybeSingle()
    if (error) {
      if (/live_chats/.test(error.message)) return 'missing'
      fail(error)
    }
    return (data as { live_chats?: boolean } | null)?.live_chats === true
  }

  async setLiveEnabled(teamId: string, on: boolean): Promise<void> {
    await this.save('team_settings', { team_id: teamId }, { live_chats: on, updated_by: this.uid(), updated_at: new Date().toISOString() })
  }

  /** A live chat (null if it isn't live, or you're not in it). */
  async liveChat(sharedId: string): Promise<LiveChatInfo | null> {
    const me = this.uid()
    const client = this.client()
    const s = await client.from('live_sessions').select('shared_chat_id, host_id, paused, host_seen_at, profiles(display_name, email)').eq('shared_chat_id', sharedId).maybeSingle()
    fail(s.error)
    if (!s.data) return null
    const sess = s.data as unknown as { shared_chat_id: string; host_id: string; paused: boolean; host_seen_at: string; profiles: unknown }
    const [parts, msgs, apps] = await Promise.all([
      client.from('live_participants').select('user_id, can_approve, profiles(display_name, email)').eq('shared_chat_id', sharedId),
      client.from('live_messages').select('id, sender_id, text, status, turn_id, note, created_at, profiles(display_name, email)').eq('shared_chat_id', sharedId).order('created_at', { ascending: false }).limit(50),
      client.from('live_approvals').select('approval_id, turn_id, label, decision, answered_by').eq('shared_chat_id', sharedId).order('created_at', { ascending: false }).limit(50)
    ])
    fail(parts.error)
    fail(msgs.error)
    fail(apps.error)
    const name = (p: unknown): string => {
      const who = one(p as { display_name: string; email: string } | null)
      return who?.display_name || who?.email || 'Someone'
    }
    const participants = ((parts.data ?? []) as unknown as { user_id: string; can_approve: boolean; profiles: unknown }[]).map((r) => ({ userId: r.user_id, name: name(r.profiles), canApprove: r.can_approve }))
    return {
      sharedId,
      hostId: sess.host_id,
      hostName: name(sess.profiles),
      paused: sess.paused,
      hostSeenAt: sess.host_seen_at,
      participants,
      messages: ((msgs.data ?? []) as unknown as { id: string; sender_id: string; text: string; status: LiveMessage['status']; turn_id: string | null; note: string; created_at: string; profiles: unknown }[])
        .map((r) => ({ id: r.id, senderId: r.sender_id, senderName: name(r.profiles), text: r.text, status: r.status, turnId: r.turn_id, note: r.note, createdAt: r.created_at }))
        .reverse(),
      approvals: ((apps.data ?? []) as { approval_id: string; turn_id: string; label: string; decision: 'approve' | 'reject' | null; answered_by: string | null }[]).map((r) => ({
        approvalId: r.approval_id,
        turnId: r.turn_id,
        label: r.label,
        decision: r.decision,
        answeredBy: r.answered_by
      })),
      mine: sess.host_id === me,
      canApprove: participants.some((p) => p.userId === me && p.canApprove)
    }
  }

  /** The shared chats you've been invited into (live now). */
  async myLiveChats(): Promise<string[]> {
    const { data, error } = await this.client().from('live_participants').select('shared_chat_id').eq('user_id', this.uid())
    fail(error)
    return ((data ?? []) as { shared_chat_id: string }[]).map((r) => r.shared_chat_id)
  }

  async startLive(teamId: string, sharedId: string): Promise<void> {
    const { error } = await this.client().from('live_sessions').insert({ shared_chat_id: sharedId, team_id: teamId, host_id: this.uid() })
    fail(error)
  }

  async endLive(sharedId: string): Promise<void> {
    const { error } = await this.client().from('live_sessions').delete().eq('shared_chat_id', sharedId)
    fail(error)
  }

  async liveHeartbeat(sharedId: string, paused?: boolean): Promise<void> {
    const { error } = await this.client()
      .from('live_sessions')
      .update({ host_seen_at: new Date().toISOString(), ...(paused !== undefined ? { paused } : {}) })
      .eq('shared_chat_id', sharedId)
    fail(error)
  }

  async inviteLive(teamId: string, sharedId: string, userId: string, canApprove: boolean): Promise<void> {
    const { error } = await this.client().from('live_participants').insert({ shared_chat_id: sharedId, team_id: teamId, user_id: userId, can_approve: canApprove })
    fail(error)
  }

  async setLiveApprover(sharedId: string, userId: string, canApprove: boolean): Promise<void> {
    const { error } = await this.client().from('live_participants').update({ can_approve: canApprove }).eq('shared_chat_id', sharedId).eq('user_id', userId)
    fail(error)
  }

  /** Remove someone (the host), or leave (yourself). */
  async removeLive(sharedId: string, userId: string): Promise<void> {
    const { error } = await this.client().from('live_participants').delete().eq('shared_chat_id', sharedId).eq('user_id', userId)
    fail(error)
  }

  async sendLive(sharedId: string, text: string): Promise<void> {
    const { error } = await this.client().from('live_messages').insert({ shared_chat_id: sharedId, sender_id: this.uid(), text })
    fail(error)
  }

  async cancelLive(messageId: string): Promise<void> {
    const { error } = await this.client().from('live_messages').update({ status: 'cancelled' }).eq('id', messageId)
    fail(error)
  }

  /** The host's app: a message's progress. */
  async setLiveMessage(messageId: string, change: { status: LiveMessage['status']; turnId?: string; note?: string }): Promise<void> {
    const { error } = await this.client()
      .from('live_messages')
      .update({ status: change.status, ...(change.turnId ? { turn_id: change.turnId } : {}), ...(change.note !== undefined ? { note: change.note.slice(0, 500) } : {}) })
      .eq('id', messageId)
    fail(error)
  }

  async offerLiveApproval(sharedId: string, approvalId: string, turnId: string, label: string): Promise<void> {
    const { error } = await this.client().from('live_approvals').insert({ approval_id: approvalId, shared_chat_id: sharedId, turn_id: turnId, label: label.slice(0, 500) })
    fail(error)
  }

  async answerLiveApproval(approvalId: string, decision: 'approve' | 'reject', reason: string): Promise<void> {
    const { error } = await this.client().from('live_approvals').update({ decision, reason: reason.slice(0, 2000), answered_by: this.uid() }).eq('approval_id', approvalId)
    fail(error)
  }

  async withdrawLiveApproval(approvalId: string): Promise<void> {
    const { error } = await this.client().from('live_approvals').delete().eq('approval_id', approvalId)
    fail(error)
  }

  /** Changes to a live chat, and who's there (presence) and typing. */
  watchLive(sharedId: string | null, me: { userId: string; name: string } | null, onChange: (presence: { userId: string; name: string; typing: boolean }[]) => void): void {
    if (this.liveChannel) void this.client().removeChannel(this.liveChannel)
    this.liveChannel = null
    if (!sharedId || !me) return
    const ch = this.client().channel(`live-${sharedId}`, { config: { presence: { key: me.userId } } })
    const presence = (): { userId: string; name: string; typing: boolean }[] =>
      Object.values(ch.presenceState() as Record<string, { userId: string; name: string; typing: boolean }[]>).flatMap((l) => l.slice(-1))
    for (const table of ['live_sessions', 'live_participants', 'live_messages', 'live_approvals']) {
      ch.on('postgres_changes' as never, { event: '*', schema: 'public', table, filter: `shared_chat_id=eq.${sharedId}` } as never, () => onChange(presence()))
    }
    ch.on('presence', { event: 'sync' }, () => onChange(presence()))
    ch.subscribe((status) => {
      if (status === 'SUBSCRIBED') void ch.track({ userId: me.userId, name: me.name, typing: false })
    })
    this.liveChannel = ch
    this.liveMe = me
  }

  /** Say whether you're typing (to the others in the live chat). */
  liveTyping(typing: boolean): void {
    if (this.liveChannel && this.liveMe) void this.liveChannel.track({ ...this.liveMe, typing })
  }

  private liveChannel: RealtimeChannel | null = null
  private liveMe: { userId: string; name: string } | null = null
  private noteChannel: RealtimeChannel | null = null

  // Side threads, mentions and private notes (Stage 43)

  /** A shared chat's threads and your notes. `canModerate`: the chat is yours, or you're the team's owner or an admin. */
  async discussion(sharedId: string, canModerate: boolean): Promise<Discussion> {
    const me = this.uid()
    const client = this.client()
    const [threads, notes] = await Promise.all([
      client
        .from('side_threads')
        .select('id, turn_id, resolved, created_by, created_at, thread_comments(id, author_id, body, created_at, edited_at, profiles(display_name, email))')
        .eq('shared_chat_id', sharedId)
        .order('created_at')
        .limit(500),
      client.from('private_notes').select('turn_id, body, updated_at').eq('shared_chat_id', sharedId).eq('author_id', me)
    ])
    for (const r of [threads, notes]) {
      if (r.error && threadsMissing(r.error.message)) return { status: 'not-set-up', threads: [], notes: [] }
      fail(r.error)
    }
    const name = (p: unknown): string => {
      const who = one(p as { display_name: string; email: string } | null)
      return who?.display_name || who?.email || 'Someone'
    }
    type CommentRow = { id: string; author_id: string | null; body: string; created_at: string; edited_at: string | null; profiles: unknown }
    type ThreadRow = { id: string; turn_id: string; resolved: boolean; created_by: string | null; created_at: string; thread_comments: CommentRow[] | null }
    return {
      status: 'ready',
      threads: ((threads.data ?? []) as unknown as ThreadRow[]).map((t) => ({
        id: t.id,
        turnId: t.turn_id,
        resolved: t.resolved,
        createdAt: t.created_at,
        canRemove: canModerate || t.created_by === me,
        comments: (t.thread_comments ?? [])
          .map((c) => ({ id: c.id, authorId: c.author_id, authorName: name(c.profiles), body: c.body, createdAt: c.created_at, edited: !!c.edited_at, mine: c.author_id === me }))
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      })),
      notes: ((notes.data ?? []) as { turn_id: string; body: string; updated_at: string }[]).map((n) => ({ turnId: n.turn_id, body: n.body, updatedAt: n.updated_at }))
    }
  }

  async startThread(sharedId: string, turnId: string, body: string, mentions: string[]): Promise<string> {
    const { data, error } = await this.client().rpc('start_side_thread', { p_chat: sharedId, p_turn: turnId, p_body: body, p_mentions: mentions })
    fail(error)
    return data as string
  }

  async replyToThread(threadId: string, body: string, mentions: string[]): Promise<void> {
    const { error } = await this.client().rpc('add_thread_comment', { p_thread: threadId, p_body: body, p_mentions: mentions })
    fail(error)
  }

  async resolveThread(threadId: string, resolved: boolean): Promise<void> {
    const { data, error } = await this.client().from('side_threads').update({ resolved, updated_at: new Date().toISOString() }).eq('id', threadId).select('id')
    fail(error)
    if (!data?.length) throw new Error('That thread isn’t there any more.')
  }

  async removeThread(threadId: string): Promise<void> {
    const { data, error } = await this.client().from('side_threads').delete().eq('id', threadId).select('id')
    fail(error)
    if (!data?.length) throw new Error('Only who started it, the chat’s owner, or the team’s owner or an admin can remove a thread.')
  }

  async editComment(commentId: string, body: string): Promise<void> {
    const { data, error } = await this.client().from('thread_comments').update({ body, edited_at: new Date().toISOString() }).eq('id', commentId).eq('author_id', this.uid()).select('id')
    fail(error)
    if (!data?.length) throw new Error('You can only change your own comments.')
  }

  async removeComment(commentId: string): Promise<void> {
    const { error } = await this.client().from('thread_comments').delete().eq('id', commentId).eq('author_id', this.uid())
    fail(error)
  }

  /** Save your note on a message (an empty one removes it). */
  async saveNote(sharedId: string, turnId: string, body: string): Promise<void> {
    const client = this.client()
    const me = this.uid()
    const { error } = body.trim()
      ? await client
          .from('private_notes')
          .upsert({ shared_chat_id: sharedId, turn_id: turnId, author_id: me, body: body.trim(), updated_at: new Date().toISOString() }, { onConflict: 'shared_chat_id,turn_id,author_id' })
      : await client.from('private_notes').delete().eq('shared_chat_id', sharedId).eq('turn_id', turnId).eq('author_id', me)
    fail(error)
  }

  /** Your mentions and replies in a team, newest first ('missing' before the database update). */
  async notifications(teamId: string, limit = 50): Promise<ThreadNotification[] | 'missing'> {
    const { data, error } = await this.client()
      .from('notifications')
      .select('id, kind, shared_chat_id, thread_id, read_at, created_at, profiles:actor_id(display_name, email), shared_chats(title), side_threads(turn_id), thread_comments(body)')
      .eq('team_id', teamId)
      .eq('user_id', this.uid())
      .order('created_at', { ascending: false })
      .limit(limit)
    if (error && threadsMissing(error.message)) return 'missing'
    fail(error)
    return ((data ?? []) as Record<string, any>[]).map((r) => {
      const who = one(r.profiles) as { display_name: string; email: string } | null
      const body = (one(r.thread_comments) as { body: string } | null)?.body ?? ''
      return {
        id: r.id,
        kind: r.kind,
        sharedId: r.shared_chat_id,
        chatTitle: (one(r.shared_chats) as { title: string } | null)?.title ?? 'A shared chat',
        threadId: r.thread_id,
        turnId: (one(r.side_threads) as { turn_id: string } | null)?.turn_id ?? '',
        actorName: who?.display_name || who?.email || 'Someone',
        excerpt: body.length > 140 ? `${body.slice(0, 140)}…` : body,
        read: !!r.read_at,
        createdAt: r.created_at
      }
    })
  }

  /** Mark some (or, with null, all of a team's) notifications read. */
  async markNotificationsRead(teamId: string, ids: string[] | null): Promise<void> {
    let q = this.client().from('notifications').update({ read_at: new Date().toISOString() }).eq('team_id', teamId).eq('user_id', this.uid()).is('read_at', null)
    if (ids) q = q.in('id', ids)
    const { error } = await q
    fail(error)
  }

  /** New notifications, as they arrive (null stops). */
  watchNotifications(userId: string | null, onChange: () => void): void {
    if (this.noteChannel) void this.client().removeChannel(this.noteChannel)
    this.noteChannel = null
    if (!userId) return
    const ch = this.client().channel(`notifications-${userId}`)
    ch.on('postgres_changes' as never, { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` } as never, () => onChange())
    ch.subscribe()
    this.noteChannel = ch
  }

  // Company sign-in and directory sync (Stage 44)

  /** The team's company domains and directory (`scimUrl` is filled in by the caller). */
  async companySetup(teamId: string, canSeeDirectory: boolean): Promise<Omit<CompanySetup, 'scimUrl'>> {
    const client = this.client()
    const [domains, directory, people] = await Promise.all([
      client.from('company_domains').select('domain, created_at').eq('team_id', teamId).order('domain'),
      canSeeDirectory ? client.from('directories').select('enabled, token_hint, created_at, last_sync_at').eq('team_id', teamId).maybeSingle() : Promise.resolve({ data: null, error: null }),
      canSeeDirectory ? client.from('directory_users').select('user_name, display_name, active').eq('team_id', teamId).order('user_name').limit(1000) : Promise.resolve({ data: [], error: null })
    ])
    for (const r of [domains, directory, people]) {
      if (r.error && companyMissing(r.error.message)) return { status: 'not-set-up', domains: [], directory: null, people: [] }
      fail(r.error)
    }
    const d = directory.data as { enabled: boolean; token_hint: string; created_at: string; last_sync_at: string | null } | null
    return {
      status: 'ready',
      domains: ((domains.data ?? []) as { domain: string; created_at: string }[]).map((r) => ({ domain: r.domain, createdAt: r.created_at })),
      directory: d && { enabled: d.enabled, tokenHint: d.token_hint, createdAt: d.created_at, lastSyncAt: d.last_sync_at },
      people: ((people.data ?? []) as { user_name: string; display_name: string; active: boolean }[]).map((r) => ({ userName: r.user_name, displayName: r.display_name, active: r.active }))
    }
  }

  async addCompanyDomain(teamId: string, domain: string): Promise<void> {
    const { error } = await this.client().rpc('add_company_domain', { p_team: teamId, p_domain: domain })
    fail(error)
  }

  async removeCompanyDomain(teamId: string, domain: string): Promise<void> {
    const { data, error } = await this.client().from('company_domains').delete().eq('team_id', teamId).eq('domain', domain).select('domain')
    fail(error)
    if (!data?.length) throw new Error('Only the team\u2019s owner can unlink a company domain.')
  }

  /** Connect the directory, or replace its token. Returns the new token (shown once). */
  async connectDirectory(teamId: string): Promise<string> {
    const { data, error } = await this.client().rpc('connect_directory', { p_team: teamId })
    fail(error)
    return data as string
  }

  async setDirectoryEnabled(teamId: string, enabled: boolean): Promise<void> {
    const { data, error } = await this.client().from('directories').update({ enabled }).eq('team_id', teamId).select('team_id')
    fail(error)
    if (!data?.length) throw new Error('Only the team\u2019s owner can turn the directory on or off.')
  }

  async disconnectDirectory(teamId: string): Promise<void> {
    const { data, error } = await this.client().from('directories').delete().eq('team_id', teamId).select('team_id')
    fail(error)
    if (!data?.length) throw new Error('Only the team\u2019s owner can disconnect the directory.')
  }

  // Problem reports (Stage 46)

  /** Send a report to the team. 'missing' if the database update isn't there. */
  async sendProblemReport(teamId: string, appVersion: string, r: ProblemReport): Promise<'sent' | 'missing'> {
    const { error } = await this.client()
      .from('problem_reports')
      .insert({
        team_id: teamId,
        reporter_id: this.uid(),
        app_version: appVersion.slice(0, 40),
        what_happened: r.whatHappened,
        expected: r.expected,
        diagnostics: r.diagnostics,
        log: r.log,
        screenshot: r.screenshot
      })
    if (error && reportsMissing(error.message)) return 'missing'
    fail(error)
    return 'sent'
  }

  /** The team's reports, newest first ('missing' before the database update). */
  async problemReports(teamId: string): Promise<ReceivedReport[] | 'missing'> {
    const { data, error } = await this.client()
      .from('problem_reports')
      .select('id, app_version, what_happened, expected, diagnostics, log, screenshot, status, created_at, profiles(display_name, email)')
      .eq('team_id', teamId)
      .order('created_at', { ascending: false })
      .limit(200)
    if (error && reportsMissing(error.message)) return 'missing'
    fail(error)
    return ((data ?? []) as Record<string, any>[]).map((r) => {
      const who = one(r.profiles) as { display_name: string; email: string } | null
      return {
        id: r.id,
        reporter: who?.display_name || who?.email || 'Someone',
        createdAt: r.created_at,
        appVersion: r.app_version,
        whatHappened: r.what_happened,
        expected: r.expected,
        diagnostics: r.diagnostics,
        log: r.log,
        screenshot: r.screenshot,
        status: r.status
      }
    })
  }

  async setReportStatus(id: string, status: 'new' | 'seen' | 'done'): Promise<void> {
    const { data, error } = await this.client().from('problem_reports').update({ status }).eq('id', id).select('id')
    fail(error)
    if (!data?.length) throw new Error('Only the team\u2019s owner and admins can mark reports.')
  }

  async removeReport(id: string): Promise<void> {
    const { data, error } = await this.client().from('problem_reports').delete().eq('id', id).select('id')
    fail(error)
    if (!data?.length) throw new Error('Only the team\u2019s owner and admins can remove reports.')
  }

  // The audit log (Stage 40): owners and admins only (row-level security).

  async auditLog(teamId: string, limit = 500): Promise<AuditEntry[]> {
    const { data, error } = await this.client()
      .from('audit_log')
      .select('id, at, action, target, details, profiles(display_name, email)')
      .eq('team_id', teamId)
      .order('at', { ascending: false })
      .limit(limit)
    fail(error)
    return ((data ?? []) as unknown as { id: number; at: string; action: string; target: string; details: Record<string, unknown>; profiles: unknown }[]).map((r) => {
      const who = one(r.profiles as { display_name: string; email: string } | null)
      return { id: r.id, at: r.at, actor: who?.display_name || who?.email || (String(r.action).startsWith('directory.') ? 'The company directory' : 'Someone'), action: r.action, target: r.target, details: r.details ?? {} }
    })
  }

  // Usage and budgets

  /** Report runs to the team. A run reported twice is counted once. */
  async reportUsage(teamId: string, records: UsageRecord[]): Promise<void> {
    if (records.length === 0) return
    const uid = this.uid()
    const { error } = await this.client()
      .from('usage_events')
      .upsert(
        records.map((r) => ({
          team_id: teamId,
          user_id: uid,
          run_id: r.runId,
          cost_usd: Math.round(r.costUsd * 1e6) / 1e6,
          input_tokens: r.inputTokens,
          output_tokens: r.outputTokens,
          happened_at: new Date(r.at).toISOString()
        })),
        { onConflict: 'team_id,user_id,run_id', ignoreDuplicates: true }
      )
    fail(error)
  }

  async myBudget(teamId: string): Promise<number | null> {
    const { data, error } = await this.client()
      .from('member_budgets')
      .select('monthly_usd')
      .eq('team_id', teamId)
      .eq('user_id', this.uid())
      .maybeSingle()
    fail(error)
    return data ? Number((data as { monthly_usd: string | number }).monthly_usd) : null
  }

  /** Everyone's spending since `since`, and their budgets (owners and admins see everyone). */
  async teamUsage(teamId: string, since: Date): Promise<{ spend: Map<string, number>; budgets: Map<string, number> }> {
    const spend = new Map<string, number>()
    for (let from = 0; from < 20_000; from += 1000) {
      const { data, error } = await this.client()
        .from('usage_events')
        .select('user_id, cost_usd')
        .eq('team_id', teamId)
        .gte('happened_at', since.toISOString())
        .range(from, from + 999)
      fail(error)
      const rows = (data ?? []) as { user_id: string; cost_usd: string | number }[]
      for (const r of rows) spend.set(r.user_id, (spend.get(r.user_id) ?? 0) + Number(r.cost_usd))
      if (rows.length < 1000) break
    }
    const { data, error } = await this.client().from('member_budgets').select('user_id, monthly_usd').eq('team_id', teamId)
    fail(error)
    const budgets = new Map(((data ?? []) as { user_id: string; monthly_usd: string | number }[]).map((r) => [r.user_id, Number(r.monthly_usd)]))
    return { spend, budgets }
  }

  async setBudget(teamId: string, userId: string, monthlyUsd: number | null): Promise<void> {
    if (monthlyUsd === null) {
      const { error } = await this.client().from('member_budgets').delete().eq('team_id', teamId).eq('user_id', userId)
      fail(error)
      return
    }
    await this.save('member_budgets', { team_id: teamId, user_id: userId }, {
      monthly_usd: monthlyUsd,
      updated_by: this.uid(),
      updated_at: new Date().toISOString()
    })
  }

  // Live updates (Supabase Realtime). Row-level security applies to these too.

  watchTeam(teamId: string | null, onChange: () => void): void {
    if (this.teamChannel) void this.client().removeChannel(this.teamChannel)
    this.teamChannel = null
    if (!teamId) return
    this.teamChannel = this.client()
      .channel(`team-${teamId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shared_chats', filter: `team_id=eq.${teamId}` }, () => onChange())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'team_tasks', filter: `team_id=eq.${teamId}` }, () => onChange())
      .subscribe()
  }

  watchChat(sharedId: string | null, onChange: () => void): void {
    if (this.chatChannel) void this.client().removeChannel(this.chatChannel)
    this.chatChannel = null
    if (!sharedId) return
    this.chatChannel = this.client()
      .channel(`shared-${sharedId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shared_turns', filter: `shared_chat_id=eq.${sharedId}` }, () => onChange())
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'shared_chats', filter: `id=eq.${sharedId}` }, () => onChange())
      .subscribe()
  }

  stop(): void {
    this.watchTeam(null, () => {})
    this.watchChat(null, () => {})
    this.watchLive(null, null, () => {})
  }
}

/**
 * Pushes the turns of shared local chats as they change: a finished turn
 * straight away, the turn in progress at most every LIVE_PUSH_MS. Kept small
 * and separate so the timing can be tested.
 */
export class LivePusher {
  private readonly last = new Map<string, number>()
  private readonly timers = new Map<string, NodeJS.Timeout>()
  private readonly latest = new Map<string, () => Promise<void>>()

  constructor(
    private readonly intervalMs = LIVE_PUSH_MS,
    private readonly onError: (err: unknown) => void = () => {}
  ) {}

  /** Queue a push for `key` (one chat). `final` pushes now; otherwise it's throttled. */
  push(key: string, run: () => Promise<void>, final: boolean): void {
    this.latest.set(key, run)
    const fire = (): void => {
      this.timers.delete(key)
      this.last.set(key, Date.now())
      const job = this.latest.get(key)
      this.latest.delete(key)
      job?.().catch(this.onError)
    }
    if (final) {
      const t = this.timers.get(key)
      if (t) clearTimeout(t)
      fire()
      return
    }
    if (this.timers.has(key)) return
    const wait = Math.max(0, (this.last.get(key) ?? 0) + this.intervalMs - Date.now())
    this.timers.set(key, setTimeout(fire, wait))
  }

  stop(): void {
    for (const t of this.timers.values()) clearTimeout(t)
    this.timers.clear()
    this.latest.clear()
  }
}
