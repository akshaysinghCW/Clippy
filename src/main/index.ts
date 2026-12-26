import { execFile, execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, rmSync, readFileSync, realpathSync, statSync, watch, writeFileSync, type FSWatcher } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  app,
  BrowserWindow,
  clipboard,
  systemPreferences,
  dialog,
  globalShortcut,
  ipcMain,
  nativeImage,
  nativeTheme,
  net,
  protocol,
  powerMonitor,
  safeStorage,
  shell,
  type IpcMainInvokeEvent
} from 'electron'
import { isValidAccelerator } from '@shared/accelerator'
import { APP_NAME } from '@shared/app'
import { LINK_SCHEME, parseDeepLink, type DeepLink } from '@shared/deepLink'
import type { Turn } from '@shared/chatState'
import { folderName } from '@shared/sharing'
import { IPC, type MemberUsage, type Project, type SharedChatSummary, type TeamSettingsInfo, type TeamSummary, type UsageState, type AgentEvent, type AppState, type CaptureResult, type MenuCommand, type OpenedChat, type SendResult, type ChatFileChange, type ChatModes, type SearchResults, type SendOptions, type ScreenPermission, type PlaygroundResult } from '@shared/types'
import { AgentSession, reviewAnswer, structuredAnswer, type SessionContext, type SkillSet } from './agent/session'
import { AttachmentStore } from './attachments'
import { ConnectorManager } from './connectors/manager'
import { TriggerWatcher } from './tasks/triggerWatcher'
import { TaskRunner } from './tasks/runner'
import { parseTask, TaskStore, type StoredTask } from './tasks/taskStore'
import { ConnectorStore } from './connectors/store'
import { MailAccounts } from './mail/accounts'
import { ProactiveWatchers, SuggestionStore } from './proactive/watchers'
import { inQuietHours, suggestionMessage, triagePrompt, TRIAGE_SCHEMA } from '@shared/proactive'
import { causeNote, causeSummary } from '@shared/triggers'
import { describeChange, teamTaskDef, type TeamTaskInfo } from '@shared/teamTasks'
import { parseInputs, parseWorkflowDef, workflowRef, type WorkflowDef, type WorkflowInfo } from '@shared/workflows'
import { WorkflowStore } from './workflows/store'
import { VersionStore, type VersionedKind } from './versions'
import { inputsLabel, profileChanges, SCORE_SCHEMA, workflowChanges, type Experiment } from '@shared/experiments'
import { scoreCases, type CaseResult, type ExperimentCase } from './experiments/runner'
import { chatReducer, initialChat } from '@shared/chatState'
import { forkSession, getSessionMessages } from '@anthropic-ai/claude-agent-sdk'
import { forkPoint } from './agent/forking'
import { auditCsv, type AuditEntry } from '@shared/audit'
import { cleanComment, findMentions, type Discussion } from '@shared/threads'
import { cleanDomain, scimUrl, type CompanySetup } from '@shared/companySignIn'
import { LiveHost } from './live/host'
import { DataEngine } from './data/engine'
import { proposeSql } from './data/agent'
import { QueryStore } from './data/queryStore'
import { writeXlsx } from './data/xlsx'
import { VOICE_INSTRUCTION } from '@shared/liveVoice'
import { DATA_SERVER, DATA_TOOLS, dataKind, MAX_FILES, toCsv, widgetFor, type DataFile } from '@shared/dataStudio'
import { runWorkflow } from './workflows/runner'
import { AnswerCollector } from './tasks/runner'
import { REVIEW_SCHEMA } from '@shared/profiles'
import { parseMailConfig } from './mail/oauth'
import { emailServer } from './mail/server'
import { parseMailSettings, type MailProvider } from '@shared/mail'
import { AccountService } from './backend/account'
import { LIVE_PUSH_MS, LivePusher, sha256, TeamData, type TeamSkillRow } from './backend/teamData'
import { backendConfig, backendInputProblem, builtInBackend, checkBackend, parseBackendConfig } from './backend/config'
import { LoopbackCallback } from './backend/loopback'
import { EncryptedSessionStore } from './backend/sessionStore'
import { captureScreen, screenPermission } from './capture'
import { ChatRecorder } from './chatRecorder'
import { ChatStore, MAX_CHANGE_TEXT } from './chatStore'
import { FolderFiles } from './files'
import { buildAppMenu, createTray, notify, savedWindowOptions, trackWindowBounds } from './desktop'
import { MemoryFile } from './memory'
import { agentConfigDir, memoryFile, plansDir, skillsRoot } from './paths'
import { gitAvailable, gitFileDiff, gitState, setGitPath } from './git'
import { backupIfDue, databaseProblem, listBackups, restoreBackup } from './backups'
import { Connectivity } from './connectivity'
import { dataFolderProblem, supabaseProblem } from './startupChecks'
import { canContinue, SIMULATE_ENV, type StartupProblem } from '@shared/startup'
import { changedFiles, changeStatus, eventForWindow } from '@shared/fileChanges'
import { makesLoop } from '@shared/triggers'
import { ALWAYS_BLOCKED, computerAction } from '@shared/computerUse'
import { ComputerController } from './computer/controller'
import { MacInput } from './computer/macInput'
import { ComputerRuntime, helperPath } from './computer/runtime'
import { capturePrimary } from './computer/screen'
import { MODEL_SCHEME, VOICE_MODELS, voiceModel, type VoiceSettings } from '@shared/voice'
import { VoiceModels } from './voice/models'
import { pathToFileURL } from 'node:url'
import { computerServer } from './computer/server'
import type { WebChoice } from '@shared/web'
import {
  BUILTIN_WIDGETS,
  builtinKey,
  isWidgetKind,
  pageItems,
  parseLayout,
  parseTemplate,
  parseWidgetResult,
  taskKey,
  widgetSchema,
  type BuiltinWidget,
  type PageItem,
  type PageTemplate,
  type TodayPage,
  type TodayWidget,
  type WidgetKind,
  type WidgetResult
} from '@shared/widgets'
import { parseCadence } from '@shared/schedule'
import { getTodayLayout, setTodayLayout, getDataTools, setDataTools } from './settings'
import { ImportStore } from './data/imports'
import { LogFile } from './logFile'
import { zipFiles } from './data/xlsx'
import { cleanReport, diagnosticsText, reportText, type ReportDraft, type ReportOutcome } from '@shared/problemReport'
import { release as osRelease } from 'node:os'
import { dataToolsServer } from './data/agent'
import { IMPORT_PREFIX, importRef } from '@shared/dataImports'
import { webRules } from '@shared/guardrails'
import { isModelId, parseProfileDef, parseProfileRef, profileRef, REVIEW_MODEL, resolved, type ProfileDef, type ProfileInfo, type ProfileTestRun, type ResolvedProfile } from '@shared/profiles'
import { ProfileStore } from './profiles/profileStore'
import { runProfileTests, testsFolder } from './profiles/testRunner'
import { PUBLIC_SKILLS_REPO, SkillLibrary, TEAM_PLUGIN_NAME } from './skills'
import { monthStart } from './chatStore'
import { NO_GUARDRAILS, parseGuardrails, type Guardrails } from '@shared/guardrails'
import { hardenSession, hardenWindow, isTrustedSender } from './security'
import {
  canStoreKey,
  clearStoredApiKey,
  getApiKey,
  getApprovalMode,
  getCaptureShortcut,
  getCurrentTeamId,
  getEnabledSkills,
  getProjectFolders,
  getTeamSkillShas,
  setProjectFolder,
  setTeamSkillShas,
  getNotificationsEnabled,
  getVibrancy,
  setVibrancy,
  getShellSettings,
  getTheme,
  isOnboarded,
  isThemeSetting,
  setOnboarded,
  setNotificationsEnabled,
  setTheme,
  getWorkingFolder,
  isApprovalMode,
  isNetworkMode,
  setApprovalMode,
  setCaptureShortcut,
  setCurrentTeamId,
  setEnabledSkills,
  setShellSettings,
  getWebSettings,
  setWebSettings,
  getComputerSettings,
  getMailSettings,
  setMailSettings,
  getProactiveSettings,
  setProactiveSettings,
  setComputerSettings,
  getVoiceSettings,
  setVoiceSettings,
  getSummonShortcut,
  setSummonShortcut,
  getLastSeenVersion,
  setLastSeenVersion,
  setWorkingFolder,
  storeApiKey,
  getBackendOverride,
  setBackendOverride
} from './settings'

const here = fileURLToPath(new URL('.', import.meta.url))

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Files that can run code when opened. Opening one asks first. */
const RUNNABLE_TYPES = new Set(['.app', '.command', '.tool', '.sh', '.terminal', '.workflow', '.pkg', '.mpkg', '.scpt', '.jar', '.action'])

let mainWindow: BrowserWindow | null = null
let store: ChatStore | null = null
/** The open chat: the agent session and the recorder that saves it. Both belong to one folder. */
let session: AgentSession | null = null
let recorder: ChatRecorder | null = null
let files: FolderFiles | null = null
let watcher: FSWatcher | null = null
let skillLibrary: SkillLibrary | null = null
const attachments = new AttachmentStore()
let shortcutActive = false
let capturing = false
/** Accounts and teams, when this build has a Supabase project (see docs/SUPABASE.md). */
let account: AccountService | null = null
/** Development only: where the browser comes back after sign-in. */
let loopback: LoopbackCallback | null = null
/** Projects and shared chats for the current team (Stage 13). */
let teamData: TeamData | null = null
let teamProjects: Project[] = []
/** When the team's data last loaded (Stage 31: shown when offline). */
let teamLoadedAt: number | null = null
let teamShared: SharedChatSummary[] = []
let teamSettingsCache: TeamSettingsInfo | null = null
let teamSkillRows: TeamSkillRow[] = []
let myBudget: number | null = null
let syncingSkills = false
let connectorManager: ConnectorManager | null = null
let mailAccountsInstance: MailAccounts | null = null
let proactiveInstance: ProactiveWatchers | null = null

/** Scheduled tasks (Stage 16): their store, the runner, and the runs in progress (by chat). */
let tasksStore: TaskStore | null = null
let taskRunner: TaskRunner | null = null
/** Folders watched for tasks that start on file changes (Stage 22). */
const triggerWatcher = new TriggerWatcher({
  onFile: (taskId, folder, path) => runner().fileChanged(taskId, folder, path),
  onError: (taskId, message) => console.error(`[tasks] can't watch the folder of ${taskId}:`, message)
})

/** Watch what triggered tasks need now (after tasks change, and from time to time in case a folder came back). */
function syncTriggers(): void {
  try {
    triggerWatcher.update(taskStore().list())
  } catch (err) {
    console.error('[tasks] could not update triggers:', (err as Error).message)
  }
}
const backgrounds = new Map<string, { session: AgentSession; recorder: ChatRecorder; task: StoredTask }>()
let lastOpened: { session: AgentSession; recorder: ChatRecorder } | null = null

/** Agent profiles (Stage 21): yours (local), the team's (cached), and the last test runs of team ones. */
let profilesStore: ProfileStore | null = null
let teamProfileRows: { id: string; def: ProfileDef; updatedAt: string; version: number }[] = []
let teamProfilesProblem: string | null = null
const teamTestRuns = new Map<string, ProfileTestRun>()
const testsRunning = new Set<string>()

function profileStore(): ProfileStore {
  profilesStore ??= new ProfileStore(chatStore().database)
  return profilesStore
}

function versionStore(): VersionStore {
  return new VersionStore(chatStore().database)
}

/**
 * The version of a team profile or workflow you use (Stage 36): the one you
 * had when you first saw it, until you update (or follow the latest).
 */
function teamPinned<T>(kind: VersionedKind, row: { id: string; def: T; version: number }, parse: (raw: unknown) => T): { def: T; version: number; updateAvailable: boolean; followLatest: boolean } {
  const vs = versionStore()
  const pin = vs.pin(kind, row.id)
  if (!pin) {
    vs.setPin(kind, row.id, row.version, row.def, false)
    return { def: row.def, version: row.version, updateAvailable: false, followLatest: false }
  }
  if (pin.followLatest) {
    if (pin.version !== row.version || JSON.stringify(pin.def) !== JSON.stringify(row.def)) vs.setPin(kind, row.id, row.version, row.def, true)
    return { def: row.def, version: row.version, updateAvailable: false, followLatest: true }
  }
  try {
    const def = parse(pin.def)
    return { def, version: pin.version, updateAvailable: pin.version !== row.version, followLatest: false }
  } catch {
    vs.setPin(kind, row.id, row.version, row.def, false)
    return { def: row.def, version: row.version, updateAvailable: false, followLatest: false }
  }
}

function profilesInfo(): ProfileInfo[] {
  const team = new Map(teamProfileRows.map((r) => [r.id, r]))
  const vs = versionStore()
  const mine = profileStore()
    .list()
    .map((p): ProfileInfo => {
      const published = team.get(p.id)
      return {
        ref: profileRef('mine', p.id),
        id: p.id,
        scope: 'mine',
        def: p.def,
        published: Boolean(published),
        publishedChanged: Boolean(published) && JSON.stringify(published!.def) !== JSON.stringify(p.def),
        lastRun: p.lastRun,
        version: vs.latest('profile', p.id) || 1,
        teamVersion: published?.version ?? null,
        updateAvailable: false,
        followLatest: false
      }
    })
  const mineIds = new Set(mine.map((p) => p.id))
  const theirs = teamProfileRows
    .filter((r) => !mineIds.has(r.id))
    .map((r): ProfileInfo => {
      const pin = teamPinned('profile', r, parseProfileDef)
      return {
        ref: profileRef('team', r.id),
        id: r.id,
        scope: 'team',
        def: pin.def,
        published: true,
        publishedChanged: false,
        lastRun: teamTestRuns.get(r.id) ?? null,
        version: pin.version,
        teamVersion: r.version,
        updateAvailable: pin.updateAvailable,
        followLatest: pin.followLatest
      }
    })
  return [...mine, ...theirs]
}

/** What a run uses from a profile reference; a team profile you also have locally (you published it) is yours. */
function resolveProfile(ref: string): ResolvedProfile | null {
  const parsed = parseProfileRef(ref)
  if (!parsed) return null
  const mine = profileStore().get(parsed.id)
  if (mine) return resolved(profileRef('mine', mine.id), mine.def)
  const team = teamProfileRows.find((r) => r.id === parsed.id)
  return team ? resolved(profileRef('team', team.id), teamPinned('profile', team, parseProfileDef).def) : null
}

function profileLabel(ref: string | null): { ref: string; name: string } | null {
  const p = ref ? resolveProfile(ref) : null
  return p && ref ? { ref, name: p.name } : null
}

/** Workflows (Stage 35): yours, the team's, and the one running in the open chat. */
let workflowsStore: WorkflowStore | null = null
let teamWorkflowRows: { id: string; def: WorkflowDef; updatedAt: string; version: number }[] = []
let teamWorkflowsProblem: string | null = null
let workflowActive: { session: AgentSession; name: string } | null = null

function workflowStore(): WorkflowStore {
  workflowsStore ??= new WorkflowStore(chatStore().database)
  return workflowsStore
}

async function loadTeamWorkflows(): Promise<void> {
  const team = currentTeam()
  if (!teamData || !team) {
    teamWorkflowRows = []
    teamWorkflowsProblem = null
    return
  }
  try {
    teamWorkflowRows = await teamData.teamWorkflows(team.id)
    teamWorkflowsProblem = null
  } catch (err) {
    teamWorkflowRows = []
    const message = (err as Error).message
    teamWorkflowsProblem = /team_workflows/.test(message)
      ? 'Team workflows need the Stage 35 database update (see docs/SUPABASE.md).'
      : `The team\u2019s workflows couldn\u2019t be loaded: ${message}`
  }
}

function workflowsInfo(): WorkflowInfo[] {
  const team = new Map(teamWorkflowRows.map((r) => [r.id, r]))
  const vs = versionStore()
  const mine = workflowStore()
    .list()
    .map((w): WorkflowInfo => {
      const published = team.get(w.id)
      return {
        ref: workflowRef('mine', w.id),
        id: w.id,
        scope: 'mine',
        def: w.def,
        published: Boolean(published),
        publishedChanged: Boolean(published) && JSON.stringify(published!.def) !== JSON.stringify(w.def),
        version: vs.latest('workflow', w.id) || 1,
        teamVersion: published?.version ?? null,
        updateAvailable: false,
        followLatest: false
      }
    })
  const ids = new Set(mine.map((w) => w.id))
  const theirs = teamWorkflowRows
    .filter((r) => !ids.has(r.id))
    .map((r): WorkflowInfo => {
      const pin = teamPinned('workflow', r, parseWorkflowDef)
      return {
        ref: workflowRef('team', r.id),
        id: r.id,
        scope: 'team',
        def: pin.def,
        published: true,
        publishedChanged: false,
        version: pin.version,
        teamVersion: r.version,
        updateAvailable: pin.updateAvailable,
        followLatest: pin.followLatest
      }
    })
  return [...mine, ...theirs]
}

/** A workflow by reference: yours first (you may have published it), then the team's (the version you use). */
function resolveWorkflow(ref: string): WorkflowDef | null {
  const parsed = parseProfileRef(ref)
  if (!parsed) return null
  const mine = workflowStore().get(parsed.id)?.def
  if (mine) return mine
  const team = teamWorkflowRows.find((r) => r.id === parsed.id)
  return team ? teamPinned('workflow', team, parseWorkflowDef).def : null
}

/** What running a workflow needs besides sending messages: checks by a reviewer and on files, and step profiles. */
function workflowHelpers(def: WorkflowDef, folder: string, key: string) {
  return {
    review: async (prompt: string) => {
      const r = await structuredAnswer(key, folder, prompt, REVIEW_SCHEMA as unknown as Record<string, unknown>, 'You check an AI agent\u2019s work for a workflow. Be strict and fair; answer only with the requested JSON.', 'The reviewer')
      if (r.costUsd > 0 || r.inputTokens > 0) {
        try {
          chatStore().recordUsage({
            runId: randomUUID(),
            chatId: null,
            teamId: currentTeam()?.id ?? null,
            costUsd: r.costUsd,
            inputTokens: r.inputTokens,
            outputTokens: r.outputTokens,
            at: Date.now(),
            model: REVIEW_MODEL,
            label: `Workflow check: ${def.name}`
          })
        } catch (err) {
          console.error('[usage] could not record:', (err as Error).message)
        }
      }
      return { output: r.output, error: r.error }
    },
    fileExists: (path: string) => {
      const root = safeRealpath(folder)
      const abs = resolve(root, path)
      const rel = relative(root, abs)
      if (!rel || rel.startsWith('..') || isAbsolute(rel)) return false
      return existsSync(abs)
    },
    profile: (ref: string | null) => {
      const p = ref ? resolveProfile(ref) : null
      return p ? { name: p.name, instructions: p.instructions } : null
    },
    profileLabel: (ref: string | null) => profileLabel(ref)
  }
}

/** Tasks for the team (Stage 34): the ones this account can see, and why they can't be used (if so). */
let teamTaskRows: Omit<TeamTaskInfo, 'localTaskId'>[] = []
let teamTasksProblem: string | null = null
/** The latest run each team task had when last seen, to notify subscribers of new ones. */
const seenTeamRuns = new Map<string, string | null>()

async function loadTeamTasks(): Promise<void> {
  const team = currentTeam()
  if (!teamData || !team) {
    teamTaskRows = []
    teamTasksProblem = null
    seenTeamRuns.clear()
    return
  }
  try {
    teamTaskRows = await teamData.teamTasks(team.id)
    teamTasksProblem = null
  } catch (err) {
    teamTaskRows = []
    const message = (err as Error).message
    teamTasksProblem = /team_task/.test(message)
      ? 'Team tasks need the Stage 34 database update (see docs/SUPABASE.md).'
      : `The team\u2019s tasks couldn\u2019t be loaded: ${message}`
    return
  }
  // New results for tasks you subscribe to (not the first time they're seen, nor your own).
  for (const t of teamTaskRows) {
    const before = seenTeamRuns.get(t.id)
    seenTeamRuns.set(t.id, t.lastRunAt)
    if (before === undefined || before === t.lastRunAt || !t.lastRunAt || !t.subscribed || t.mine) continue
    notify(
      mainWindow,
      getNotificationsEnabled(),
      `\u201c${t.name}\u201d has new results`,
      t.lastStatus === 'error' ? `Its latest run (by ${t.ownerName}) finished with an error.` : `Shared by ${t.ownerName} in \u201c${t.projectName}\u201d.`,
      showWindow
    )
  }
}

function teamTasksState(): AppState['teamTasks'] {
  if (!currentTeam()) return { tasks: [], problem: null }
  return {
    tasks: teamTaskRows.map((t) => ({ ...t, localTaskId: t.mine ? (taskStore().byTeamTask(t.id)?.id ?? null) : null })),
    problem: teamData ? teamTasksProblem : 'Accounts aren\u2019t set up in this build (see docs/SUPABASE.md).'
  }
}

/**
 * A run of a task you publish to the team finished (Stage 34): share its chat
 * to the task's project, for the task's audience, and report it.
 */
async function publishTeamRun(task: StoredTask, chatId: string | null): Promise<void> {
  const team = currentTeam()
  const row = teamTaskRows.find((t) => t.id === task.teamTaskId && t.mine)
  if (!teamData || !team || !row) return
  try {
    const fresh = taskStore().get(task.id)
    const last = fresh?.lastRun
    if (!last) return
    const status = last.status === 'running' || last.status === 'waiting' ? 'stopped' : last.status
    const result = task.widget ? (taskStore().results(task.id, 1).find((r) => r.runId === last.id)?.result ?? null) : null
    let sharedId: string | null = null
    const saved = chatId ? chatStore().getChat(chatId) : null
    if (saved && !saved.share) {
      sharedId = await teamData.share({
        teamId: team.id,
        projectId: row.projectId,
        title: saved.summary.title,
        folderName: folderName(saved.folder),
        turns: saved.turns,
        teamTaskId: row.id
      })
      chatStore().setShare(saved.summary.id, { sharedId, teamId: team.id })
    }
    await teamData.reportTaskRun(row.id, { status, at: new Date(last.startedAt), result, sharedChatId: sharedId })
    scheduleTeamRefresh()
  } catch (err) {
    console.error('[team tasks] could not share a run:', (err as Error).message)
  }
}

/** The team's Today page templates (Stage 23). */
let teamPageRows: { id: string; page: PageTemplate; updatedAt: string }[] = []
let teamPagesProblem: string | null = null

async function loadTeamPages(): Promise<void> {
  const team = currentTeam()
  if (!teamData || !team) {
    teamPageRows = []
    teamPagesProblem = null
    return
  }
  try {
    teamPageRows = await teamData.teamPages(team.id)
    teamPagesProblem = null
  } catch (err) {
    teamPageRows = []
    const message = (err as Error).message
    teamPagesProblem = /team_pages/.test(message)
      ? 'Team pages need the Stage 23 database update (see docs/SUPABASE.md).'
      : `The team\u2019s pages couldn\u2019t be loaded: ${message}`
  }
}

function isAdminOfTeam(): boolean {
  const t = currentTeam()
  return Boolean(t && (t.role === 'owner' || t.role === 'admin'))
}

function shortDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number]
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

function builtinWidget(id: BuiltinWidget, wide: boolean): TodayWidget {
  const name = BUILTIN_WIDGETS.find((b) => b.id === id)!.name
  let result: WidgetResult
  if (id === 'spend-by-day') {
    const days = chatStore().usageByDay(monthStart()).slice().reverse()
    result = {
      kind: 'chart',
      spec: {
        type: 'bar',
        title: 'This month',
        x: 'day',
        series: [{ key: 'spend', name: 'Spend (US$)' }],
        data: days.map((d) => ({ day: shortDay(d.day), spend: Math.round(d.costUsd * 10_000) / 10_000 }))
      }
    }
  } else {
    result = {
      kind: 'list',
      items: chatStore()
        .recentChats(8)
        .map((c) => ({ title: c.title, detail: `${basename(c.folder)} \u00b7 ${new Date(c.updatedAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`, chatId: c.id }))
    }
  }
  const empty = result.kind === 'chart' ? result.spec.data.length === 0 : result.kind === 'list' && result.items.length === 0
  return {
    key: builtinKey(id),
    wide,
    name,
    source: 'builtin',
    taskId: null,
    kind: result.kind,
    folder: null,
    schedule: null,
    paused: false,
    state: 'ok',
    result: empty ? null : result,
    problem: empty ? (id === 'spend-by-day' ? 'No spending this month yet.' : 'No chats yet.') : null,
    at: Date.now(),
    chatId: null,
    previous: null
  }
}

function todayPage(): TodayPage {
  const tasks = taskStore().list().filter((t) => t.widget)
  const queries = queryStore().list().filter((q) => q.widget)
  const items = pageItems(parseLayout(getTodayLayout()), tasks.map((t) => t.id), queries.map((q) => q.id))
  const widgets: TodayWidget[] = []
  for (const item of items) {
    if (item.key.startsWith('query:')) {
      // A Data Studio saved query (Stage 37): its latest result.
      const q = queries.find((x) => `query:${x.id}` === item.key)
      if (!q || !q.widget) continue
      widgets.push({
        key: item.key,
        wide: item.wide,
        name: q.name,
        source: 'query',
        taskId: null,
        kind: q.widget,
        folder: q.folder,
        schedule: 'When you refresh it',
        paused: false,
        state: dataRefreshing.has(q.id) ? 'running' : q.lastError ? 'error' : q.lastResult ? 'ok' : 'never',
        result: q.lastResult,
        problem: q.lastError,
        at: q.lastRunAt,
        chatId: null,
        previous: null
      })
      continue
    }
    if (item.key.startsWith('builtin:')) {
      widgets.push(builtinWidget(item.key.slice('builtin:'.length) as BuiltinWidget, item.wide))
      continue
    }
    const task = tasks.find((t) => taskKey(t.id) === item.key)
    if (!task || !task.widget) continue
    const [latest, before] = taskStore().results(task.id, 2)
    const parsed = latest ? parseWidgetResult(task.widget, latest.result) : null
    const prevParsed = before ? parseWidgetResult(task.widget, before.result) : null
    const last = task.lastRun
    const running = taskRunner?.running === task.id
    const waiting = taskRunner?.waiting.includes(task.id) ?? false
    let problem: string | null = parsed && 'error' in parsed ? parsed.error : null
    if (last && last.status !== 'running' && last.status !== 'waiting' && (!latest || last.startedAt > latest.at)) {
      problem =
        last.status === 'done'
          ? 'The last run didn\u2019t answer in the widget\u2019s format.'
          : last.status === 'skipped'
            ? `The last run was skipped: ${last.note}`
            : `The last run ${last.status === 'stopped' ? 'was stopped' : 'had an error'}${last.note ? `: ${last.note}` : ''}.`
    }
    widgets.push({
      key: item.key,
      wide: item.wide,
      name: task.name,
      source: 'task',
      taskId: task.id,
      kind: task.widget,
      folder: task.folder,
      schedule: task.triggerText ?? task.cadenceText,
      paused: task.paused,
      state: running ? 'running' : waiting || last?.status === 'waiting' ? 'waiting' : !last ? 'never' : problem ? 'error' : 'ok',
      result: parsed && 'result' in parsed ? parsed.result : null,
      problem,
      at: latest?.at ?? null,
      chatId: latest?.chatId ?? null,
      previous: prevParsed && 'result' in prevParsed && prevParsed.result.kind === 'number' ? prevParsed.result.value : null
    })
  }
  return {
    widgets,
    templates: teamPageRows.map((r) => ({ id: r.id, name: r.page.name, widgets: r.page.widgets.length + r.page.builtins.length })),
    templatesProblem: currentTeam() ? teamPagesProblem : null,
    canPublish: isAdminOfTeam()
  }
}

async function loadTeamProfiles(): Promise<void> {
  const team = currentTeam()
  if (!teamData || !team) {
    teamProfileRows = []
    teamProfilesProblem = null
    return
  }
  try {
    teamProfileRows = await teamData.teamProfiles(team.id)
    teamProfilesProblem = null
  } catch (err) {
    teamProfileRows = []
    const message = (err as Error).message
    teamProfilesProblem = /team_profiles/.test(message)
      ? 'Team profiles need the Stage 21 database update (see docs/SUPABASE.md).'
      : `The team\u2019s profiles couldn\u2019t be loaded: ${message}`
  }
}

function taskStore(): TaskStore {
  tasksStore ??= new TaskStore(chatStore().database)
  return tasksStore
}

function isBackground(s: AgentSession | null): boolean {
  return s !== null && [...backgrounds.values()].some((b) => b.session === s)
}

/** Open a chat in the window (from a notification, for example), switching folder if needed. */
function openChatInWindow(chatId: string): void {
  showWindow()
  const wc = mainWindow?.webContents
  if (wc && !wc.isDestroyed()) wc.send(IPC.deepLink, { kind: 'open-chat', chatId })
}

function runner(): TaskRunner {
  taskRunner ??= new TaskRunner({
    store: taskStore(),
    open: (task) => {
      const s = new AgentSession(
        task.folder,
        getApprovalMode,
        getShellSettings,
        skillSet,
        () => ({
          ...sessionContextFor(task.folder),
          taskPolicy: task.policy,
          ...(task.widget ? { outputSchema: widgetSchema(task.widget) } : {})
        }),
        { sdkSessionId: null, modes: { plan: false, safe: false }, profileRef: task.profileRef }
      )
      const r = newRecorder(task.folder)
      lastOpened = { session: s, recorder: r }
      return { session: s, recorder: r, profile: profileLabel(task.profileRef) }
    },
    apiKey: () => getApiKey().key,
    blocked: () => {
      const u = usageState()
      return u.blocked ? `Your monthly budget in ${u.teamName} is reached.` : null
    },
    onEvent: (event, task, chatId) => {
      const bg = chatId ? backgrounds.get(chatId) : undefined
      if (!bg) return
      try {
        bg.recorder.event(event, bg.session.sdkSessionId)
      } catch (err) {
        console.error('[tasks] could not save:', err)
      }
      if (event.kind === 'done' && (event.costUsd > 0 || event.inputTokens > 0)) recordUsage(event, bg.recorder)
      const viewing = mainWindow?.isFocused() && recorder?.chatId === chatId
      const enabled = getNotificationsEnabled()
      if (event.kind === 'approval-request' && !viewing && chatId) {
        notify(null, enabled, `Task \u201c${task.name}\u201d needs your approval`, event.label, () => openChatInWindow(chatId))
      } else if (event.kind === 'done' && !event.stopped && chatId && !task.workflow) {
        notify(mainWindow, enabled, event.ok ? `Task \u201c${task.name}\u201d finished` : `Task \u201c${task.name}\u201d finished with an error`, 'Open its chat to see the result.', () => openChatInWindow(chatId))
      }
      const wc = mainWindow?.webContents
      if (wc && !wc.isDestroyed()) wc.send(IPC.event, eventForWindow(event))
    },
    onRun: (task, chatId, finished) => {
      if (!chatId) {
        if (finished && task.teamTaskId) void publishTeamRun(task, null)
        return
      }
      if (!finished && lastOpened) backgrounds.set(chatId, { ...lastOpened, task })
      if (finished) backgrounds.delete(chatId)
      if (finished && task.teamTaskId) void publishTeamRun(task, chatId)
      // A workflow task notifies once, when the whole workflow ends.
      if (finished && task.workflow) {
        const last = taskStore().get(task.id)?.lastRun
        if (last && last.status !== 'stopped') {
          notify(mainWindow, getNotificationsEnabled(), last.status === 'done' ? `Task \u201c${task.name}\u201d finished` : `Task \u201c${task.name}\u201d stopped early`, last.note || 'Open its chat to see the result.', () => openChatInWindow(chatId))
        }
      }
    },
    onChange: notifyAccountChanged,
    workflow: (task) => {
      const def = task.workflow ? resolveWorkflow(task.workflow.ref) : null
      if (!def) return { error: 'Its workflow isn\u2019t there any more. Edit the task to choose another.' }
      const key = getApiKey().key ?? ''
      try {
        return { def, inputs: parseInputs(def, task.workflow!.inputs), ...workflowHelpers(def, task.folder, key) }
      } catch (err) {
        return { error: `${(err as Error).message} Edit the task to give it.` }
      }
    }
  })
  return taskRunner
}

/** Email and calendars (Stage 32): off ("not set up") until this build has the app registrations (see docs/EMAIL-CALENDAR.md). */
function mailAccounts(): MailAccounts {
  mailAccountsInstance ??= new MailAccounts({
    config: parseMailConfig(import.meta.env as unknown as Record<string, unknown>),
    secrets: new EncryptedSessionStore(join(app.getPath('userData'), 'mail-account.json'), {
      available: () => safeStorage.isEncryptionAvailable(),
      encrypt: (t) => safeStorage.encryptString(t),
      decrypt: (d) => safeStorage.decryptString(d)
    }),
    fetch: (url, init) => fetch(url, init),
    openExternal: (url) => shell.openExternal(url),
    onChange: notifyAccountChanged
  })
  return mailAccountsInstance
}

/** The email tools for a run, when an account is connected. */
function emailContext(): SessionContext['email'] {
  return () => {
    const m = mailAccounts()
    if (!m.account) return null
    return { access: getMailSettings().access, server: (tools) => emailServer(() => m.client(), tools) }
  }
}

/** Proactive help (Stage 33): suggestions from watcher tasks. Nothing runs until a watcher is added. */
function suggestions(): SuggestionStore {
  return new SuggestionStore(join(app.getPath('userData'), 'suggestions.json'))
}

function currentGuardrails(): Guardrails {
  return currentTeam() && teamSettingsCache ? teamSettingsCache.guardrails : NO_GUARDRAILS
}

function proactive(): ProactiveWatchers {
  proactiveInstance ??= new ProactiveWatchers({
    statePath: join(app.getPath('userData'), 'proactive-state.json'),
    suggestionsPath: join(app.getPath('userData'), 'suggestions.json'),
    tasks: () => taskStore().list(),
    settings: getProactiveSettings,
    mail: () => mailAccounts().client(),
    emailBlocked: () => (currentGuardrails().blockedTools.includes('Email') ? 'Your team has turned email and calendar tools off.' : null),
    callConnector: (id, tool, args) => connectors().callReadOnly(id, tool, args),
    blocked: () => {
      if (!getApiKey().key) return 'No Anthropic API key is set.'
      const u = usageState()
      return u.blocked ? `Your monthly budget in ${u.teamName} is reached.` : null
    },
    triage: async (task, cause) => {
      const key = getApiKey().key
      if (!key) return { output: null, costUsd: 0, error: 'No Anthropic API key is set.' }
      const cwd = existsSync(task.folder) ? task.folder : app.getPath('userData')
      const r = await structuredAnswer(
        key,
        cwd,
        triagePrompt(task.name, task.prompt, causeNote(cause)),
        TRIAGE_SCHEMA as unknown as Record<string, unknown>,
        'You decide whether something that came in needs the user\u2019s attention, and suggest one next step. Answer only with the requested JSON.',
        'The suggestion check'
      )
      if (r.costUsd > 0 || r.inputTokens > 0) {
        try {
          chatStore().recordUsage({
            runId: randomUUID(),
            chatId: null,
            teamId: currentTeam()?.id ?? null,
            costUsd: r.costUsd,
            inputTokens: r.inputTokens,
            outputTokens: r.outputTokens,
            at: Date.now(),
            model: REVIEW_MODEL,
            label: `For you: ${task.name}`
          })
          const team = currentTeam()
          if (team) void syncUsage(team.id)
        } catch (err) {
          console.error('[usage] could not record:', (err as Error).message)
        }
      }
      return r
    },
    run: (taskId, cause) => runner().trigger(taskId, cause, 0),
    record: (taskId, status, note, cause, costUsd) => {
      try {
        const id = taskStore().startRun(taskId, status, note.slice(0, 500), Date.now(), cause ? causeSummary(cause) : null)
        taskStore().updateRun(id, { finished: true, ...(costUsd ? { costUsd } : {}) })
      } catch (err) {
        console.error('[proactive] could not record:', (err as Error).message)
      }
    },
    notify: (sg) => {
      if (inQuietHours(getProactiveSettings(), new Date())) return
      notify(mainWindow, getNotificationsEnabled(), `Suggestion from \u201c${sg.taskName}\u201d`, sg.title, () => {
        showWindow()
        sendMenuCommand('show-today')
      })
    },
    onChange: notifyAccountChanged
  })
  return proactiveInstance
}

/** Connectors on this Mac (Stage 15). Their secrets are encrypted with the Keychain, like the sign-in session. */
function connectors(): ConnectorManager {
  if (!connectorManager) {
    const userData = app.getPath('userData')
    connectorManager = new ConnectorManager({
      store: new ConnectorStore(
        join(userData, 'connectors.json'),
        new EncryptedSessionStore(join(userData, 'connector-secrets.json'), {
          available: () => safeStorage.isEncryptionAvailable(),
          encrypt: (t) => safeStorage.encryptString(t),
          decrypt: (d) => safeStorage.decryptString(d)
        })
      ),
      version: app.getVersion(),
      path: () => process.env.PATH,
      openExternal: (url) => shell.openExternal(url),
      confirm,
      onChange: notifyAccountChanged,
      guardrails: () => (currentTeam() && teamSettingsCache ? teamSettingsCache.guardrails : null),
      team: currentTeam,
      teamData: () => teamData
    })
  }
  return connectorManager
}
let watchedTeam: string | null = null
let teamRefresh: NodeJS.Timeout | null = null
const livePusher = new LivePusher(LIVE_PUSH_MS, (err) => console.error('[share] could not push:', (err as Error).message))

function currentTeam(): TeamSummary | null {
  const a = account?.state()
  return a?.teams.find((t) => t.id === a.currentTeamId) ?? null
}

function sendSharedChanged(sharedId: string | null): void {
  const wc = mainWindow?.webContents
  if (wc && !wc.isDestroyed()) wc.send(IPC.sharedChanged, sharedId)
}

/** Reload the current team's projects and shared chats (debounced), and tidy local share marks. */
function scheduleTeamRefresh(): void {
  if (teamRefresh) clearTimeout(teamRefresh)
  teamRefresh = setTimeout(() => void refreshTeamData(), 200)
}

async function refreshTeamData(): Promise<void> {
  teamRefresh = null
  const team = currentTeam()
  if (!teamData || !team) {
    teamProjects = []
    teamShared = []
    teamSettingsCache = null
    teamSkillRows = []
    myBudget = null
    teamProfileRows = []
    teamProfilesProblem = null
    teamTaskRows = []
    teamTasksProblem = null
    liveStatus = null
    await loadMentions()
    stopHosting()
    teamData?.watchTeam(null, () => {})
    watchedTeam = null
    notifyAccountChanged()
    return
  }
  try {
    ;[teamProjects, teamShared, teamSettingsCache, teamSkillRows, myBudget] = await Promise.all([
      teamData.projects(team.id, team.role, getProjectFolders()),
      teamData.sharedChats(team.id, team.role),
      teamData.settings(team.id, team.role),
      teamData.teamSkills(team.id),
      teamData.myBudget(team.id)
    ])
    teamLoadedAt = Date.now()
    void syncTeamSkills(team.id)
    void syncUsage(team.id)
    await loadTeamProfiles()
    await loadTeamPages()
    await loadTeamTasks()
    await loadTeamWorkflows()
    await loadLiveStatus()
    await loadMentions()
    void resumeHosting()
    await connectors()
      .refreshTeam()
      .catch((err) => console.error('[connectors] could not load the team\u2019s:', (err as Error).message))
    const ids = chatStore().sharedIds()
    if (ids.length) {
      const existing = await teamData.existingShares(ids)
      chatStore().clearShares((sh) => existing.has(sh.sharedId))
    }
  } catch (err) {
    console.error('[team] could not load projects and shared chats:', (err as Error).message)
  }
  if (watchedTeam !== team.id) {
    watchedTeam = team.id
    teamData.watchTeam(team.id, () => {
      scheduleTeamRefresh()
      sendSharedChanged(null)
    })
  }
  notifyAccountChanged()
}

/** The project linked to `folder` on this Mac, if any. */
function projectFor(folder: string | null): Project | null {
  if (!folder) return null
  const real = safeRealpath(folder)
  return teamProjects.find((p) => p.localFolder && safeRealpath(p.localFolder) === real) ?? null
}

/** What the agent gets from the team: project and team instructions, and guardrails. */
function sessionContextFor(folder: string): SessionContext {
  const p = projectFor(folder)
  const team = currentTeam()
  return {
    project: p ? { name: p.name, instructions: p.instructions } : null,
    team: team && teamSettingsCache ? { name: team.name, instructions: teamSettingsCache.instructions } : null,
    guardrails: team && teamSettingsCache ? teamSettingsCache.guardrails : NO_GUARDRAILS,
    connectors: () => connectors().setup(),
    resolveProfile,
    web: getWebSettings(),
    email: emailContext(),
    data: chatDataContext(folder)
  }
}

/**
 * Stage 45: Data Studio's read-only data tools in chats, when they're on (and
 * the team hasn't turned connectors off). The tables load at the first use:
 * the folder's data files (as Data Studio lists them) and every import.
 */
function chatDataContext(folder: string): SessionContext['data'] {
  return () => (getDataTools() && !currentGuardrails().blockedTools.includes('Connectors') ? dataToolsServer(() => chatDataEngine(folder)) : null)
}

let chatData: { key: string; engine: Promise<DataEngine> } | null = null

async function chatDataEngine(folder: string): Promise<DataEngine> {
  const files = listDataFiles(folder)
    .filter((f) => f.size < 500 * 1024 ** 2)
    .slice(0, 50)
  const imports = importStore()
    .list()
    .filter((i) => importStore().latest(i.id))
  const entries = [...files.map((f) => f.path), ...imports.map((i) => `${IMPORT_PREFIX}${i.id}`)]
  // Load again only when the files or the imports' latest versions change.
  const key = JSON.stringify([folder, files, imports.map((i) => importStore().latest(i.id)?.path)])
  if (chatData?.key === key) return chatData.engine
  const old = chatData
  const engine = DataEngine.open(folder, entries, dataTemp(), (id) => importStore().latest(id))
  chatData = { key, engine }
  void old?.engine.then((e) => e.close(), () => {})
  engine.catch(() => {
    if (chatData?.engine === engine) chatData = null
  })
  return engine
}

/** Data imports (Stage 45): kept in the app's data folder, their header keys in the Keychain. */
let importStoreInstance: ImportStore | null = null
/** Stage 46: the app's log. */
let appLog: LogFile | null = null
let importSecrets: EncryptedSessionStore | null = null
/** Files chosen in the dialog this session (an import's file must come from there). */
const chosenImportFiles = new Set<string>()

function importSecretStore(): EncryptedSessionStore {
  importSecrets ??= new EncryptedSessionStore(join(app.getPath('userData'), 'import-secrets.json'), {
    available: () => safeStorage.isEncryptionAvailable(),
    encrypt: (t) => safeStorage.encryptString(t),
    decrypt: (d) => safeStorage.decryptString(d)
  })
  return importSecrets
}

function importStore(): ImportStore {
  importStoreInstance ??= new ImportStore(chatStore().database, {
    dir: join(app.getPath('userData'), 'imports'),
    tempDir: join(dataTemp(), 'imports'),
    webRules: () => webRules(currentGuardrails()),
    teamName: () => currentTeam()?.name,
    callConnector: (id, tool, args) => connectors().callReadOnly(id, tool, args),
    secret: (id) => importSecretStore().getItem(id)
  })
  return importStoreInstance
}

function teamSkillLibrary(teamId: string): SkillLibrary {
  return new SkillLibrary(join(skillsRoot(), 'teams', teamId), TEAM_PLUGIN_NAME)
}

/**
 * Bring this Mac's copy of the team's skills up to date: download what's new
 * or changed (checking each archive against its SHA-256), remove what the
 * team no longer publishes.
 */
async function syncTeamSkills(teamId: string): Promise<void> {
  if (!teamData || syncingSkills) return
  syncingSkills = true
  try {
    const lib = teamSkillLibrary(teamId)
    lib.ensure()
    const shas = getTeamSkillShas()
    const installed = new Set(lib.ids())
    for (const row of teamSkillRows) {
      const key = `${teamId}/${row.skillId}`
      if (shas[key] === row.sha256 && installed.has(row.skillId)) continue
      try {
        const data = await teamData.downloadSkill(teamId, row.skillId)
        if (sha256(data) !== row.sha256) throw new Error('its fingerprint doesn\u2019t match what the team published')
        lib.installArchive(row.skillId, data)
        shas[key] = row.sha256
      } catch (err) {
        console.error(`[team skills] could not install ${row.skillId}:`, (err as Error).message)
      }
    }
    for (const id of lib.ids()) {
      if (!teamSkillRows.some((r) => r.skillId === id)) {
        lib.remove(id)
        delete shas[`${teamId}/${id}`]
      }
    }
    setTeamSkillShas(shas)
  } finally {
    syncingSkills = false
    notifyAccountChanged()
  }
}

/** Report runs made while in this team that the team hasn't heard about yet. */
async function syncUsage(teamId: string): Promise<void> {
  if (!teamData) return
  try {
    const pending = chatStore().unsyncedUsage(teamId)
    await teamData.reportUsage(teamId, pending)
    chatStore().markUsageSynced(pending.map((u) => u.runId))
  } catch (err) {
    console.error('[usage] could not report:', (err as Error).message)
  }
}

function usageState(): UsageState {
  const team = currentTeam()
  const spend = chatStore().spendSince(monthStart(), team?.id ?? null)
  const budget = team ? myBudget : null
  return {
    monthSpend: spend,
    budget,
    teamName: team?.name ?? null,
    warning: budget !== null && spend >= budget * 0.8,
    blocked: budget !== null && spend >= budget
  }
}

const SIGNED_OUT = {
  configured: false,
  signedIn: false,
  email: null,
  displayName: null,
  userId: null,
  teams: [],
  currentTeamId: null,
  pending: null,
  error: null
} as const

function notifyAccountChanged(): void {
  const wc = mainWindow?.webContents
  if (wc && !wc.isDestroyed()) wc.send(IPC.accountChanged)
}

/** The host names of the built-in Supabase project and of one chosen in Settings (for the Settings window). */
function backendHosts(): { builtIn: string | null; custom: string | null } {
  const host = (c: { url: string } | null): string | null => (c ? new URL(c.url).host : null)
  const chosen = getBackendOverride()
  return { builtIn: host(builtInBackend()), custom: chosen ? host(parseBackendConfig(chosen.url, chosen.key)) : null }
}

/**
 * Switch to another Supabase project (or back to the built-in one, with null).
 * The sign-in and the chosen team belong to the old project, so they're
 * cleared first; then the app restarts with the new one.
 */
async function switchBackend(chosen: { url: string; key: string } | null): Promise<void> {
  try {
    await account?.signOut()
  } catch (err) {
    console.error('[backend] sign-out before switching projects failed:', (err as Error).message)
  }
  // Offline, the sign-out above can stop before forgetting the session: forget it here too.
  rmSync(join(app.getPath('userData'), 'session.json'), { force: true })
  setCurrentTeamId(null)
  setBackendOverride(chosen)
  app.relaunch()
  app.exit(0)
}

function startAccount(): void {
  const config = backendConfig(getBackendOverride())
  if (!config) return
  account = new AccountService({
    config,
    store: new EncryptedSessionStore(join(app.getPath('userData'), 'session.json'), {
      available: () => safeStorage.isEncryptionAvailable(),
      encrypt: (text) => safeStorage.encryptString(text),
      decrypt: (data) => safeStorage.decryptString(data)
    }),
    appVersion: app.getVersion(),
    openExternal: (url) => shell.openExternal(url),
    // The packaged app owns clippy://; development uses a listener on this Mac.
    redirectUrl: async () => {
      if (app.isPackaged) return `${LINK_SCHEME}://auth-callback`
      loopback ??= new LoopbackCallback((url) => {
        showWindow()
        void account?.handleCallback(url)
      })
      return loopback.start()
    },
    signInEnded: () => loopback?.stop(),
    getCurrentTeam: getCurrentTeamId,
    setCurrentTeam: setCurrentTeamId,
    onChange: () => {
      notifyAccountChanged()
      scheduleTeamRefresh()
    }
  })
  teamData = new TeamData(
    () => account!.supabase,
    () => account?.userId ?? null
  )
  void account.start().catch((err) => console.error('[account] could not start:', (err as Error).message))
}

function requireAccount(): AccountService {
  if (!account) throw new Error('Accounts aren\u2019t set up in this build. See docs/SUPABASE.md.')
  return account
}

/** Shown once in the UI after startup. */
let startupNotice: string | null = null

/** Capture the screen for the next message, after checking Screen Recording permission. */
async function takeScreenshot(): Promise<CaptureResult> {
  if (capturing) return { ok: false, reason: 'failed', message: 'A capture is already in progress.' }
  const before = screenPermission()
  if (before === 'denied' || before === 'restricted') return { ok: false, reason: 'permission', permission: before }
  capturing = true
  try {
    const shot = await captureScreen(mainWindow)
    // On first use macOS asks for permission, and until it's given the capture shows only the desktop.
    const after = screenPermission()
    if (after !== 'granted' && after !== 'unknown') return { ok: false, reason: 'permission', permission: after }
    const name = `Screenshot ${new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
    const attachment = attachments.add(shot.png, { name, width: shot.width, height: shot.height, thumbnail: shot.thumbnail })
    return { ok: true, attachment }
  } catch (err) {
    return { ok: false, reason: 'failed', message: err instanceof Error ? err.message : String(err) }
  } finally {
    capturing = false
  }
}

/** The global shortcut: capture from any app, then bring this window forward with the screenshot attached. */
async function onCaptureShortcut(): Promise<void> {
  const result = await takeScreenshot()
  if (!mainWindow || mainWindow.isDestroyed()) createWindow()
  const win = mainWindow
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  app.focus({ steal: true })
  win.focus()
  const send = (): void => {
    if (!win.isDestroyed()) win.webContents.send(IPC.captured, result)
  }
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', send)
  else send()
}

let registeredShortcut = ''


/** Stage 31: the app is showing what stops it from starting (no normal IPC yet). */
let startupMode = false
let startupList: StartupProblem[] = []

function dbPath(): string {
  return join(app.getPath('userData'), 'chats.sqlite')
}

function backupsDir(): string {
  return join(app.getPath('userData'), 'backups')
}

/** What would stop a normal start: the data folder, the database, the build's Supabase settings. */
function startupProblems(): StartupProblem[] {
  const simulate = !app.isPackaged ? process.env[SIMULATE_ENV] : undefined
  if (simulate === 'data-folder') return [{ kind: 'data-folder', path: app.getPath('userData'), message: 'EACCES: permission denied (simulated)' }]
  if (simulate === 'database') return [{ kind: 'database', path: dbPath(), message: 'database disk image is malformed (simulated)' }]
  if (simulate === 'supabase-secret') return [{ kind: 'supabase-secret' }]
  if (simulate === 'supabase-invalid') return [{ kind: 'supabase-invalid', message: 'The Supabase address isn\u2019t a web address. (simulated)' }]
  const out: StartupProblem[] = []
  const folder = dataFolderProblem(app.getPath('userData'))
  if (folder) return [folder]
  const db = databaseProblem(dbPath())
  if (db) out.push({ kind: 'database', path: dbPath(), message: db })
  // A usable project chosen in Settings replaces the built-in one, so the built-in one's problems don't matter.
  const chosen = getBackendOverride()
  const supa = chosen && parseBackendConfig(chosen.url, chosen.key) ? null : supabaseProblem(import.meta.env.MAIN_VITE_SUPABASE_URL, import.meta.env.MAIN_VITE_SUPABASE_ANON_KEY)
  if (supa) out.push(supa)
  return out
}

/** Show the configuration-error screen, with only what it needs. */
function showStartupProblems(problems: StartupProblem[]): void {
  startupMode = true
  startupList = problems
  const only = <A extends unknown[], R>(channel: string, fn: (...args: A) => R | Promise<R>): void => {
    ipcMain.handle(channel, (event: IpcMainInvokeEvent, ...args: unknown[]) => {
      if (!isTrustedSender(event, mainWindow?.webContents ?? null)) throw new Error('Request rejected: unknown sender.')
      return fn(...(args as A))
    })
  }
  only(IPC.startupProblems, () => ({ problems: startupList, backups: listBackups(backupsDir()), dataFolder: app.getPath('userData') }))
  only(IPC.startupRestore, async (name: unknown) => {
    if (typeof name !== 'string') throw new Error('Choose a backup.')
    const ok = await confirm('Restore this backup?', `Chats from after ${name.replace(/^chats-|\.sqlite$/g, '')} are lost. The damaged file is kept beside it, renamed.`, 'Restore')
    if (!ok) return false
    restoreBackup(backupsDir(), name, dbPath())
    app.relaunch()
    app.exit(0)
    return true
  })
  only(IPC.startupContinue, () => {
    if (!canContinue(startupList)) throw new Error('This has to be fixed first.')
    const win = mainWindow
    mainWindow = null
    win?.destroy()
    normalStart()
  })
  only(IPC.startupRetry, () => {
    app.relaunch()
    app.exit(0)
  })
  only(IPC.startupRevealData, () => void shell.openPath(app.getPath('userData')))
  only(IPC.startupQuit, () => app.quit())
  createWindow('config-error')
}

/** Back the chat database up if it's due (daily; the last seven are kept). */
async function runBackup(): Promise<void> {
  try {
    const made = await backupIfDue(chatStore().database, backupsDir())
    if (made) notifyAccountChanged()
  } catch (err) {
    console.error('[backups] could not back up:', (err as Error).message)
  }
}

/** Whether the Anthropic API can be reached (Stage 31). */
let connectivityMonitor: Connectivity | null = null
function connectivity(): Connectivity {
  connectivityMonitor ??= new Connectivity(
    async () => {
      if (!net.isOnline()) return false
      const abort = new AbortController()
      const timer = setTimeout(() => abort.abort(), 6000)
      try {
        // Any answer at all (even "unauthorised") means the API is reachable.
        await net.fetch('https://api.anthropic.com/v1/models', { method: 'HEAD', signal: abort.signal })
        return true
      } catch {
        return false
      } finally {
        clearTimeout(timer)
      }
    },
    () => notifyAccountChanged()
  )
  return connectivityMonitor
}

/** Git's installer (Stage 31): running, until git appears. */
let gitInstalling = false

/** The app's normal start, once nothing stops it (Stage 31). */
function normalStart(): void {
  startupMode = false
  // Speech model files for the window, from the app's data folder only.
  protocol.handle(MODEL_SCHEME, async (request) => {
    const url = new URL(request.url)
    const file = url.host === 'models' ? voiceModels().fileFor(VOICE_MODELS, url.pathname) : null
    if (!file) return new Response('Not found', { status: 404 })
    const res = await net.fetch(pathToFileURL(file).toString())
    const headers = new Headers(res.headers)
    headers.set('Access-Control-Allow-Origin', '*')
    return new Response(res.body, { status: res.status, headers })
  })
  registerVoiceShortcut(getVoiceSettings().shortcut)
  registerSummon(getSummonShortcut())
  // A new install has nothing new to announce.
  if (getLastSeenVersion() === null && !isOnboarded() && !getWorkingFolder()) setLastSeenVersion(app.getVersion())
  registerIpc()
  buildAppMenu(sendMenuCommand)
  createWindow()
  createTray(sendMenuCommand, showWindow)
  startAccount()
  // Scheduled tasks: tidy runs cut off by quitting, then check every 30 s and on waking.
  taskStore().settleUnfinished()
  setTimeout(() => runner().tick(), 5000)
  // Watchers (Stage 33): each checks on its own interval; none exist until you add one.
  proactive().start()
  setTimeout(() => void proactive().tick(), 20_000)
  setInterval(() => {
    runner().tick()
    syncTriggers()
  }, 30_000)
  syncTriggers()
  powerMonitor.on('resume', () => setTimeout(() => runner().tick(), 3000))
  powerMonitor.on('unlock-screen', () => runner().tick())
  for (const url of pendingCallbacks.splice(0)) void account?.handleCallback(url)
  for (const link of pendingLinks.splice(0)) {
    const wc = mainWindow?.webContents
    wc?.once('did-finish-load', () => wc.send(IPC.deepLink, link))
  }
  registerShortcut(getCaptureShortcut())
  // Daily backups of the chat database (Stage 31), and knowing when we're offline.
  void runBackup()
  setInterval(() => void runBackup(), 6 * 60 * 60 * 1000)
  // Data imports on a schedule (Stage 45), while the app is open.
  setInterval(() => void importStore().tick().catch((err) => console.error('[imports]', (err as Error).message)), 60_000)
  setTimeout(() => void importStore().tick().catch(() => {}), 30_000)
  connectivity().check()
  powerMonitor.on('resume', () => void connectivity().check())
}

function registerShortcut(accelerator: string): boolean {
  // Only the capture shortcut: computer use registers Esc while it runs.
  if (registeredShortcut) globalShortcut.unregister(registeredShortcut)
  registeredShortcut = ''
  shortcutActive = false
  if (!accelerator) return true
  try {
    shortcutActive = globalShortcut.register(accelerator, () => void onCaptureShortcut())
    if (shortcutActive) registeredShortcut = accelerator
  } catch {
    shortcutActive = false
  }
  return shortcutActive
}

function skills(): SkillLibrary {
  if (!skillLibrary) {
    skillLibrary = new SkillLibrary(skillsRoot())
    skillLibrary.ensure()
  }
  return skillLibrary
}

/** SDK names of the skills that are on (and still in the library). */
/** Personal skills that are on, plus every skill the current team publishes. */
function skillSet(): SkillSet {
  const names = skills().sdkNames(getEnabledSkills())
  const pluginDirs = names.length ? [skills().root] : []
  const team = currentTeam()
  if (team) {
    const lib = teamSkillLibrary(team.id)
    const teamNames = lib.sdkNames(lib.ids())
    if (teamNames.length) {
      names.push(...teamNames)
      pluginDirs.push(lib.root)
    }
  }
  return { names, pluginDirs }
}

function chatStore(): ChatStore {
  store ??= new ChatStore(join(app.getPath('userData'), 'chats.sqlite'))
  return store
}

function newSession(folder: string, resume?: ConstructorParameters<typeof AgentSession>[5]): AgentSession {
  const controller = new ComputerController({
    input: macInput(),
    capture: capturePrimary,
    settings: getComputerSettings,
    ownPid: process.pid,
    sending: (busy) => computerRuntime().sending(busy)
  })
  const s = new AgentSession(
    folder,
    getApprovalMode,
    getShellSettings,
    skillSet,
    () => ({
      ...sessionContextFor(folder),
      // Computer use (Stage 25): only when it's on and the helper is in this build.
      computer: () => (getComputerSettings().enabled && macInput().available ? computerServer(controller) : null)
    }),
    resume
  )
  computerControllers.set(s, controller)
  return s
}

/** Computer use (Stage 25): the input helper, each chat's controller, and the on-screen panel. */
let macInputHelper: MacInput | null = null
const computerControllers = new WeakMap<AgentSession, ComputerController>()
let computerRuntimeInstance: ComputerRuntime | null = null

function macInput(): MacInput {
  macInputHelper ??= new MacInput(helperPath(app.isPackaged, process.resourcesPath, app.getAppPath()))
  return macInputHelper
}

function computerRuntime(): ComputerRuntime {
  computerRuntimeInstance ??= new ComputerRuntime({
    mainWindow: () => mainWindow,
    preload: join(here, '../preload/index.cjs'),
    harden: hardenWindow,
    load: (win, hash) => {
      const devUrl = process.env.ELECTRON_RENDERER_URL
      if (!app.isPackaged && devUrl) void win.loadURL(`${devUrl}#${hash}`)
      else void win.loadFile(join(here, '../renderer/index.html'), { hash })
    },
    stop: () => void session?.stop(),
    broadcast: (st) => {
      for (const wc of [mainWindow?.webContents, computerRuntimeInstance?.overlayContents]) {
        if (wc && !wc.isDestroyed()) wc.send(IPC.computerOverlay, st)
      }
    }
  })
  return computerRuntimeInstance
}

/** Voice (Stage 26): downloaded speech models, and the talk shortcut. */
let voiceModelStore: VoiceModels | null = null
let voiceShortcut = ''
let voiceShortcutActive = false
let voiceStateTimer: NodeJS.Timeout | null = null

function voiceModels(): VoiceModels {
  voiceModelStore ??= new VoiceModels(join(app.getPath('userData'), 'voice-models'), (url, init) => net.fetch(url, init), () => {
    // Progress arrives often: refresh the window's state at most a few times a second.
    if (voiceStateTimer) return
    voiceStateTimer = setTimeout(() => {
      voiceStateTimer = null
      notifyAccountChanged()
    }, 250)
  })
  return voiceModelStore
}

function microphoneStatus(): ScreenPermission {
  if (process.platform !== 'darwin') return 'granted'
  try {
    const s = systemPreferences.getMediaAccessStatus('microphone')
    return s === 'granted' || s === 'denied' || s === 'not-determined' || s === 'restricted' ? s : 'unknown'
  } catch {
    return 'unknown'
  }
}

/** The talk shortcut from any app: tell the window to start or stop. */
function registerVoiceShortcut(accelerator: string): boolean {
  if (voiceShortcut) globalShortcut.unregister(voiceShortcut)
  voiceShortcut = ''
  voiceShortcutActive = false
  if (!accelerator) return true
  try {
    voiceShortcutActive = globalShortcut.register(accelerator, () => {
      const wc = mainWindow?.webContents
      if (wc && !wc.isDestroyed()) wc.send(IPC.voiceShortcut)
    })
    if (voiceShortcutActive) voiceShortcut = accelerator
  } catch {
    voiceShortcutActive = false
  }
  return voiceShortcutActive
}

/** The summon shortcut (Stage 29): Clippy forward with the message box focused, or hidden again. */
let summonShortcut = ''
let summonActive = false

function registerSummon(accelerator: string): boolean {
  if (summonShortcut) globalShortcut.unregister(summonShortcut)
  summonShortcut = ''
  summonActive = false
  if (!accelerator) return true
  try {
    summonActive = globalShortcut.register(accelerator, () => {
      const win = mainWindow
      if (win && !win.isDestroyed() && win.isVisible() && win.isFocused()) {
        if (process.platform === 'darwin') app.hide()
        else win.minimize()
        return
      }
      showWindow()
      const wc = mainWindow?.webContents
      if (wc && !wc.isDestroyed()) wc.send(IPC.focusMessage)
    })
    if (summonActive) summonShortcut = accelerator
  } catch {
    summonActive = false
  }
  return summonActive
}

function accessibilityTrusted(): boolean {
  try {
    return process.platform === 'darwin' ? systemPreferences.isTrustedAccessibilityClient(false) : false
  } catch {
    return false
  }
}

/** Keep the floating panel in step with the run's computer-use calls. */
function trackComputer(event: AgentEvent): void {
  if (event.kind === 'tool-call' && computerAction(event.name)) computerRuntime().update({ status: event.label, pending: null })
  else if (event.kind === 'approval-request' && computerAction(event.name)) {
    computerRuntime().update({ status: 'Waiting for your approval', pending: { approvalId: event.approvalId, label: event.label } })
  } else if (event.kind === 'approval-resolved' && computerRuntime().current.pending?.approvalId === event.approvalId) {
    computerRuntime().update({ status: event.outcome === 'approved' || event.outcome === 'edited' ? 'Working\u2026' : 'Not approved', pending: null })
  } else if (event.kind === 'done') computerRuntime().end()
}

/** A recorder for a chat in `folder` that also pushes changes of shared chats to the team. */
function newRecorder(folder: string): ChatRecorder {
  return new ChatRecorder(chatStore(), folder, (chatId, seq, turn, turnCount, final) => {
    if (!teamData || !chatStore().getShare(chatId)) return
    livePusher.push(chatId, () => pushSharedTurn(chatId, seq, turn, turnCount), final)
  })
}

async function pushSharedTurn(chatId: string, seq: number, turn: Turn, turnCount: number): Promise<void> {
  const share = chatStore().getShare(chatId)
  if (!share || !teamData) return
  const stillShared = await teamData.pushTurn(share.sharedId, seq, turn, turnCount)
  if (!stillShared) {
    // Unshared elsewhere, or taken down by an admin: stop sharing locally too.
    chatStore().setShare(chatId, null)
    notifyAccountChanged()
  }
}

/** Switch the working folder: a new chat, and a new files panel. */
function switchFolder(folder: string): void {
  setWorkingFolder(folder)
  session = null
  recorder = null
  files = null
  watcher?.close()
  watcher = null
}

/** The open chat's session, starting a new chat if there isn't one for this folder. */
function currentSession(): AgentSession | null {
  const folder = getWorkingFolder()
  if (!folder) return null
  if (!session || session.workingFolder !== folder) {
    session = newSession(folder)
    recorder = newRecorder(folder)
  }
  return session
}

function currentRecorder(): ChatRecorder | null {
  currentSession()
  return recorder
}

function folderFiles(): FolderFiles {
  const folder = getWorkingFolder()
  if (!folder) throw new Error('Choose a working folder first.')
  if (!files || files.root !== safeRealpath(folder)) {
    files = new FolderFiles(folder)
    watchFolder(files.root)
  }
  return files
}

function safeRealpath(p: string): string {
  try {
    return realpathSync.native(p)
  } catch {
    return p
  }
}

/** Tell the UI (debounced) when anything in the working folder changes. */
function watchFolder(root: string): void {
  watcher?.close()
  let timer: NodeJS.Timeout | null = null
  try {
    watcher = watch(root, { recursive: true }, () => {
      if (timer) return
      timer = setTimeout(() => {
        timer = null
        const wc = mainWindow?.webContents
        if (wc && !wc.isDestroyed()) wc.send(IPC.filesChanged)
      }, 250)
    })
    watcher.on('error', () => watcher?.close())
  } catch {
    watcher = null
  }
}

async function thumbnail(absPath: string): Promise<string | null> {
  const img = await nativeImage.createThumbnailFromPath(absPath, { width: 640, height: 820 })
  return img.isEmpty() ? null : img.toDataURL()
}

async function confirm(message: string, detail: string, action: string): Promise<boolean> {
  const opts = { type: 'warning' as const, buttons: [action, 'Cancel'], defaultId: 1, cancelId: 1, message, detail }
  const { response } = mainWindow ? await dialog.showMessageBox(mainWindow, opts) : await dialog.showMessageBox(opts)
  return response === 0
}

function state(): AppState {
  const { key, source } = getApiKey()
  return {
    appName: APP_NAME,
    folder: getWorkingFolder(),
    key: { hasKey: Boolean(key), source, canStore: canStoreKey() },
    running: session?.running ?? false,
    approvalMode: getApprovalMode(),
    alwaysAllowed: session?.alwaysAllowed ?? [],
    modes: session?.chatModes ?? { plan: false, safe: false },
    shell: getShellSettings(),
    web: getWebSettings(),
    voice: {
      settings: getVoiceSettings(),
      status: voiceModels().status(voiceModel(getVoiceSettings().model)),
      microphone: microphoneStatus(),
      shortcutActive: voiceShortcutActive
    },
    computer: {
      settings: getComputerSettings(),
      available: macInput().available,
      alwaysBlocked: ALWAYS_BLOCKED.map((b) => b.name),
      permissions: { screen: screenPermission(), accessibility: accessibilityTrusted() }
    },
    chats: getWorkingFolder() ? chatStore().listChats(getWorkingFolder()!) : [],
    chatId: recorder?.chatId ?? null,
    skillsOn: skills().list(getEnabledSkills()).filter((s) => s.enabled).length,
    capture: { shortcut: getCaptureShortcut(), shortcutActive, permission: screenPermission() },
    startupNotice,
    account: account?.state() ?? { ...SIGNED_OUT, teams: [] },
    backend: backendHosts(),
    update: account?.update ?? null,
    projects: teamProjects,
    currentProjectId: projectFor(getWorkingFolder())?.id ?? null,
    shared: teamShared,
    teamSettings: currentTeam() ? teamSettingsCache : null,
    teamSkills: currentTeam()
      ? teamSkillRows.map((row) => ({
          skillId: row.skillId,
          name: row.name,
          description: row.description,
          sizeBytes: row.sizeBytes,
          updatedAt: row.updatedAt,
          installed: getTeamSkillShas()[`${currentTeam()!.id}/${row.skillId}`] === row.sha256
        }))
      : [],
    usage: usageState(),
    connectors: connectors().info(),
    mail: { providers: mailAccounts().info(), access: getMailSettings().access },
    proactive: {
      settings: getProactiveSettings(),
      watchers: proactive().info(),
      suggestions: suggestions()
        .list()
        .filter((sg) => sg.status === 'new'),
      usedToday: proactive().usedToday().used,
      quietNow: inQuietHours(getProactiveSettings(), new Date())
    },
    tasks: taskStore()
      .list()
      .map(({ createdAt: _created, ...t }) => t),
    backgroundChatIds: [...backgrounds.keys()],
    lastSeenVersion: getLastSeenVersion(),
    network: connectivityMonitor?.current ?? { online: true, since: null },
    teamLoadedAt,
    gitTools: { installed: gitAvailable(), installing: gitInstalling },
    backups: listBackups(backupsDir()).map((b) => ({ name: b.name, at: b.at, size: b.size })),
    pinnedChats: chatStore().pinnedChats(),
    summon: { shortcut: summonShortcut || getSummonShortcut(), active: summonActive },
    tasksWaiting: taskRunner?.waiting ?? [],
    teamConnectors: currentTeam() ? connectors().teamInfo() : [],
    teamTasks: teamTasksState(),
    live: {
      status: currentTeam() ? liveStatus : null,
      hosting: liveHosting && recorder?.chatId === liveHosting.chatId ? liveHosting.host.info : null,
      presence: liveHosting && livePresence?.sharedId === liveHosting.host.sharedId ? livePresence.list : []
    },
    mentions: currentTeam() ? mentionsState : null,
    workflows: workflowsInfo(),
    workflowsProblem: currentTeam() ? teamWorkflowsProblem : null,
    workflowRunning: workflowActive && workflowActive.session === session ? { name: workflowActive.name } : null,
    profiles: profilesInfo(),
    chatProfileRef: session?.profileRef ?? null,
    chatModel: session?.model ?? null,
    chatForkedFrom: recorder?.chatId ? chatStore().forkedFrom(recorder.chatId) : null,
    canPublishProfiles: Boolean(currentTeam() && (currentTeam()!.role === 'owner' || currentTeam()!.role === 'admin')),
    teamProfilesProblem: currentTeam() ? teamProfilesProblem : null,
    // Existing users (key and folder already set) skip first-run setup.
    firstRun: !isOnboarded() && !(Boolean(key) && Boolean(getWorkingFolder())),
    desktop: {
      theme: getTheme(),
      notifications: getNotificationsEnabled(),
      openAtLogin: app.getLoginItemSettings().openAtLogin,
      vibrancy: process.platform === 'darwin' && getVibrancy(),
      version: app.getVersion(),
      dataFolder: app.getPath('userData')
    }
  }
}

/** Bring the main window forward, creating it if it was closed. */
function showWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) createWindow()
  const win = mainWindow
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

/** Links that arrived before the window was ready. */
const pendingLinks: DeepLink[] = []
const pendingCallbacks: string[] = []

/** A clippy:// link: hand it to the UI (after it has loaded). */
function openDeepLink(url: string): void {
  const link = parseDeepLink(url)
  if (!link) return
  // Sign-in callbacks are handled here, never passed to the UI.
  if (link.kind === 'auth-callback') {
    if (app.isReady()) {
      showWindow()
      void account?.handleCallback(link.url)
    } else pendingCallbacks.push(link.url)
    return
  }
  if (!app.isReady()) {
    pendingLinks.push(link)
    return
  }
  showWindow()
  const wc = mainWindow?.webContents
  if (!wc || wc.isDestroyed()) return
  if (wc.isLoading()) wc.once('did-finish-load', () => wc.send(IPC.deepLink, link))
  else wc.send(IPC.deepLink, link)
}

/** A command from the app menu or the menu-bar icon, handled by the UI. */
function sendMenuCommand(command: MenuCommand): void {
  showWindow()
  const wc = mainWindow?.webContents
  if (!wc || wc.isDestroyed()) return
  if (wc.isLoading()) wc.once('did-finish-load', () => wc.send(IPC.menuCommand, command))
  else wc.send(IPC.menuCommand, command)
}

function chatTitle(r: ChatRecorder): string {
  const folder = getWorkingFolder()
  const id = r.chatId
  return (folder && id && chatStore().listChats(folder).find((c) => c.id === id)?.title) || APP_NAME
}

/** Notify (when the window isn't in front) about events that need the user. */
function notifyFor(event: AgentEvent, r: ChatRecorder): void {
  const enabled = getNotificationsEnabled()
  if (event.kind === 'approval-request') {
    const title =
      event.name === 'ExitPlanMode' ? 'Plan ready for review' : event.name === 'SandboxNetworkAccess' ? 'Network access requested' : 'Approval needed'
    notify(mainWindow, enabled, title, `${event.label} \u2014 ${chatTitle(r)}`, showWindow)
  } else if (event.kind === 'done' && !event.stopped) {
    notify(mainWindow, enabled, event.ok ? 'Finished' : 'Finished with an error', chatTitle(r), showWindow)
  }
}

/** Record what a finished run cost, and report it to the team (if in one). */
function recordUsage(event: Extract<AgentEvent, { kind: 'done' }>, r: ChatRecorder): void {
  const team = currentTeam()
  try {
    chatStore().recordUsage({
      runId: event.turnId,
      chatId: r.chatId,
      teamId: team?.id ?? null,
      costUsd: event.costUsd,
      inputTokens: event.inputTokens,
      outputTokens: event.outputTokens,
      at: Date.now(),
      model: r.turns.find((t) => t.id === event.turnId)?.model ?? null
    })
    if (event.modelCosts && Object.keys(event.modelCosts).length) chatStore().recordModelUsage(event.turnId, event.modelCosts)
  } catch (err) {
    console.error('[usage] could not record:', (err as Error).message)
  }
  if (team) void syncUsage(team.id)
}

/** Send an agent event to the UI, and record it in the open chat. */
function emitFor(s: AgentSession, r: ChatRecorder): (event: AgentEvent) => void {
  return (event) => {
    try {
      r.event(event, s.sdkSessionId)
    } catch (err) {
      console.error('[chats] could not save:', err)
    }
    notifyFor(event, r)
    trackComputer(event)
    if (liveHosting && r.chatId === liveHosting.chatId) liveHosting.host.onEvent(event)
    if (event.kind === 'done' && (event.costUsd > 0 || event.inputTokens > 0)) recordUsage(event, r)
    const wc = mainWindow?.webContents
    if (wc && !wc.isDestroyed()) wc.send(IPC.event, eventForWindow(event))
  }
}

/**
 * Where profile tests run: one empty folder per test, kept until the next run.
 * Not in the app's data folder, which shell commands can't read.
 */
function profileTestsRoot(): string {
  return join(app.getPath('temp'), `${APP_NAME} profile tests`)
}

/** Data Studio (Stage 37): the engine with the open folder's chosen files, and saved queries. */
let dataSession: { folder: string; files: string[]; engine: DataEngine } | null = null
let dataAgentStop: AbortController | null = null
const dataRefreshing = new Set<string>()

function queryStore(): QueryStore {
  return new QueryStore(chatStore().database)
}

function dataTemp(): string {
  return join(app.getPath('temp'), `${APP_NAME} data`)
}

/** Data files in the working folder (not hidden, not in node_modules), up to MAX_FILES. */
function listDataFiles(folder: string): DataFile[] {
  const out: DataFile[] = []
  const walk = (dir: string, rel: string, depth: number): void => {
    if (depth > 6 || out.length >= MAX_FILES) return
    let entries: import('node:fs').Dirent[]
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (out.length >= MAX_FILES) return
      if (e.name.startsWith('.') || e.name === 'node_modules') continue
      const r = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) walk(join(dir, e.name), r, depth + 1)
      else if (e.isFile() && dataKind(e.name)) {
        try {
          out.push({ path: r, size: statSync(join(dir, e.name)).size })
        } catch {
          // gone
        }
      }
    }
  }
  walk(folder, '', 0)
  return out
}

/** Run a saved query for its Today widget, with its own engine, and keep the result. */
async function refreshSavedQuery(id: string): Promise<void> {
  const q = queryStore().get(id)
  if (!q || !q.widget || dataRefreshing.has(id)) return
  dataRefreshing.add(id)
  let engine: DataEngine | null = null
  try {
    engine = await DataEngine.open(q.folder, q.files, dataTemp(), (id) => importStore().latest(id))
    const r = await engine.query(q.sql)
    const w = widgetFor(q.widget, r, q.name)
    queryStore().setResult(id, 'result' in w ? w.result : null, 'error' in w ? w.error : null)
  } catch (err) {
    queryStore().setResult(id, null, (err as Error).message.slice(0, 500))
  } finally {
    engine?.close()
    dataRefreshing.delete(id)
  }
}

/** Live shared chats (Stage 42): the team's switch, the chat you host, and who's there. */
let liveStatus: 'not-set-up' | 'off' | 'on' | null = null
let liveHosting: { chatId: string; host: LiveHost } | null = null
let livePresence: { sharedId: string; list: { userId: string; name: string; typing: boolean }[] } | null = null
let liveTimer: NodeJS.Timeout | null = null

/** Stage 43: unread mentions and replies in the current team (null before the database update). */
let mentionsState: { unread: number } | null = null
let watchedNotes: string | null = null

async function loadMentions(): Promise<void> {
  const team = currentTeam()
  const who = me()
  if (!teamData || !team || !who) {
    mentionsState = null
    teamData?.watchNotifications(null, () => {})
    watchedNotes = null
    return
  }
  try {
    const list = await teamData.notifications(team.id)
    mentionsState = list === 'missing' ? null : { unread: list.filter((n) => !n.read).length }
  } catch (err) {
    console.error('[threads] could not load notifications:', (err as Error).message)
  }
  if (mentionsState && watchedNotes !== who.userId) {
    watchedNotes = who.userId
    teamData.watchNotifications(who.userId, () => void loadMentions().then(notifyAccountChanged))
  }
}

async function loadLiveStatus(): Promise<void> {
  const team = currentTeam()
  if (!teamData || !team) {
    liveStatus = null
    return
  }
  try {
    const on = await teamData.liveEnabled(team.id)
    liveStatus = on === 'missing' ? 'not-set-up' : on ? 'on' : 'off'
  } catch {
    liveStatus = 'not-set-up'
  }
}

function me(): { userId: string; name: string } | null {
  const a = account?.state()
  return a?.userId ? { userId: a.userId, name: a.displayName || a.email || 'Someone' } : null
}

/** Whether a connector tool only reads (from its last test), or null for other tools. */
function connectorToolReadOnly(tool: string): boolean | null {
  const m = /^mcp__([a-z0-9-]+)__(.+)$/.exec(tool)
  if (!m || m[1] === 'email' || m[1] === 'computer') return null
  // Stage 45: the data tools only read.
  if (m[1] === DATA_SERVER) return (DATA_TOOLS as readonly string[]).includes(m[2]!)
  const c = connectors().info().find((x) => x.def.id === m[1])
  return c?.tools.find((t) => t.name === m[2])?.readOnly ?? false
}

function sendLiveChanged(sharedId: string): void {
  const wc = mainWindow?.webContents
  if (wc && !wc.isDestroyed()) wc.send(IPC.liveChanged, { sharedId, presence: livePresence?.sharedId === sharedId ? livePresence.list : [] })
}

/** Start hosting the live chat behind a local chat (it must be one of yours, shared and live). */
function hostLive(chatId: string, sharedId: string): void {
  if (liveHosting?.host.sharedId === sharedId || !teamData) return
  stopHosting()
  const data = teamData
  const host = new LiveHost(sharedId, {
    api: data,
    blocked: () => {
      if (recorder?.chatId !== chatId) return 'The host has another chat open.'
      if (!session || session.running) return 'The agent is busy.'
      if (workflowActive) return 'A workflow is running.'
      if (!getApiKey().key) return 'No API key.'
      if (usageState().blocked) return 'The host\u2019s budget is reached.'
      return null
    },
    run: async (display, forAgent) => {
      const s = session!
      const r = recorder!
      const tid = randomUUID()
      r.userSent(tid, display, s.chatModes, [], undefined, profileLabel(s.profileRef))
      const wc = mainWindow?.webContents
      if (wc && !wc.isDestroyed()) wc.send(IPC.turnStarted, { turnId: tid, prompt: display, modes: s.chatModes, profile: profileLabel(s.profileRef)?.name ?? null })
      let ok = false
      await s.run(forAgent, getApiKey().key!, (e) => {
        if (e.kind === 'done') ok = e.ok && !e.stopped
        emitFor(s, r)(e)
      }, tid)
      return { turnId: tid, ok }
    },
    respond: (approvalId, decision, reason) => {
      const owner = session?.hasApproval(approvalId) ? session : null
      owner?.respondApproval(approvalId, decision === 'approve' ? { behavior: 'approve', alwaysAllow: false } : { behavior: 'reject', reason })
    },
    readOnly: connectorToolReadOnly,
    onChange: () => notifyAccountChanged()
  })
  liveHosting = { chatId, host }
  const who = me()
  data.watchLive(sharedId, who, (presence) => {
    livePresence = { sharedId, list: presence }
    void host.tick().catch((err) => console.error('[live] host:', (err as Error).message))
    sendLiveChanged(sharedId)
  })
  liveTimer = setInterval(() => void host.tick().catch((err) => console.error('[live] host:', (err as Error).message)), 4000)
  void host.tick().catch(() => {})
}

function stopHosting(): void {
  if (liveTimer) clearInterval(liveTimer)
  liveTimer = null
  if (liveHosting) teamData?.watchLive(null, null, () => {})
  liveHosting = null
  livePresence = null
}

/** If the open chat is a live chat you host, host it (after a restart, say). */
async function resumeHosting(): Promise<void> {
  const chatId = recorder?.chatId
  const share = chatId ? chatStore().getShare(chatId) : null
  if (!teamData || !share || liveHosting?.host.sharedId === share.sharedId || liveStatus !== 'on') return
  try {
    const info = await teamData.liveChat(share.sharedId)
    if (info?.mine) hostLive(chatId!, share.sharedId)
  } catch {
    // Not set up, or not reachable: nothing to host.
  }
}

/**
 * Run an SDK session function (Stage 39's forking) against the app's own
 * agent config folder, where its chats' transcripts are, not ~/.claude.
 */
async function withAgentConfig<T>(fn: () => Promise<T>): Promise<T> {
  const before = process.env.CLAUDE_CONFIG_DIR
  process.env.CLAUDE_CONFIG_DIR = agentConfigDir()
  try {
    return await fn()
  } finally {
    if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR
    else process.env.CLAUDE_CONFIG_DIR = before
  }
}

/** Where experiments and the playground run (Stage 36): empty folders, kept until the next run. */
function experimentsRoot(): string {
  return join(app.getPath('temp'), `${APP_NAME} experiments`)
}

/** A run nobody watches, in an empty folder: writes and sandboxed commands there are fine; anything else is refused. */
function unattendedSession(folder: string, profileRef: string | null, extra?: (ref: string) => ResolvedProfile | null): AgentSession {
  return new AgentSession(
    folder,
    getApprovalMode,
    getShellSettings,
    skillSet,
    () => ({
      ...sessionContextFor(folder),
      ...(extra ? { resolveProfile: (ref: string) => extra(ref) ?? resolveProfile(ref) } : {}),
      taskPolicy: { allowWrites: true, allowShell: true, allowConnectorChanges: false, allowWeb: true },
      unattended: true
    }),
    { sdkSessionId: null, modes: { plan: false, safe: false }, profileRef }
  )
}

/** Record what a test, experiment or playground run cost, under a label. */
function recordLabelledUsage(label: string, u: { costUsd: number; inputTokens: number; outputTokens: number; model: string | null }): void {
  if (!u.costUsd && !u.inputTokens) return
  try {
    chatStore().recordUsage({
      runId: randomUUID(),
      chatId: null,
      teamId: currentTeam()?.id ?? null,
      costUsd: u.costUsd,
      inputTokens: u.inputTokens,
      outputTokens: u.outputTokens,
      at: Date.now(),
      model: u.model,
      label
    })
  } catch (err) {
    console.error('[usage] could not record:', (err as Error).message)
  }
}

/** An experiment's or the playground's own profile: a reference nothing else uses. */
const SCRATCH_REF = 'mine:00000000-0000-4000-8000-0000000000e1'

const experimentsRunning = new Set<string>()

/** Folders the user has worked in (chats, tasks), that still exist, most recent first. */
function knownFolders(): string[] {
  const all = [...chatStore().chatFolders(), ...taskStore().list().map((t) => t.folder)]
  return [...new Set(all)].filter((f) => {
    try {
      return statSync(f).isDirectory()
    } catch {
      return false
    }
  })
}

/** /plan and /safe options for one message. */
function sendOptions(raw: unknown): SendOptions {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const out: SendOptions = {}
  for (const key of ['plan', 'safe', 'voice'] as const) {
    if (o[key] === undefined) continue
    if (typeof o[key] !== 'boolean') throw new Error('Invalid message options.')
    out[key] = o[key]
  }
  return out
}

/** A changed file's text now, for the Changes list (not for files too large to diff). */
function readChangedFile(ff: FolderFiles, rel: string): { exists: boolean; text: string | null; tooLarge: boolean } {
  let abs: string
  try {
    abs = ff.resolve(rel)
  } catch {
    return { exists: false, text: null, tooLarge: false }
  }
  try {
    const st = statSync(abs)
    if (!st.isFile()) return { exists: false, text: null, tooLarge: false }
    if (st.size > MAX_CHANGE_TEXT) return { exists: true, text: null, tooLarge: true }
    const text = readFileSync(abs, 'utf8')
    return { exists: true, text, tooLarge: text.includes('\0') }
  } catch {
    return { exists: false, text: null, tooLarge: false }
  }
}

/** How a file in an undo is named: relative to the working folder, or what it is. */
function changeLabel(folder: string, abs: string): string {
  if (abs === memoryFile()) return 'Memory'
  const plan = relative(plansDir(), abs)
  if (plan && !plan.startsWith('..') && !isAbsolute(plan)) return `Plan: ${plan}`
  // The file may be gone (a created file being removed), so resolve its folder.
  const real = join(safeRealpath(dirname(abs)), basename(abs))
  const rel = relative(safeRealpath(folder), real)
  return rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel : abs
}

function undoProblem(error: string | undefined): string {
  if (!error || /no file checkpoint/i.test(error)) {
    return 'There\u2019s nothing to undo for this message: it changed no files, or it was sent before undo was added (version 0.19).'
  }
  return `Couldn\u2019t undo: ${error}`
}

/** Register an IPC handler that only answers our own window. */
/** What the floating computer-use panel may ask for: its state, answering approvals, and stopping. */
const OVERLAY_CHANNELS: ReadonlySet<string> = new Set([IPC.computerOverlayState, IPC.respondApproval, IPC.stop])

function handle<A extends unknown[], R>(channel: string, fn: (...args: A) => R | Promise<R>): void {
  ipcMain.handle(channel, (event: IpcMainInvokeEvent, ...args: unknown[]) => {
    const fromOverlay = OVERLAY_CHANNELS.has(channel) && isTrustedSender(event, computerRuntimeInstance?.overlayContents ?? null)
    if (!fromOverlay && !isTrustedSender(event, mainWindow?.webContents ?? null)) {
      throw new Error('Request rejected: unknown sender.')
    }
    return fn(...(args as A))
  })
}

function registerIpc(): void {
  handle(IPC.getState, () => {
    const s = state()
    // The startup notice is shown once.
    startupNotice = null
    return s
  })

  const uuid = (v: unknown, what: string): string => {
    if (typeof v !== 'string' || !UUID.test(v)) throw new Error(`Invalid ${what}.`)
    return v
  }
  const inviteRole = (v: unknown): 'admin' | 'member' => {
    if (v !== 'admin' && v !== 'member') throw new Error('Invalid role.')
    return v
  }

  handle(IPC.signInWithEmail, async (email: unknown) => {
    if (typeof email !== 'string') throw new Error('Invalid email.')
    await requireAccount().signInWithEmail(email)
    return state()
  })

  handle(IPC.signInWithGoogle, async () => {
    await requireAccount().signInWithGoogle()
    return state()
  })

  handle(IPC.signInWithCompany, async (email: unknown) => {
    if (typeof email !== 'string') throw new Error('Invalid email.')
    await requireAccount().signInWithCompany(email)
    return state()
  })

  handle(IPC.cancelSignIn, () => {
    account?.cancelSignIn()
    return state()
  })

  handle(IPC.signOut, async () => {
    await requireAccount().signOut()
    return state()
  })

  handle(IPC.createTeam, async (name: unknown) => {
    if (typeof name !== 'string') throw new Error('Invalid team name.')
    await requireAccount().createTeam(name)
    return state()
  })

  handle(IPC.renameTeam, async (teamId: unknown, name: unknown) => {
    if (typeof name !== 'string') throw new Error('Invalid team name.')
    await requireAccount().renameTeam(uuid(teamId, 'team'), name)
    return state()
  })

  handle(IPC.selectTeam, async (teamId: unknown) => {
    requireAccount().selectTeam(uuid(teamId, 'team'))
    await refreshTeamData()
    return state()
  })

  handle(IPC.listMembers, (teamId: unknown) => requireAccount().members(uuid(teamId, 'team')))

  handle(IPC.listInvites, (teamId: unknown) => requireAccount().invites(uuid(teamId, 'team')))

  handle(IPC.createInvite, (teamId: unknown, role: unknown, maxUses: unknown) => {
    if (typeof maxUses !== 'number' || !Number.isInteger(maxUses) || maxUses < 1 || maxUses > 50) throw new Error('An invite can be used 1 to 50 times.')
    return requireAccount().createInvite(uuid(teamId, 'team'), inviteRole(role), maxUses)
  })

  handle(IPC.revokeInvite, (inviteId: unknown) => requireAccount().revokeInvite(uuid(inviteId, 'invite')))

  handle(IPC.previewInvite, (code: unknown) => {
    if (typeof code !== 'string') throw new Error('Invalid invite code.')
    return requireAccount().previewInvite(code)
  })

  handle(IPC.acceptInvite, async (code: unknown) => {
    if (typeof code !== 'string') throw new Error('Invalid invite code.')
    await requireAccount().acceptInvite(code)
    return state()
  })

  handle(IPC.setMemberRole, (teamId: unknown, userId: unknown, role: unknown) =>
    requireAccount().setMemberRole(uuid(teamId, 'team'), uuid(userId, 'person'), inviteRole(role))
  )

  handle(IPC.removeMember, async (teamId: unknown, userId: unknown) => {
    const acc = requireAccount()
    const t = uuid(teamId, 'team')
    const u = uuid(userId, 'person')
    const team = acc.state().teams.find((x) => x.id === t)
    const self = acc.state().userId === u
    const person = self ? null : (await acc.members(t)).find((m) => m.userId === u)
    const ok = self
      ? await confirm(`Leave \u201c${team?.name ?? 'this team'}\u201d?`, 'You need a new invite to join again.', 'Leave')
      : await confirm(
          `Remove ${person?.displayName || person?.email || 'this person'} from \u201c${team?.name ?? 'this team'}\u201d?`,
          'They lose access to the team. You can invite them again later.',
          'Remove'
        )
    if (!ok) return false
    await acc.removeMember(t, u)
    return true
  })

  handle(IPC.deleteTeam, async (teamId: unknown) => {
    const acc = requireAccount()
    const t = uuid(teamId, 'team')
    const team = acc.state().teams.find((x) => x.id === t)
    const ok = await confirm(
      `Delete \u201c${team?.name ?? 'this team'}\u201d?`,
      'Everyone is removed from it, and its invites stop working. Chats and files on each person\u2019s Mac aren\u2019t affected.',
      'Delete team'
    )
    if (ok) await acc.deleteTeam(t)
    return state()
  })

  const team = (): TeamSummary => {
    const t = currentTeam()
    if (!t || !teamData) throw new Error('Join or create a team first.')
    return t
  }
  const projectById = (id: unknown): Project => {
    const p = teamProjects.find((x) => x.id === uuid(id, 'project'))
    if (!p) throw new Error('That project isn\u2019t in your current team.')
    return p
  }
  const text = (v: unknown, max: number, what: string): string => {
    if (typeof v !== 'string' || v.length > max) throw new Error(`Invalid ${what}.`)
    return v
  }

  handle(IPC.createProject, async (name: unknown, instructions: unknown) => {
    const n = text(name, 80, 'project name').trim()
    if (!n) throw new Error('Give the project a name.')
    await teamData!.createProject(team().id, n, text(instructions, 8000, 'instructions'))
    await refreshTeamData()
    return state()
  })

  handle(IPC.updateProject, async (projectId: unknown, name: unknown, instructions: unknown) => {
    team()
    const p = projectById(projectId)
    const n = text(name, 80, 'project name').trim()
    if (!n) throw new Error('Give the project a name.')
    await teamData!.updateProject(p.id, n, text(instructions, 8000, 'instructions'))
    await refreshTeamData()
    return state()
  })

  handle(IPC.deleteProject, async (projectId: unknown) => {
    team()
    const p = projectById(projectId)
    const ok = await confirm(
      `Delete the project \u201c${p.name}\u201d?`,
      'It\u2019s removed for the whole team. Chats shared under it stay shared with the team, and nobody\u2019s folders or chats are changed.',
      'Delete project'
    )
    if (ok) {
      await teamData!.deleteProject(p.id)
      setProjectFolder(p.id, null)
      await refreshTeamData()
    }
    return state()
  })

  handle(IPC.linkProjectFolder, async (projectId: unknown) => {
    team()
    const p = projectById(projectId)
    if (session?.running) throw new Error('Stop the agent before changing the folder.')
    const opts = { title: `Choose the folder for \u201c${p.name}\u201d on this Mac`, properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[] }
    const result = mainWindow ? await dialog.showOpenDialog(mainWindow, opts) : await dialog.showOpenDialog(opts)
    const picked = result.filePaths[0]
    if (!result.canceled && picked) {
      setProjectFolder(p.id, picked)
      switchFolder(picked)
      await refreshTeamData()
    }
    return state()
  })

  handle(IPC.unlinkProjectFolder, async (projectId: unknown) => {
    setProjectFolder(uuid(projectId, 'project'), null)
    await refreshTeamData()
    return state()
  })

  handle(IPC.openProject, async (projectId: unknown) => {
    team()
    const p = projectById(projectId)
    if (!p.localFolder) throw new Error('Link the project to a folder on this Mac first.')
    if (session?.running) throw new Error('Stop the agent before changing the folder.')
    switchFolder(p.localFolder)
    return state()
  })

  handle(IPC.shareChat, async (chatId: unknown, projectId: unknown) => {
    const t = team()
    const saved = chatStore().getChat(uuid(chatId, 'chat'))
    if (!saved) throw new Error('That chat isn\u2019t saved yet. Send a message first.')
    if (saved.share) throw new Error('This chat is already shared.')
    const project = projectId === null ? null : projectById(projectId)
    const ok = await confirm(
      `Share \u201c${saved.summary.title}\u201d with ${project ? `\u201c${project.name}\u201d in ` : ''}${t.name}?`,
      'Everything in this chat\u2019s timeline is uploaded to your team\u2019s Supabase project, including what the agent read from files and the commands it ran (long results are shortened). Messages you send in it later are shared as you go. Everyone in the team can read it. You can stop sharing at any time.',
      'Share'
    )
    if (!ok) return state()
    const sharedId = await teamData!.share({
      teamId: t.id,
      projectId: project?.id ?? null,
      title: saved.summary.title,
      folderName: folderName(saved.folder),
      turns: saved.turns
    })
    chatStore().setShare(saved.summary.id, { sharedId, teamId: t.id })
    await refreshTeamData()
    return state()
  })

  handle(IPC.unshareChat, async (chatId: unknown) => {
    const id = uuid(chatId, 'chat')
    const share = chatStore().getShare(id)
    const title = chatStore().getChat(id)?.summary.title ?? 'this chat'
    const ok = await confirm(`Stop sharing \u201c${title}\u201d?`, 'Your teammates won\u2019t see it any more. Your own copy stays on your Mac.', 'Stop sharing')
    if (!ok) return state()
    if (share && teamData) await teamData.unshare(share.sharedId)
    chatStore().setShare(id, null)
    await refreshTeamData()
    return state()
  })

  handle(IPC.getSharedChat, (sharedId: unknown) => {
    const t = team()
    return teamData!.sharedChat(uuid(sharedId, 'shared chat'), t.role)
  })

  handle(IPC.removeSharedChat, async (sharedId: unknown) => {
    const t = team()
    const id = uuid(sharedId, 'shared chat')
    const shared = teamShared.find((c) => c.id === id)
    const ok = await confirm(
      `Remove \u201c${shared?.title ?? 'this chat'}\u201d from ${t.name}?`,
      shared?.mine ? 'It stops being shared. Your own copy stays on your Mac.' : `It disappears for everyone in the team. ${shared?.sharedBy ?? 'The person who shared it'} keeps their own copy.`,
      'Remove'
    )
    if (ok) {
      await teamData!.removeShared(id)
      // If it was one of yours, it's no longer shared here either.
      chatStore().clearShares((sh) => sh.sharedId !== id)
      await refreshTeamData()
    }
    return state()
  })

  handle(IPC.watchSharedChat, (sharedId: unknown) => {
    const id = sharedId === null ? null : uuid(sharedId, 'shared chat')
    teamData?.watchChat(id, () => sendSharedChanged(id))
  })

  const adminTeam = (): TeamSummary => {
    const t = team()
    if (t.role !== 'owner' && t.role !== 'admin') throw new Error('Only the team\u2019s owner or an admin can change this.')
    return t
  }

  handle(IPC.saveTeamSettings, async (instructions: unknown, guardrails: unknown) => {
    const t = adminTeam()
    await teamData!.saveSettings(t.id, text(instructions, 8000, 'instructions'), parseGuardrails(guardrails))
    await refreshTeamData()
    return state()
  })

  handle(IPC.publishTeamSkill, async (skillId: unknown) => {
    const t = adminTeam()
    if (typeof skillId !== 'string') throw new Error('Invalid skill.')
    const info = skills().list(getEnabledSkills()).find((sk) => sk.id === skillId)
    if (!info) throw new Error('That skill isn\u2019t in your library.')
    const ok = await confirm(
      `Publish \u201c${info.name}\u201d to ${t.name}?`,
      'Every member\u2019s app downloads it and turns it on. The skill\u2019s files are uploaded to your team\u2019s Supabase project. ' +
        (info.license ? `Its license says: ${info.license}. ` : '') +
        'Publishing it again later updates everyone\u2019s copy.',
      'Publish'
    )
    if (!ok) return state()
    await teamData!.publishSkill(t.id, { id: info.id, name: info.name, description: info.description }, skills().pack(info.id))
    await refreshTeamData()
    return state()
  })

  handle(IPC.removeTeamSkill, async (skillId: unknown) => {
    const t = adminTeam()
    const row = teamSkillRows.find((r) => r.skillId === skillId)
    if (!row) throw new Error('The team doesn\u2019t publish that skill.')
    const ok = await confirm(`Stop publishing \u201c${row.name}\u201d to ${t.name}?`, 'It\u2019s removed from every member\u2019s app the next time it loads the team.', 'Stop publishing')
    if (!ok) return state()
    await teamData!.removeSkill(t.id, row.skillId)
    await refreshTeamData()
    return state()
  })

  handle(IPC.getUsage, () => {
    const since = monthStart()
    const u = usageState()
    return {
      monthSpend: u.monthSpend,
      budget: u.budget,
      byDay: chatStore().usageByDay(since),
      byChat: chatStore().usageByChat(since),
      byModel: chatStore().usageByModel(since)
    }
  })

  handle(IPC.getTeamUsage, async (): Promise<MemberUsage[]> => {
    const t = adminTeam()
    const [members, { spend, budgets }] = await Promise.all([requireAccount().members(t.id), teamData!.teamUsage(t.id, new Date(monthStart()))])
    return members.map((m) => ({
      userId: m.userId,
      name: m.displayName || m.email,
      email: m.email,
      monthSpend: spend.get(m.userId) ?? 0,
      budget: budgets.get(m.userId) ?? null
    }))
  })

  handle(IPC.setMemberBudget, async (userId: unknown, monthlyUsd: unknown) => {
    const t = adminTeam()
    if (monthlyUsd !== null && (typeof monthlyUsd !== 'number' || !Number.isFinite(monthlyUsd) || monthlyUsd <= 0 || monthlyUsd > 100_000)) {
      throw new Error('A budget is between $0.01 and $100,000 a month.')
    }
    await teamData!.setBudget(t.id, uuid(userId, 'person'), monthlyUsd === null ? null : Math.round(monthlyUsd * 100) / 100)
    await refreshTeamData()
    return state()
  })

  const connectorId = (v: unknown): string => {
    if (typeof v !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(v)) throw new Error('Invalid connector.')
    return v
  }
  handle(IPC.setProactiveSettings, async (next: unknown) => {
    const r = (next && typeof next === 'object' ? next : {}) as Record<string, unknown>
    setProactiveSettings({ ...getProactiveSettings(), ...r })
    return state()
  })
  handle(IPC.checkWatcherNow, async (id: unknown) => {
    await proactive().checkNow(taskId(id).id)
    return state()
  })
  handle(IPC.acceptSuggestion, async (id: unknown) => {
    const sg = typeof id === 'string' ? suggestions().get(id) : null
    if (!sg || sg.status !== 'new') throw new Error('That suggestion isn\u2019t there any more.')
    if (!existsSync(sg.folder)) throw new Error(`Its folder isn\u2019t there any more (${sg.folder}).`)
    suggestions().setStatus(sg.id, 'started')
    return { folder: sg.folder, message: suggestionMessage(sg, causeNote(sg.cause)) }
  })
  handle(IPC.dismissSuggestion, async (id: unknown) => {
    if (typeof id !== 'string') throw new Error('Unknown suggestion.')
    suggestions().setStatus(id, 'dismissed')
    return state()
  })
  handle(IPC.connectMail, async (provider: unknown) => {
    if (provider !== 'google' && provider !== 'microsoft') throw new Error('Unknown account type.')
    // Runs until the browser comes back; problems show in Connectors.
    void mailAccounts()
      .connect(provider as MailProvider)
      .catch((err) => console.error('[mail] sign-in failed:', (err as Error).message))
    return state()
  })
  handle(IPC.cancelMailSignIn, async () => {
    mailAccounts().cancelSignIn()
    return state()
  })
  handle(IPC.disconnectMail, async () => {
    await mailAccounts().disconnect()
    return state()
  })
  handle(IPC.setMailAccess, async (access: unknown) => {
    setMailSettings(parseMailSettings({ access }))
    return state()
  })
  handle(IPC.saveConnector, async (def: unknown, secrets: unknown) => {
    const sec = (secrets && typeof secrets === 'object' ? secrets : {}) as { env?: unknown; headerValue?: unknown }
    const env: Record<string, string> = {}
    if (sec.env && typeof sec.env === 'object') {
      for (const [k, v] of Object.entries(sec.env as Record<string, unknown>)) if (typeof v === 'string' && v.length <= 10_000) env[k] = v
    }
    const headerValue = typeof sec.headerValue === 'string' && sec.headerValue.length <= 10_000 ? sec.headerValue : undefined
    await connectors().save(def, { env, headerValue })
    return state()
  })
  handle(IPC.testConnector, async (id: unknown) => {
    await connectors().test(connectorId(id))
    return state()
  })
  handle(IPC.setConnectorEnabled, async (id: unknown, enabled: unknown) => {
    await connectors().setEnabled(connectorId(id), enabled === true)
    return state()
  })
  handle(IPC.signInConnector, async (id: unknown) => {
    await connectors().signIn(connectorId(id))
    return state()
  })
  handle(IPC.signOutConnector, (id: unknown) => {
    connectors().signOut(connectorId(id))
    return state()
  })
  handle(IPC.removeConnector, async (id: unknown) => {
    await connectors().remove(connectorId(id))
    return state()
  })
  handle(IPC.publishConnector, async (id: unknown) => {
    await connectors().publish(connectorId(id))
    return state()
  })
  handle(IPC.unpublishConnector, async (id: unknown) => {
    await connectors().unpublish(connectorId(id))
    return state()
  })
  handle(IPC.addTeamConnector, async (id: unknown) => {
    await connectors().addFromTeam(connectorId(id))
    return state()
  })
  handle(IPC.acceptTeamConnectorChange, async (id: unknown) => {
    await connectors().acceptTeamChange(connectorId(id))
    return state()
  })

  const taskId = (v: unknown): StoredTask => {
    const t = typeof v === 'string' && UUID.test(v) ? taskStore().get(v) : null
    if (!t) throw new Error('That task doesn\u2019t exist.')
    return t
  }
  handle(IPC.saveTask, async (raw: unknown) => {
    const input = parseTask(raw)
    const t = input.trigger
    if (t?.kind === 'after-task') {
      const all = taskStore().list()
      if (!all.some((x) => x.id === t.taskId)) throw new Error('The task to run after doesn\u2019t exist any more.')
      const triggers = new Map(all.map((x) => [x.id, x.trigger]))
      if (input.id && makesLoop(input.id, t.taskId, triggers)) {
        throw new Error('That would make a loop: tasks would keep starting each other.')
      }
    }
    if (t?.kind === 'files') {
      let inside = false
      try {
        const root = realpathSync.native(input.folder)
        const dir = realpathSync.native(join(root, t.folder))
        const rel = relative(root, dir)
        inside = !rel.startsWith('..') && !isAbsolute(rel) && statSync(dir).isDirectory()
      } catch {
        inside = false
      }
      if (!inside) throw new Error(`The folder to watch (${t.folder || 'the task\u2019s folder'}) must exist inside the task\u2019s folder.`)
    }
    const saved = taskStore().save(input)
    syncTriggers()
    // A task you publish to the team: its next runs (and the team's copy) use the new version.
    const row = saved.teamTaskId ? teamTaskRows.find((r) => r.id === saved.teamTaskId && r.mine) : null
    const current = currentTeam()
    if (row && current && teamData) {
      try {
        await teamData.updateTask(current.id, row.id, { name: saved.name, def: teamTaskDef(saved), projectId: row.projectId, audienceAll: row.audienceAll })
      } catch (err) {
        throw new Error(`Saved on this Mac, but the team\u2019s copy couldn\u2019t be updated (${(err as Error).message}). Save again to retry.`)
      }
      await loadTeamTasks()
    }
    return state()
  })
  handle(IPC.deleteTask, async (id: unknown) => {
    const t = taskId(id)
    if (runner().running === t.id) throw new Error('Wait for its run to finish (or stop it from its chat) first.')
    const published = t.teamTaskId ? teamTaskRows.find((r) => r.id === t.teamTaskId && r.mine) : null
    const ok = await confirm(
      `Delete the task \u201c${t.name}\u201d?`,
      `It won\u2019t run again. The chats its runs made are kept.${published ? ' It\u2019s also removed from your team, with the results shared there.' : ''}`,
      'Delete task'
    )
    if (ok) {
      if (published && teamData) {
        await teamData.unpublishTask(published.id)
        await loadTeamTasks()
      }
      taskStore().delete(t.id)
      suggestions().removeFor(t.id)
    }
    syncTriggers()
    return state()
  })
  // Tasks for the team (Stage 34)
  const sharingOf = (raw: unknown): { projectId: string; audienceAll: boolean; audience: string[] } => {
    const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
    const audience = Array.isArray(r.audience) ? r.audience.filter((x): x is string => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x)).slice(0, 500) : []
    const audienceAll = r.audienceAll !== false
    if (!audienceAll && !audience.length) throw new Error('Choose who sees the results, or choose everyone.')
    return { projectId: projectById(r.projectId).id, audienceAll, audience }
  }
  const teamTaskRow = (id: unknown): Omit<TeamTaskInfo, 'localTaskId'> => {
    const row = teamTaskRows.find((r) => r.id === id)
    if (!row) throw new Error('That team task isn\u2019t there any more.')
    return row
  }
  handle(IPC.publishTeamTask, async (localId: unknown, raw: unknown) => {
    const t = team()
    if (t.role !== 'owner' && t.role !== 'admin') throw new Error('Only the team\u2019s owner and admins can publish tasks.')
    if (teamTasksProblem) throw new Error(teamTasksProblem)
    const task = taskId(localId)
    if (task.teamTaskId && teamTaskRows.some((r) => r.id === task.teamTaskId)) throw new Error('This task is already published.')
    if (task.workflow) throw new Error('Tasks that run a workflow can\u2019t be published yet. Publish the workflow instead, so members can run it.')
    const sharing = sharingOf(raw)
    const project = projectById(sharing.projectId)
    const ok = await confirm(
      `Publish \u201c${task.name}\u201d to ${t.name}?`,
      `It keeps running on this Mac, with your API key and budget. After each run, its chat is shared to \u201c${project.name}\u201d for ` +
        `${sharing.audienceAll ? 'everyone in the team' : `${sharing.audience.length} chosen ${sharing.audience.length === 1 ? 'person' : 'people'}`}, ` +
        'including what the agent read from files and the commands it ran. Its folder stays private. Members can copy it to run themselves.',
      'Publish'
    )
    if (!ok) return state()
    const id = await teamData!.publishTask(t.id, { name: task.name, def: teamTaskDef(task), ...sharing })
    taskStore().setTeamTask(task.id, id)
    await loadTeamTasks()
    return state()
  })
  handle(IPC.updateTeamTaskSharing, async (id: unknown, raw: unknown) => {
    const t = team()
    const row = teamTaskRow(id)
    if (!row.mine) throw new Error('Only the person who runs this task can change it.')
    const sharing = sharingOf(raw)
    const local = taskStore().byTeamTask(row.id)
    await teamData!.updateTask(t.id, row.id, { name: local?.name ?? row.name, def: local ? teamTaskDef(local) : row.def, ...sharing })
    await loadTeamTasks()
    return state()
  })
  handle(IPC.unpublishTeamTask, async (id: unknown) => {
    const t = team()
    const row = teamTaskRow(id)
    if (!row.mine && t.role !== 'owner' && t.role !== 'admin') throw new Error('Only the person who runs it, the team\u2019s owner or an admin can remove it.')
    const ok = await confirm(
      `Remove \u201c${row.name}\u201d from ${t.name}?`,
      `${row.mine ? 'It keeps running on this Mac as your own task. ' : `${row.ownerName}\u2019s own task keeps running on their Mac. `}The results shared to the team are removed.`,
      'Remove from team'
    )
    if (!ok) return state()
    await teamData!.unpublishTask(row.id)
    const local = taskStore().byTeamTask(row.id)
    if (local) taskStore().setTeamTask(local.id, null)
    await refreshTeamData()
    return state()
  })
  handle(IPC.subscribeTeamTask, async (id: unknown, on: unknown) => {
    const t = team()
    await teamData!.subscribe(t.id, teamTaskRow(id).id, on === true)
    await loadTeamTasks()
    return state()
  })
  handle(IPC.copyTeamTask, async (id: unknown) => {
    const row = teamTaskRow(id)
    const opts = { title: `Choose a folder for your copy of \u201c${row.name}\u201d`, properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[] }
    const result = mainWindow ? await dialog.showOpenDialog(mainWindow, opts) : await dialog.showOpenDialog(opts)
    const folder = result.canceled ? null : (result.filePaths[0] ?? null)
    if (!folder) return { state: state(), taskId: null }
    const copy = taskStore().save(
      parseTask({
        name: `${row.name} (my copy)`.slice(0, 80),
        prompt: row.def.prompt,
        folder,
        cadence: row.def.cadence,
        policy: row.def.policy,
        profileRef: row.def.profileRef,
        // A file trigger watches a folder inside the copy's folder: start it on the schedule instead.
        trigger: row.def.trigger?.kind === 'files' ? null : row.def.trigger,
        widget: row.def.widget
      })
    )
    // Paused, so you can check it before it runs with your key.
    taskStore().setPaused(copy.id, true)
    syncTriggers()
    return { state: state(), taskId: copy.id }
  })
  handle(IPC.teamTaskHistory, async (id: unknown) => {
    team()
    const versions = await teamData!.taskVersions(teamTaskRow(id).id)
    return versions
      .map((v, i) => ({ version: v.version, changedBy: v.changedBy, changedAt: v.changedAt, changes: describeChange(versions[i - 1] ?? null, v) }))
      .reverse()
  })

  handle(IPC.setTaskPaused, (id: unknown, paused: unknown) => {
    taskStore().setPaused(taskId(id).id, paused === true)
    syncTriggers()
    return state()
  })
  handle(IPC.runTaskNow, (id: unknown) => {
    runner().runNow(taskId(id).id)
    return state()
  })
  handle(IPC.taskRuns, (id: unknown) => taskStore().runs(taskId(id).id))
  handle(IPC.chooseTaskFolder, async () => {
    const opts = { title: 'Choose the task\u2019s folder', properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[] }
    const result = mainWindow ? await dialog.showOpenDialog(mainWindow, opts) : await dialog.showOpenDialog(opts)
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })

  handle(IPC.exportPdf, async (suggested: unknown) => {
    const win = mainWindow
    if (!win) return null
    const name = (typeof suggested === 'string' ? suggested : 'Chat').replace(/[\/:*?"<>|]+/g, '-').slice(0, 80) || 'Chat'
    const pdf = await win.webContents.printToPDF({ printBackground: true, pageSize: 'A4' })
    const result = await dialog.showSaveDialog(win, { title: 'Save as PDF', defaultPath: join(app.getPath('documents'), `${name}.pdf`), filters: [{ name: 'PDF', extensions: ['pdf'] }] })
    if (result.canceled || !result.filePath) return null
    writeFileSync(result.filePath, pdf)
    shell.showItemInFolder(result.filePath)
    return result.filePath
  })

  handle(IPC.downloadUpdate, () => requireAccount().downloadUpdate())

  handle(IPC.copyText, (text: unknown) => {
    if (typeof text !== 'string' || text.length > 10_000) throw new Error('Invalid text.')
    clipboard.writeText(text)
  })

  handle(IPC.finishFirstRun, () => {
    setOnboarded()
    return state()
  })

  handle(IPC.setDesktopSettings, (next: unknown) => {
    if (!next || typeof next !== 'object') throw new Error('Invalid settings.')
    const { theme, notifications, openAtLogin, vibrancy } = next as Record<string, unknown>
    if (theme !== undefined) {
      if (!isThemeSetting(theme)) throw new Error('Invalid theme.')
      setTheme(theme)
      nativeTheme.themeSource = theme
    }
    if (notifications !== undefined) {
      if (typeof notifications !== 'boolean') throw new Error('Invalid notifications setting.')
      setNotificationsEnabled(notifications)
    }
    if (openAtLogin !== undefined) {
      if (typeof openAtLogin !== 'boolean') throw new Error('Invalid launch-at-login setting.')
      app.setLoginItemSettings({ openAtLogin })
    }
    if (vibrancy !== undefined) {
      if (typeof vibrancy !== 'boolean') throw new Error('Invalid see-through sidebar setting.')
      setVibrancy(vibrancy)
      applyVibrancy()
    }
    return state()
  })

  handle(IPC.revealDataFolder, async () => {
    const error = await shell.openPath(app.getPath('userData'))
    if (error) throw new Error(error)
  })

  handle(IPC.chooseFolder, async () => {
    if (session?.running && !isBackground(session)) throw new Error('Stop the agent before changing the folder.')
    const win = mainWindow
    const result = win
      ? await dialog.showOpenDialog(win, { title: 'Choose a working folder', properties: ['openDirectory', 'createDirectory'] })
      : await dialog.showOpenDialog({ title: 'Choose a working folder', properties: ['openDirectory', 'createDirectory'] })
    const picked = result.filePaths[0]
    if (!result.canceled && picked) switchFolder(picked)
    return state()
  })

  handle(IPC.setApiKey, (key: unknown) => {
    if (typeof key !== 'string') throw new Error('Invalid key.')
    storeApiKey(key)
    return state()
  })

  handle(IPC.clearApiKey, () => {
    clearStoredApiKey()
    return state()
  })

  handle(IPC.send, (text: unknown, turnId: unknown, attachmentIds: unknown = [], options: unknown = {}): SendResult => {
    if (typeof text !== 'string' || !text.trim()) throw new Error('Type a message first.')
    if (typeof turnId !== 'string' || !UUID.test(turnId)) throw new Error('Invalid turn id.')
    if (!Array.isArray(attachmentIds) || !attachmentIds.every((id) => typeof id === 'string' && UUID.test(id))) {
      throw new Error('Invalid attachments.')
    }
    const s = currentSession()
    const r = currentRecorder()
    if (!s || !r) throw new Error('Choose a working folder first.')
    const { key } = getApiKey()
    if (!key) throw new Error('Add your Anthropic API key first.')
    if (s.running) throw new Error('The agent is already running.')
    if (workflowActive?.session === s) throw new Error(`The workflow \u201c${workflowActive.name}\u201d is running in this chat. Stop it first.`)
    const usage = usageState()
    if (usage.blocked) {
      throw new Error(
        `You've used $${usage.monthSpend.toFixed(2)} of your $${usage.budget!.toFixed(2)} monthly budget in ${usage.teamName}. ` +
          'Ask a team owner or admin to raise it, or wait until next month.'
      )
    }
    const once = sendOptions(options)
    const before = s.chatModes
    // /plan and /safe: the mode is on for this message only.
    if (once.plan !== undefined || once.safe !== undefined) s.setModes({ ...(once.plan !== undefined ? { plan: once.plan } : {}), ...(once.safe !== undefined ? { safe: once.safe } : {}) })
    const images = attachments.take(attachmentIds as string[])
    r.userSent(turnId, text.trim(), s.chatModes, images.map((i) => ({ name: i.meta.name, thumbnail: i.meta.thumbnail })), undefined, profileLabel(s.profileRef))
    // A new chat is saved by userSent: keep the model chosen before its first message.
    if (s.model && r.chatId) chatStore().setChatModel(r.chatId, s.model)
    // Don't await: the run streams its progress through `emit`.
    // Voice mode (Stage 38): the agent also gets a note asking for a short spoken summary first; the chat shows what you said.
    const forAgent = once.voice ? `${text.trim()}\n\n${VOICE_INSTRUCTION}` : text.trim()
    void s.run(forAgent, key, emitFor(s, r), turnId, images.map((i) => i.png)).finally(() => {
      if (once.plan === undefined && once.safe === undefined) return
      const now = s.chatModes
      const back: Partial<ChatModes> = {}
      if (once.plan !== undefined && now.plan === once.plan) back.plan = before.plan
      if (once.safe !== undefined && now.safe === once.safe) back.safe = before.safe
      try {
        s.setModes(back)
        r.saveModes(s.chatModes)
      } catch (err) {
        console.error('[chat] could not restore modes:', (err as Error).message)
      }
      notifyAccountChanged()
    })
    return { turnId }
  })

  handle(IPC.stop, () => session?.stop())

  // Live shared chats (Stage 42)
  const liveTeam = (): TeamSummary => {
    const t = team()
    if (liveStatus === 'not-set-up') throw new Error('Live shared chats aren\u2019t set up: they need the Stage 42 database update (see docs/SUPABASE.md).')
    return t
  }
  const hosting = (): { chatId: string; host: LiveHost } => {
    if (!liveHosting) throw new Error('This chat isn\u2019t live.')
    return liveHosting
  }
  handle(IPC.setLiveChats, async (on: unknown) => {
    const t = liveTeam()
    if (t.role !== 'owner' && t.role !== 'admin') throw new Error('Only the team\u2019s owner and admins can change this.')
    await teamData!.setLiveEnabled(t.id, on === true)
    await loadLiveStatus()
    return state()
  })
  handle(IPC.startLiveChat, async () => {
    const t = liveTeam()
    if (liveStatus !== 'on') throw new Error('Live shared chats are off for this team. The owner or an admin can turn them on in Team settings.')
    const chatId = recorder?.chatId
    const share = chatId ? chatStore().getShare(chatId) : null
    if (!chatId || !share) throw new Error('Share this chat with the team first.')
    if (share.teamId !== t.id) throw new Error('This chat is shared with another team.')
    const ok = await confirm(
      'Make this chat live?',
      'Teammates you invite can send messages into it. They run on this Mac, with your API key, budget, folder and settings, one at a time, while this chat is open here. ' +
        'Shell commands, file changes, computer use, connector changes and sending always need your approval.',
      'Make live'
    )
    if (!ok) return state()
    await teamData!.startLive(t.id, share.sharedId)
    hostLive(chatId, share.sharedId)
    return state()
  })
  handle(IPC.endLiveChat, async () => {
    const h = hosting()
    await teamData!.endLive(h.host.sharedId)
    stopHosting()
    return state()
  })
  handle(IPC.pauseLiveChat, async (paused: unknown) => {
    const h = hosting()
    await teamData!.liveHeartbeat(h.host.sharedId, paused === true)
    await h.host.tick()
    return state()
  })
  handle(IPC.inviteToLiveChat, async (userId: unknown, canApprove: unknown) => {
    const h = hosting()
    await teamData!.inviteLive(team().id, h.host.sharedId, uuid(userId, 'person'), canApprove === true)
    await h.host.tick()
    return state()
  })
  handle(IPC.setLiveApprover, async (userId: unknown, canApprove: unknown) => {
    const h = hosting()
    await teamData!.setLiveApprover(h.host.sharedId, uuid(userId, 'person'), canApprove === true)
    await h.host.tick()
    return state()
  })
  handle(IPC.removeFromLiveChat, async (userId: unknown) => {
    const h = hosting()
    await teamData!.removeLive(h.host.sharedId, uuid(userId, 'person'))
    await h.host.tick()
    return state()
  })
  handle(IPC.liveChat, async (sharedId: unknown) => {
    team()
    if (liveStatus !== 'on' && liveStatus !== 'off') return null
    return teamData!.liveChat(uuid(sharedId, 'shared chat'))
  })
  handle(IPC.watchLiveChat, (sharedId: unknown) => {
    if (!teamData) return
    // The host's own watch stays on while hosting.
    if (liveHosting) return
    if (sharedId === null) return teamData.watchLive(null, null, () => {})
    const id = uuid(sharedId, 'shared chat')
    teamData.watchLive(id, me(), (presence) => {
      livePresence = { sharedId: id, list: presence }
      sendLiveChanged(id)
    })
  })
  handle(IPC.sendToLiveChat, async (sharedId: unknown, text: unknown) => {
    team()
    if (typeof text !== 'string' || !text.trim() || text.length > 20_000) throw new Error('Type a message first.')
    await teamData!.sendLive(uuid(sharedId, 'shared chat'), text.trim())
  })
  handle(IPC.cancelLiveMessage, async (id: unknown) => {
    team()
    await teamData!.cancelLive(uuid(id, 'message'))
  })
  handle(IPC.answerLiveApproval, async (id: unknown, decision: unknown, reason: unknown) => {
    team()
    if (decision !== 'approve' && decision !== 'reject') throw new Error('Approve or reject.')
    await teamData!.answerLiveApproval(uuid(id, 'approval'), decision, typeof reason === 'string' ? reason : '')
  })
  handle(IPC.leaveLiveChat, async (sharedId: unknown) => {
    const who = me()
    if (!who) throw new Error('Sign in first.')
    await teamData!.removeLive(uuid(sharedId, 'shared chat'), who.userId)
  })
  handle(IPC.liveTyping, (typing: unknown) => {
    teamData?.liveTyping(typing === true)
  })

  // Side threads, mentions and private notes (Stage 43)
  const discussionOf = (sharedId: string): Promise<Discussion> => {
    const t = team()
    const mine = teamShared.some((c) => c.id === sharedId && c.mine)
    return teamData!.discussion(sharedId, mine || t.role === 'owner' || t.role === 'admin')
  }
  const mentionable = async (): Promise<{ userId: string; name: string }[]> =>
    (await requireAccount().members(team().id)).map((m) => ({ userId: m.userId, name: m.displayName || m.email }))
  const mentionsIn = async (body: string): Promise<string[]> => (body.includes('@') ? findMentions(body, await mentionable()) : [])
  const turnRef = (v: unknown): string => {
    if (typeof v !== 'string' || !v || v.length > 64) throw new Error('Choose a message.')
    return v
  }
  handle(IPC.discussion, (sharedId: unknown) => discussionOf(uuid(sharedId, 'shared chat')))
  handle(IPC.startThread, async (sharedId: unknown, turnId: unknown, body: unknown) => {
    const id = uuid(sharedId, 'shared chat')
    const text = cleanComment(body)
    await teamData!.startThread(id, turnRef(turnId), text, await mentionsIn(text))
    return discussionOf(id)
  })
  handle(IPC.replyToThread, async (sharedId: unknown, threadId: unknown, body: unknown) => {
    const id = uuid(sharedId, 'shared chat')
    const text = cleanComment(body)
    await teamData!.replyToThread(uuid(threadId, 'thread'), text, await mentionsIn(text))
    return discussionOf(id)
  })
  handle(IPC.resolveThread, async (sharedId: unknown, threadId: unknown, resolved: unknown) => {
    await teamData!.resolveThread(uuid(threadId, 'thread'), resolved === true)
    return discussionOf(uuid(sharedId, 'shared chat'))
  })
  handle(IPC.removeThread, async (sharedId: unknown, threadId: unknown) => {
    if (!(await confirm('Remove this thread?', 'Its comments are removed for everyone.', 'Remove'))) return discussionOf(uuid(sharedId, 'shared chat'))
    await teamData!.removeThread(uuid(threadId, 'thread'))
    return discussionOf(uuid(sharedId, 'shared chat'))
  })
  handle(IPC.editComment, async (sharedId: unknown, commentId: unknown, body: unknown) => {
    await teamData!.editComment(uuid(commentId, 'comment'), cleanComment(body))
    return discussionOf(uuid(sharedId, 'shared chat'))
  })
  handle(IPC.removeComment, async (sharedId: unknown, commentId: unknown) => {
    await teamData!.removeComment(uuid(commentId, 'comment'))
    return discussionOf(uuid(sharedId, 'shared chat'))
  })
  handle(IPC.saveNote, async (sharedId: unknown, turnId: unknown, body: unknown) => {
    if (typeof body !== 'string' || body.length > 8000) throw new Error('Keep notes under 8,000 characters.')
    const id = uuid(sharedId, 'shared chat')
    await teamData!.saveNote(id, turnRef(turnId), body)
    return discussionOf(id)
  })
  handle(IPC.notifications, async () => {
    const t = team()
    const list = await teamData!.notifications(t.id)
    return list === 'missing' ? null : list
  })
  handle(IPC.markNotificationsRead, async (ids: unknown) => {
    const t = team()
    const list = Array.isArray(ids) ? ids.slice(0, 200).map((v) => uuid(v, 'notification')) : null
    await teamData!.markNotificationsRead(t.id, list)
    await loadMentions()
    return state()
  })
  handle(IPC.mentionable, () => mentionable())

  // Company sign-in and directory sync (Stage 44)
  const companySetup = async (): Promise<CompanySetup> => {
    const t = team()
    const setup = await teamData!.companySetup(t.id, t.role === 'owner' || t.role === 'admin')
    return { ...setup, scimUrl: scimUrl(backendConfig(getBackendOverride())?.url ?? '') }
  }
  const owner = (): TeamSummary => {
    const t = team()
    if (t.role !== 'owner') throw new Error('Only the team\u2019s owner can change company sign-in.')
    return t
  }
  handle(IPC.companySetup, () => companySetup())
  handle(IPC.addCompanyDomain, async (domain: unknown) => {
    await teamData!.addCompanyDomain(owner().id, cleanDomain(domain))
    return companySetup()
  })
  handle(IPC.removeCompanyDomain, async (domain: unknown) => {
    const d = cleanDomain(domain)
    if (!(await confirm(`Unlink ${d}?`, 'People with that domain sign in with an email link or Google again. Nobody is removed from the team.', 'Unlink'))) return companySetup()
    await teamData!.removeCompanyDomain(owner().id, d)
    return companySetup()
  })
  handle(IPC.connectDirectory, async () => {
    const t = owner()
    const had = (await teamData!.companySetup(t.id, true)).directory !== null
    if (had && !(await confirm('Replace the directory’s token?', 'The old token stops working at once. Paste the new one into your directory’s settings.', 'Replace'))) return null
    const token = await teamData!.connectDirectory(t.id)
    return { setup: await companySetup(), token }
  })
  handle(IPC.setDirectoryEnabled, async (enabled: unknown) => {
    await teamData!.setDirectoryEnabled(owner().id, enabled === true)
    return companySetup()
  })
  handle(IPC.disconnectDirectory, async () => {
    const t = owner()
    if (!(await confirm('Disconnect the directory?', 'It stops adding and removing people. Nobody is removed from the team now.', 'Disconnect'))) return companySetup()
    await teamData!.disconnectDirectory(t.id)
    return companySetup()
  })

  // The team's audit log (Stage 40)
  handle(IPC.teamActivity, async () => {
    const t = team()
    if (t.role !== 'owner' && t.role !== 'admin') throw new Error('Only the team\u2019s owner and admins can see its activity.')
    try {
      return { entries: await teamData!.auditLog(t.id), problem: null }
    } catch (err) {
      const message = (err as Error).message
      return { entries: [], problem: /audit_log/.test(message) ? 'Not set up: the activity log needs the Stage 40 database update (see docs/SUPABASE.md).' : `The activity couldn\u2019t be loaded: ${message}` }
    }
  })
  handle(IPC.exportTeamActivity, async (entries: unknown) => {
    if (!Array.isArray(entries) || entries.length > 5000) throw new Error('Nothing to export.')
    const rows = entries.filter((e): e is AuditEntry => !!e && typeof e === 'object' && typeof (e as AuditEntry).action === 'string')
    const opts = { title: 'Save the team\u2019s activity', defaultPath: join(app.getPath('downloads'), 'team-activity.csv'), filters: [{ name: 'CSV', extensions: ['csv'] }] }
    const res = mainWindow ? await dialog.showSaveDialog(mainWindow, opts) : await dialog.showSaveDialog(opts)
    if (res.canceled || !res.filePath) return null
    writeFileSync(res.filePath, auditCsv(rows))
    return basename(res.filePath)
  })

  // Forking a chat (Stage 39)
  handle(IPC.forkChat, async (chatId: unknown, turnId: unknown) => {
    const id = uuid(chatId, 'chat')
    const saved = chatStore().getChat(id)
    if (!saved) throw new Error('That chat doesn\u2019t exist any more.')
    if (typeof turnId !== 'string' || !UUID.test(turnId)) throw new Error('Invalid message.')
    const i = saved.turns.findIndex((t) => t.id === turnId)
    if (i < 0) throw new Error('That message isn\u2019t in the chat any more.')
    if (session?.running && recorder?.chatId === id) throw new Error('Wait for the agent to finish, then fork.')
    if (!saved.sdkSessionId) throw new Error('This chat has no saved conversation to fork yet.')
    const sdkId = saved.sdkSessionId
    const next = saved.turns[i + 1]?.id ?? null
    const upTo = await withAgentConfig(async () => forkPoint(await getSessionMessages(sdkId, { dir: saved.folder }), turnId, next))
    if (!upTo) throw new Error('That message isn\u2019t in the agent\u2019s saved conversation, so the chat can\u2019t be forked there.')
    const forked = await withAgentConfig(() => forkSession(sdkId, { dir: saved.folder, upToMessageId: upTo, title: `${saved.summary.title} (fork)` }))
    const newId = randomUUID()
    chatStore().forkChat(id, turnId, newId, forked.sessionId)
    return { state: state(), chatId: newId }
  })

  handle(IPC.newChat, async () => {
    if (workflowActive && workflowActive.session === session) throw new Error('Stop the workflow before starting a new chat.')
    // A scheduled task's run keeps going when you leave its chat.
    if (!isBackground(session)) await session?.reset()
    const folder = getWorkingFolder()
    session = folder ? newSession(folder) : null
    recorder = folder ? newRecorder(folder) : null
    return state()
  })

  handle(IPC.openChat, async (chatId: unknown): Promise<OpenedChat> => {
    if (typeof chatId !== 'string' || !UUID.test(chatId)) throw new Error('Invalid chat id.')
    if (session?.running && !isBackground(session)) throw new Error('Stop the agent before switching chats.')
    if (workflowActive && workflowActive.session === session) throw new Error('Stop the workflow before switching chats.')
    const saved = chatStore().getChat(chatId)
    if (!saved) throw new Error('That chat doesn\u2019t exist any more.')
    // A scheduled task's chat can be in another folder: switch to it.
    if (!isBackground(session)) await session?.reset()
    if (saved.folder !== getWorkingFolder()) switchFolder(saved.folder)
    const folder = saved.folder
    const bg = backgrounds.get(chatId)
    if (bg) {
      // The task is still running: show its run live.
      session = bg.session
      recorder = bg.recorder
      return { state: state(), turns: bg.recorder.turns }
    }
    session = newSession(folder, {
      sdkSessionId: saved.sdkSessionId,
      modes: saved.modes,
      profileRef: saved.profileRef,
      model: saved.model,
      costs: chatStore().chatCosts(chatId) ?? undefined
    })
    recorder = newRecorder(folder)
    recorder.open(saved)
    // A live chat you host (Stage 42): host it while it's open.
    void resumeHosting().then(notifyAccountChanged)
    return { state: state(), turns: saved.turns }
  })

  handle(IPC.deleteChat, async (chatId: unknown) => {
    if (typeof chatId !== 'string' || !UUID.test(chatId)) throw new Error('Invalid chat id.')
    const saved = chatStore().getChat(chatId)
    if (!saved) return state()
    const isOpen = recorder?.chatId === chatId
    if ((isOpen && session?.running) || backgrounds.has(chatId)) throw new Error('Stop the agent before deleting this chat.')
    const ok = await confirm(`Delete \u201c${saved.summary.title}\u201d?`, 'The chat and its history are removed. Files the agent made stay in the folder.', 'Delete')
    if (!ok) return state()
    chatStore().deleteChat(chatId)
    if (isOpen) {
      const folder = getWorkingFolder()
      session = folder ? newSession(folder) : null
      recorder = folder ? newRecorder(folder) : null
    }
    return state()
  })

  handle(IPC.listFiles, (dir: unknown) => folderFiles().list(dir))

  handle(IPC.previewFile, (path: unknown) => folderFiles().preview(path, thumbnail))

  handle(IPC.openFile, async (path: unknown) => {
    const abs = folderFiles().resolve(path)
    const runnable = RUNNABLE_TYPES.has(extname(abs).toLowerCase()) || (statSync(abs).isFile() && (statSync(abs).mode & 0o111) !== 0)
    if (runnable) {
      const ok = await confirm(
        `\u201c${basename(abs)}\u201d can run code on your Mac.`,
        'Open it only if you trust what it does. It runs outside the agent\u2019s sandbox.',
        'Open anyway'
      )
      if (!ok) return
    }
    const error = await shell.openPath(abs)
    if (error) throw new Error(error)
  })

  handle(IPC.revealFile, (path: unknown) => {
    shell.showItemInFolder(folderFiles().resolve(path))
  })

  handle(IPC.trashFile, async (path: unknown) => {
    const abs = folderFiles().resolveItem(path)
    const ok = await confirm(`Move \u201c${basename(abs)}\u201d to the Trash?`, 'You can put it back from the Trash in Finder.', 'Move to Trash')
    if (!ok) return false
    await shell.trashItem(abs)
    return true
  })

  handle(IPC.addFiles, (paths: unknown, dir: unknown) => {
    if (!Array.isArray(paths) || !paths.every((p) => typeof p === 'string' && isAbsolute(p))) {
      throw new Error('Invalid dropped files.')
    }
    return folderFiles().addFiles(paths as string[], dir)
  })

  handle(IPC.respondApproval, (approvalId: unknown, decision: unknown) => {
    if (typeof approvalId !== 'string' || !UUID.test(approvalId)) throw new Error('Invalid approval id.')
    // The card may belong to your chat or to a scheduled task's run.
    const owner = [session, ...[...backgrounds.values()].map((b) => b.session)].find((s) => s?.hasApproval(approvalId))
    if (!owner) throw new Error('That approval is no longer waiting.')
    owner.respondApproval(approvalId, decision)
  })

  handle(IPC.setChatModes, (modes: unknown) => {
    if (!modes || typeof modes !== 'object') throw new Error('Invalid chat modes.')
    const { plan, safe } = modes as Record<string, unknown>
    if ((plan !== undefined && typeof plan !== 'boolean') || (safe !== undefined && typeof safe !== 'boolean')) {
      throw new Error('Invalid chat modes.')
    }
    const s = currentSession()
    if (!s) throw new Error('Choose a working folder first.')
    s.setModes({ ...(plan !== undefined ? { plan } : {}), ...(safe !== undefined ? { safe } : {}) })
    currentRecorder()?.saveModes(s.chatModes)
    return state()
  })

  handle(IPC.listSkills, () => skills().list(getEnabledSkills()))

  handle(IPC.setSkillEnabled, (id: unknown, enabled: unknown) => {
    if (typeof id !== 'string' || typeof enabled !== 'boolean') throw new Error('Invalid skill setting.')
    skills().skillPath(id) // must be in the library
    const ids = new Set(getEnabledSkills())
    if (enabled) ids.add(id)
    else ids.delete(id)
    setEnabledSkills([...ids])
    return skills().list(getEnabledSkills())
  })

  handle(IPC.getPublicSkills, async () => {
    const ok = await confirm(
      'Download Anthropic\u2019s public skills?',
      `They come from ${PUBLIC_SKILLS_REPO} and are added switched off. Skills already in the library with the ` +
        'same names are replaced by the downloaded versions. Some skills (docx, pdf, pptx, xlsx) have their own ' +
        'license terms, in the LICENSE.txt inside each skill.',
      'Download'
    )
    if (!ok) return { added: [], skills: skills().list(getEnabledSkills()) }
    const added = await skills().downloadPublic((url) => net.fetch(url))
    return { added, skills: skills().list(getEnabledSkills()) }
  })

  handle(IPC.removeSkill, async (id: unknown) => {
    if (typeof id !== 'string') throw new Error('Invalid skill.')
    const dir = skills().skillPath(id)
    const ok = await confirm(`Remove the \u201c${id}\u201d skill?`, 'Its folder is moved to the Trash.', 'Move to Trash')
    if (ok) {
      await shell.trashItem(dir)
      setEnabledSkills(getEnabledSkills().filter((x) => x !== id))
    }
    return skills().list(getEnabledSkills())
  })

  handle(IPC.revealSkillsFolder, async () => {
    const error = await shell.openPath(skills().skillsDir)
    if (error) throw new Error(error)
  })

  handle(IPC.capture, () => takeScreenshot())

  handle(IPC.removeAttachment, (id: unknown) => {
    if (typeof id === 'string') attachments.remove(id)
  })

  handle(IPC.setCaptureShortcut, (accelerator: unknown) => {
    if (!isValidAccelerator(accelerator)) throw new Error('That isn\u2019t a shortcut the app can use.')
    if (accelerator && accelerator === getVoiceSettings().shortcut) throw new Error('That\u2019s already the talk shortcut.')
    if (accelerator && accelerator === getSummonShortcut()) throw new Error('That\u2019s already the summon shortcut.')
    const previous = getCaptureShortcut()
    if (!registerShortcut(accelerator)) {
      registerShortcut(previous)
      throw new Error('That shortcut is already used by another app or by macOS. Try a different one.')
    }
    setCaptureShortcut(accelerator)
    return state()
  })

  handle(IPC.openScreenRecordingSettings, () =>
    shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture')
  )

  handle(IPC.readTextFile, (path: unknown) => folderFiles().readText(path))

  handle(IPC.saveTextFile, (path: unknown, text: unknown, baseHash: unknown) => {
    const ff = folderFiles()
    const r = ff.writeText(path, text, baseHash)
    if (!r.ok) return r
    // Your save, so it shows in Changes and can be undone.
    chatStore().recordUserEdit({ id: randomUUID(), folder: ff.root, path: ff.readText(path).path, before: r.before, after: text as string })
    return { ok: true, hash: r.hash }
  })

  handle(IPC.userEdits, () => {
    const folder = getWorkingFolder()
    return folder ? chatStore().userEdits(folderFiles().root) : []
  })

  handle(IPC.undoUserEdit, async (id: unknown) => {
    const edit = typeof id === 'string' && UUID.test(id) ? chatStore().userEdit(id) : null
    const ff = folderFiles()
    if (!edit || edit.folder !== ff.root) throw new Error('That edit isn\u2019t in this folder.')
    if (edit.undone) throw new Error('That edit was already undone.')
    let now: { text: string; hash: string } | null = null
    try {
      now = ff.readText(edit.path)
    } catch {
      now = null
    }
    if (!now) throw new Error(`${edit.path} isn\u2019t there any more.`)
    if (now.text !== edit.after) {
      const ok = await confirm(
        `${edit.path} has changed since your edit.`,
        'Undoing puts it back as it was before your edit, so the changes made since (by the agent, another app or you) are lost too.',
        'Undo Anyway'
      )
      if (!ok) return false
    }
    const r = ff.writeText(edit.path, edit.before, now.hash)
    if (!r.ok) throw new Error(`${edit.path} changed again just now. Try again.`)
    chatStore().markUserEditUndone(edit.id)
    return true
  })

  handle(IPC.chatChanges, (): ChatFileChange[] => {
    const id = recorder?.chatId
    const folder = getWorkingFolder()
    if (!id || !folder) return []
    const ff = folderFiles()
    return changedFiles(chatStore().fileChanges(id)).map((f) => {
      const now = readChangedFile(ff, f.path)
      const status = changeStatus(f, now.text, now.exists)
      return {
        path: f.path,
        status,
        before: f.before,
        after: now.text,
        noDiff: f.tooLarge || now.tooLarge,
        turnIds: f.turnIds
      }
    })
  })

  handle(IPC.undoChanges, async (turnId: unknown): Promise<string[] | null> => {
    if (typeof turnId !== 'string' || !UUID.test(turnId)) throw new Error('Invalid message id.')
    const s = currentSession()
    const r = currentRecorder()
    if (!s || !r?.chatId) throw new Error('Open the chat first.')
    if (!r.turns.some((t) => t.id === turnId)) throw new Error('That message isn\u2019t in this chat.')
    const { key } = getApiKey()
    if (!key) throw new Error('Set your Anthropic API key first.')
    const preview = await s.rewindFiles(turnId, key, true)
    if (!preview.canRewind) throw new Error(undoProblem(preview.error))
    const files = (preview.filesChanged ?? []).map((p) => changeLabel(s.workingFolder, p))
    if (!files.length) throw new Error('Nothing to undo: the files are already as they were before this message.')
    const later = r.turns.slice(r.turns.findIndex((t) => t.id === turnId) + 1).some((t) => t.changedFiles?.length && !t.undone)
    const ok = await confirm(
      `Undo changes to ${files.length === 1 ? '1 file' : `${files.length} files`}?`,
      `${files.slice(0, 12).join('\n')}${files.length > 12 ? `\n…and ${files.length - 12} more` : ''}\n\n` +
        (later ? 'This puts them back as they were before this message, so later messages\u2019 changes are undone too. ' : 'This puts them back as they were before this message. ') +
        'Edits you made to them since are lost too. Changes made by shell commands aren\u2019t undone.',
      'Undo Changes'
    )
    if (!ok) return null
    const result = await s.rewindFiles(turnId, key, false)
    if (!result.canRewind) throw new Error(undoProblem(result.error))
    emitFor(s, r)({ kind: 'files-undone', turnId, files })
    return files
  })

  handle(IPC.searchChats, async (query: unknown): Promise<SearchResults> => {
    if (typeof query !== 'string') throw new Error('Invalid search.')
    const q = query.slice(0, 200)
    const chats = chatStore().searchChats(q)
    const team = currentTeam()
    if (!team || !teamData || !q.trim()) return { chats, shared: [] }
    try {
      const shared = await Promise.race([
        teamData.searchShared(team.id, q),
        new Promise<never>((_, fail) => setTimeout(() => fail(new Error('timed out')), 5000))
      ])
      return { chats, shared }
    } catch (err) {
      const message = (err as Error).message
      return {
        chats,
        shared: [],
        sharedProblem: /search_shared_chats|function/i.test(message)
          ? 'Searching inside shared chats needs the Stage 20 database update (see docs/SUPABASE.md).'
          : `Shared chats couldn\u2019t be searched: ${message}`
      }
    }
  })

  handle(IPC.chatFolders, () => knownFolders())

  handle(IPC.useFolder, (folder: unknown) => {
    if (typeof folder !== 'string' || !knownFolders().includes(folder)) throw new Error('That folder isn\u2019t one the app knows.')
    if (session?.running && !isBackground(session)) throw new Error('Stop the agent before changing the folder.')
    // A new chat there (a task's run in progress carries on in the background).
    switchFolder(folder)
    return state()
  })

  handle(IPC.setChatProfile, (ref: unknown) => {
    if (ref !== null && !parseProfileRef(ref)) throw new Error('Invalid profile.')
    if (ref !== null && !resolveProfile(ref as string)) throw new Error('That profile isn\u2019t available.')
    const s = currentSession()
    if (!s) throw new Error('Choose a working folder first.')
    s.setProfile(ref as string | null)
    const id = currentRecorder()?.chatId
    if (id) chatStore().setChatProfile(id, ref as string | null)
    return state()
  })

  // Settings → Team server (Dec 2026): another Supabase project without rebuilding.
  handle(IPC.testBackend, async (url: unknown, key: unknown) => {
    if (typeof url !== 'string' || typeof key !== 'string') throw new Error('Enter an address and a key.')
    const problem = backendInputProblem(url, key)
    if (problem) return { ok: false, message: problem }
    return checkBackend(parseBackendConfig(url, key)!)
  })
  handle(IPC.setBackend, async (url: unknown, key: unknown) => {
    if (typeof url !== 'string' || typeof key !== 'string') throw new Error('Enter an address and a key.')
    if (session?.running || backgrounds.size) throw new Error('Wait until the agent and your tasks have finished: Clippy restarts to switch projects.')
    const problem = backendInputProblem(url, key)
    if (problem) return { ok: false, message: problem }
    const config = parseBackendConfig(url, key)!
    const check = await checkBackend(config)
    if (!check.ok) return check
    await switchBackend({ url: config.url, key: config.anonKey })
    return check
  })
  handle(IPC.useBuiltInBackend, async () => {
    if (session?.running || backgrounds.size) throw new Error('Wait until the agent and your tasks have finished: Clippy restarts to switch projects.')
    await switchBackend(null)
  })

  handle(IPC.setChatModel, (model: unknown) => {
    if (model !== null && !isModelId(model)) throw new Error('Invalid model.')
    const s = currentSession()
    if (!s) throw new Error('Choose a working folder first.')
    s.setModel(model)
    const id = currentRecorder()?.chatId
    if (id) chatStore().setChatModel(id, model)
    return state()
  })

  handle(IPC.saveProfile, (id: unknown, def: unknown) => {
    if (id !== null && (typeof id !== 'string' || !UUID.test(id))) throw new Error('Invalid profile.')
    profileStore().save(id as string | null, def)
    return state()
  })

  // Workflows (Stage 35)
  handle(IPC.saveWorkflow, (id: unknown, def: unknown) => {
    if (id !== null && (typeof id !== 'string' || !UUID.test(id))) throw new Error('Invalid workflow.')
    workflowStore().save(id as string | null, def)
    return state()
  })
  handle(IPC.deleteWorkflow, async (id: unknown) => {
    const w = typeof id === 'string' && UUID.test(id) ? workflowStore().get(id) : null
    if (!w) throw new Error('That workflow doesn\u2019t exist any more.')
    const published = teamWorkflowRows.some((r) => r.id === w.id)
    const ok = await confirm(
      `Delete the workflow \u201c${w.def.name}\u201d?`,
      'Tasks that run it will say it\u2019s missing.' + (published ? ' The team\u2019s copy stays published until you unpublish it.' : ''),
      'Delete'
    )
    if (ok) workflowStore().delete(w.id)
    return state()
  })
  handle(IPC.publishWorkflow, async (id: unknown, versionArg: unknown) => {
    const team = currentTeam()
    if (!team || !teamData || (team.role !== 'owner' && team.role !== 'admin')) throw new Error('Only the team\u2019s owner or an admin can publish workflows.')
    if (teamWorkflowsProblem) throw new Error(teamWorkflowsProblem)
    const w = typeof id === 'string' && UUID.test(id) ? workflowStore().get(id) : null
    if (!w) throw new Error('That workflow doesn\u2019t exist any more.')
    // Its steps' profiles must be ones the team has.
    const missing = w.def.steps.filter((st) => st.profileRef && !teamProfileRows.some((r) => r.id === parseProfileRef(st.profileRef)!.id))
    if (missing.length) {
      throw new Error(`Publish the profile${missing.length === 1 ? '' : 's'} its steps use first (${[...new Set(missing.map((st) => profileLabel(st.profileRef)?.name ?? 'a missing profile'))].join(', ')}).`)
    }
    const latest = versionStore().latest('workflow', w.id) || versionStore().record('workflow', w.id, w.def)
    const version = typeof versionArg === 'number' && Number.isInteger(versionArg) ? versionArg : latest
    const def = version === latest ? w.def : parseWorkflowDef(versionStore().get('workflow', w.id, version))
    const ok = await confirm(
      `Publish version ${version} of \u201c${def.name}\u201d to ${team.name}?`,
      'Everyone in the team can run it, with their own key, in their own folders: its inputs, steps and checks. People already using it keep their version until they update.',
      'Publish'
    )
    if (!ok) return state()
    await teamData.publishWorkflow(team.id, w.id, def, version)
    await loadTeamWorkflows()
    return state()
  })
  handle(IPC.unpublishWorkflow, async (id: unknown) => {
    const team = currentTeam()
    if (!team || !teamData) throw new Error('Sign in to a team first.')
    if (typeof id !== 'string' || !UUID.test(id)) throw new Error('Invalid workflow.')
    await teamData.unpublishWorkflow(team.id, id)
    await loadTeamWorkflows()
    return state()
  })
  handle(IPC.chooseWorkflowFile, async () => {
    const folder = getWorkingFolder()
    if (!folder) throw new Error('Choose a working folder first.')
    const opts = { title: 'Choose a file in the working folder', defaultPath: folder, properties: ['openFile'] as 'openFile'[] }
    const result = mainWindow ? await dialog.showOpenDialog(mainWindow, opts) : await dialog.showOpenDialog(opts)
    const file = result.canceled ? null : (result.filePaths[0] ?? null)
    if (!file) return null
    const rel = relative(safeRealpath(folder), safeRealpath(file))
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new Error('Choose a file inside the working folder.')
    return rel.split(sep).join('/')
  })
  handle(IPC.runWorkflow, async (ref: unknown, rawInputs: unknown) => {
    const def = typeof ref === 'string' ? resolveWorkflow(ref) : null
    if (!def) throw new Error('That workflow isn\u2019t there any more.')
    const inputs = parseInputs(def, rawInputs)
    const s = currentSession()
    const r = currentRecorder()
    if (!s || !r) throw new Error('Choose a working folder first.')
    if (s.running || workflowActive) throw new Error('Wait for the agent to finish first.')
    if (r.chatId) throw new Error('A workflow runs in a new chat: start one first.')
    const { key } = getApiKey()
    if (!key) throw new Error('Add your Anthropic API key first.')
    if (usageState().blocked) throw new Error('Your monthly budget is reached, so the workflow can\u2019t run.')
    const helpers = workflowHelpers(def, s.workingFolder, key)
    const firstInput = def.inputs.map((i) => inputs[i.name]).find(Boolean)
    const title = `${def.name}${firstInput ? `: ${firstInput}` : ''}`.slice(0, 120)
    const emit = emitFor(s, r)
    let lastTurn: string | null = null
    workflowActive = { session: s, name: def.name }
    notifyAccountChanged()
    void runWorkflow(def, inputs, {
      ...helpers,
      send: async (text, profileRef, _index, connectors) => {
        if (usageState().blocked) return { ok: false, stopped: true, answer: '', helpersUsed: [] }
        const tid = randomUUID()
        lastTurn = tid
        s.setProfile(profileRef)
        s.setStepConnectors(connectors)
        const label = profileLabel(profileRef)
        r.userSent(tid, text, s.chatModes, [], title, label)
        const wc = mainWindow?.webContents
        if (wc && !wc.isDestroyed() && session === s) wc.send(IPC.turnStarted, { turnId: tid, prompt: text, modes: s.chatModes, profile: label?.name ?? null })
        const answer = new AnswerCollector(tid)
        let done: Extract<AgentEvent, { kind: 'done' }> | null = null
        await s.run(text, key, (e) => {
          answer.add(e)
          if (e.kind === 'done') done = e
          emit(e)
        }, tid)
        const d = done as Extract<AgentEvent, { kind: 'done' }> | null
        return { ok: Boolean(d?.ok), stopped: d ? d.stopped : true, answer: answer.text, helpersUsed: [...answer.helpers] }
      },
      note: (_i, text, outcome) => {
        if (lastTurn) emit({ kind: 'workflow-note', turnId: lastTurn, text, outcome })
      }
    })
      .catch((err) => {
        if (lastTurn) emit({ kind: 'workflow-note', turnId: lastTurn, text: `The workflow stopped: ${(err as Error).message}`, outcome: 'failed' })
      })
      .finally(() => {
        if (!s.running) s.setStepConnectors(null)
        workflowActive = null
        notifyAccountChanged()
      })
    return state()
  })

  // Data Studio (Stage 37)
  const dataFolder = (): string => {
    const f = getWorkingFolder()
    if (!f) throw new Error('Choose a working folder first.')
    return f
  }
  const openData = (): { folder: string; files: string[]; engine: DataEngine } => {
    const folder = dataFolder()
    if (!dataSession || dataSession.folder !== folder) throw new Error('Choose the files to look at first.')
    return dataSession
  }
  handle(IPC.dataFiles, () => listDataFiles(dataFolder()))
  handle(IPC.dataOpen, async (files: unknown) => {
    const folder = dataFolder()
    if (!Array.isArray(files) || files.length > MAX_FILES || !files.every((f) => typeof f === 'string' && f.length < 1000)) throw new Error('Choose the files to load.')
    if ((files as string[]).some((f) => importRef(f) !== null && !UUID.test(importRef(f)!))) throw new Error('Choose the files to load.')
    dataSession?.engine.close()
    dataSession = null
    const engine = await DataEngine.open(folder, files as string[], dataTemp(), (id) => importStore().latest(id))
    dataSession = { folder, files: engine.tables.map((t) => t.file).filter((f, i, a) => a.indexOf(f) === i), engine }
    return { tables: engine.tables, problems: engine.problems }
  })
  handle(IPC.dataAsk, async (question: unknown, previous: unknown) => {
    const d = openData()
    if (typeof question !== 'string' || !question.trim() || question.length > 4000) throw new Error('Ask a question first.')
    if (!d.engine.tables.length) throw new Error('Load at least one file first.')
    const { key } = getApiKey()
    if (!key) throw new Error('Add your Anthropic API key first.')
    if (usageState().blocked) throw new Error('Your monthly budget is reached.')
    const prev = previous && typeof previous === 'object' && typeof (previous as { sql?: unknown }).sql === 'string'
      ? { sql: String((previous as { sql: string }).sql).slice(0, 100_000), error: typeof (previous as { error?: unknown }).error === 'string' ? String((previous as { error: string }).error).slice(0, 2000) : null }
      : null
    dataAgentStop?.abort()
    const abort = new AbortController()
    dataAgentStop = abort
    let p: Awaited<ReturnType<typeof proposeSql>>
    try {
      p = await proposeSql(d.engine, question.trim(), key, d.folder, prev, abort)
    } catch (err) {
      if (abort.signal.aborted) throw new Error('Stopped.')
      throw err
    } finally {
      if (dataAgentStop === abort) dataAgentStop = null
    }
    recordLabelledUsage('Data Studio', { costUsd: p.costUsd, inputTokens: p.inputTokens, outputTokens: p.outputTokens, model: p.model })
    const team = currentTeam()
    if (team) void syncUsage(team.id)
    return { sql: p.sql, explanation: p.explanation }
  })
  handle(IPC.dataQuery, async (sql: unknown) => {
    if (typeof sql !== 'string') throw new Error('Write a query first.')
    return openData().engine.query(sql)
  })
  handle(IPC.dataStop, () => {
    dataSession?.engine.interrupt()
    dataAgentStop?.abort()
  })
  handle(IPC.dataExport, async (sql: unknown, format: unknown) => {
    const d = openData()
    if (typeof sql !== 'string') throw new Error('Write a query first.')
    if (format !== 'csv' && format !== 'xlsx') throw new Error('Choose CSV or Excel.')
    const r = await d.engine.all(sql)
    const opts = { title: 'Save the results in the working folder', defaultPath: join(d.folder, `results.${format}`), filters: [{ name: format === 'csv' ? 'CSV' : 'Excel', extensions: [format] }] }
    const res = mainWindow ? await dialog.showSaveDialog(mainWindow, opts) : await dialog.showSaveDialog(opts)
    if (res.canceled || !res.filePath) return null
    const root = safeRealpath(d.folder)
    const target = join(safeRealpath(dirname(res.filePath)), basename(res.filePath))
    const rel = relative(root, target)
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new Error('Save it inside the working folder.')
    const columns = r.columns.map((c) => c.name)
    writeFileSync(target, format === 'csv' ? toCsv(columns, r.rows) : writeXlsx(columns, r.rows))
    return rel.split(sep).join('/')
  })
  const queriesHere = () => queryStore().list(dataFolder())

  // Data imports and the data tools in chats (Stage 45)
  const importId = (v: unknown): string => {
    if (typeof v !== 'string' || !UUID.test(v)) throw new Error('Invalid import.')
    return v
  }
  handle(IPC.dataImports, () => importStore().list().map((i) => ({ ...i, running: importStore().isRunning(i.id) })))
  handle(IPC.saveDataImport, (id: unknown, def: unknown, secret: unknown) => {
    const d = (def && typeof def === 'object' ? def : {}) as { source?: { kind?: unknown; path?: unknown } }
    const existing = id === null ? null : importStore().get(importId(id))
    // A file must have been chosen in the dialog (or be the one it already had).
    if (d.source?.kind === 'file' && !chosenImportFiles.has(String(d.source.path)) && !(existing?.source.kind === 'file' && existing.source.path === d.source.path)) {
      throw new Error('Choose the file with Choose file…')
    }
    const saved = importStore().save(id === null ? null : importId(id), def)
    if (typeof secret === 'string') {
      if (secret.length > 4000) throw new Error('That key is too long.')
      if (secret) importSecretStore().setItem(saved, secret)
    }
    const imp = importStore().get(saved)
    if (imp && (imp.source.kind !== 'url' || !imp.source.headerName)) importSecretStore().removeItem(saved)
    return saved
  })
  handle(IPC.deleteDataImport, async (id: unknown) => {
    const imp = importStore().get(importId(id))
    if (!imp) return
    if (!(await confirm(`Delete the import “${imp.name}”?`, 'Its kept versions are deleted too. Saved queries that use it stop working.', 'Delete'))) return
    importStore().delete(imp.id)
    importSecretStore().removeItem(imp.id)
  })
  handle(IPC.runDataImport, (id: unknown) => importStore().run(importId(id)))
  handle(IPC.dataImportRuns, (id: unknown) => importStore().runs(importId(id)))
  handle(IPC.chooseImportFile, async () => {
    const opts = { title: 'Choose a data file to bring in', properties: ['openFile' as const], filters: [{ name: 'Data files', extensions: ['csv', 'tsv', 'txt', 'json', 'jsonl', 'ndjson', 'parquet', 'xlsx'] }] }
    const res = mainWindow ? await dialog.showOpenDialog(mainWindow, opts) : await dialog.showOpenDialog(opts)
    const path = res.canceled ? null : (res.filePaths[0] ?? null)
    if (path) chosenImportFiles.add(path)
    return path
  })
  handle(IPC.importConnectorTools, () =>
    connectors()
      .info()
      .filter((c) => c.enabled)
      .flatMap((c) => c.tools.filter((t) => t.readOnly).map((t) => ({ connector: c.def.id, connectorName: c.def.name, tool: t.name, title: t.title })))
  )
  handle(IPC.dataTools, () => getDataTools())

  // Report a problem (Stage 46)
  handle(IPC.reportDraft, async (): Promise<ReportDraft> => {
    let screenshot: string | null = null
    try {
      if (mainWindow && !mainWindow.isDestroyed()) {
        let img = await mainWindow.webContents.capturePage()
        if (img.getSize().width > 1600) img = img.resize({ width: 1600 })
        const url = img.toDataURL()
        screenshot = url.length < 3_000_000 ? url : null
      }
    } catch {
      screenshot = null
    }
    const t = currentTeam()
    const a = account?.state()
    const feature = <T,>(fn: () => T, fallback: T): T => {
      try {
        return fn()
      } catch {
        return fallback
      }
    }
    const diagnostics = diagnosticsText({
      appVersion: app.getVersion(),
      electron: process.versions.electron ?? '',
      macOS: feature(() => process.getSystemVersion(), osRelease()),
      arch: process.arch,
      databaseVersion: feature(() => (chatStore().database.prepare('PRAGMA user_version').get() as { user_version: number }).user_version, -1),
      features: {
        'Signed in': Boolean(a?.signedIn),
        'In a team': t ? t.role : 'no',
        'Approval mode': feature(() => String(getApprovalMode()), '?'),
        'Connectors on': feature(() => connectors().info().filter((c) => c.enabled).length, 0),
        'Email connected': feature(() => Boolean(mailAccounts().account), false),
        'Computer use': feature(() => getComputerSettings().enabled, false),
        'Web search': feature(() => getWebSettings().search, '?'),
        'Web pages': feature(() => getWebSettings().fetch, '?'),
        'Data tools in chats': feature(() => getDataTools(), false),
        Imports: feature(() => importStore().list().length, 0),
        'Scheduled tasks': feature(() => taskStore().list().length, 0),
        'Live shared chats': t ? (liveStatus ?? 'unknown') : 'not in a team',
        'Side threads': t ? (mentionsState ? 'set up' : 'not set up') : 'not in a team'
      },
      recentErrors: appLog?.recentErrors() ?? []
    })
    return { diagnostics, log: (appLog?.recent(400) ?? []).join('\n'), screenshot, destination: t ? { kind: 'team', teamName: t.name } : { kind: 'file' } }
  })
  handle(IPC.sendReport, async (raw: unknown): Promise<ReportOutcome> => {
    const report = cleanReport(raw)
    const t = currentTeam()
    let why: string | null = null
    if (t && teamData) {
      const r = await teamData.sendProblemReport(t.id, app.getVersion(), report)
      if (r === 'sent') return { sent: 'team', teamName: t.name }
      why = `${t.name} can\u2019t receive reports yet (its Stage 46 database update isn\u2019t there), so it\u2019s saved as a file instead.`
    }
    const at = new Date()
    const opts = {
      title: 'Save the problem report',
      defaultPath: join(app.getPath('downloads'), `Clippy problem report ${at.toISOString().slice(0, 10)}.zip`),
      filters: [{ name: 'Zip', extensions: ['zip'] }]
    }
    const res = mainWindow ? await dialog.showSaveDialog(mainWindow, opts) : await dialog.showSaveDialog(opts)
    if (res.canceled || !res.filePath) return null
    const files = [{ name: 'report.txt', data: Buffer.from(reportText(report, at)) }]
    if (report.log) files.push({ name: 'log.txt', data: Buffer.from(report.log) })
    if (report.screenshot) files.push({ name: 'screenshot.png', data: Buffer.from(report.screenshot.split(',')[1]!, 'base64') })
    writeFileSync(res.filePath, zipFiles(files))
    return { sent: 'file', file: basename(res.filePath), why }
  })
  const reportsTeam = (): TeamSummary => {
    const t = team()
    if (t.role !== 'owner' && t.role !== 'admin') throw new Error('Only the team\u2019s owner and admins can see its reports.')
    return t
  }
  handle(IPC.problemReports, async () => {
    const list = await teamData!.problemReports(reportsTeam().id)
    return list === 'missing' ? null : list
  })
  handle(IPC.setReportStatus, async (id: unknown, status: unknown) => {
    reportsTeam()
    if (status !== 'new' && status !== 'seen' && status !== 'done') throw new Error('Choose a status.')
    await teamData!.setReportStatus(uuid(id, 'report'), status)
  })
  handle(IPC.removeReport, async (id: unknown) => {
    reportsTeam()
    if (!(await confirm('Remove this report?', 'It\u2019s removed for the team\u2019s owner and admins.', 'Remove'))) return
    await teamData!.removeReport(uuid(id, 'report'))
  })
  handle(IPC.setDataTools, (on: unknown) => setDataTools(on === true))
  handle(IPC.savedQueries, () => queriesHere())
  handle(IPC.saveQuery, (id: unknown, name: unknown, sql: unknown) => {
    const d = openData()
    if (id !== null && (typeof id !== 'string' || !UUID.test(id))) throw new Error('Invalid query.')
    queryStore().save(id as string | null, d.folder, String(name ?? ''), String(sql ?? ''), d.files)
    return queriesHere()
  })
  handle(IPC.deleteQuery, (id: unknown) => {
    if (typeof id !== 'string' || !UUID.test(id)) throw new Error('Invalid query.')
    queryStore().delete(id)
    setTodayLayout(parseLayout(getTodayLayout()).filter((i) => i.key !== `query:${id}`))
    return queriesHere()
  })
  handle(IPC.setQueryWidget, async (id: unknown, kind: unknown) => {
    const q = typeof id === 'string' ? queryStore().get(id) : null
    if (!q) throw new Error('That query isn\u2019t saved any more.')
    if (kind !== null && !isWidgetKind(kind)) throw new Error('Choose how it shows.')
    queryStore().setWidget(q.id, kind as WidgetKind | null)
    if (kind === null) setTodayLayout(parseLayout(getTodayLayout()).filter((i) => i.key !== `query:${q.id}`))
    else await refreshSavedQuery(q.id)
    return queryStore().list(q.folder)
  })
  handle(IPC.refreshQueryWidget, async (id: unknown) => {
    if (typeof id !== 'string' || !UUID.test(id)) throw new Error('Invalid query.')
    await refreshSavedQuery(id)
  })

  // Versions, experiments and the playground (Stage 36)
  const kindOf = (k: unknown): VersionedKind => {
    if (k !== 'profile' && k !== 'workflow') throw new Error('Unknown kind.')
    return k
  }
  const mineId = (kind: VersionedKind, id: unknown): string => {
    const ok = typeof id === 'string' && UUID.test(id) && (kind === 'profile' ? profileStore().get(id) : workflowStore().get(id))
    if (!ok) throw new Error(`That ${kind} isn\u2019t one of yours (any more).`)
    return id as string
  }
  const versionDef = (kind: VersionedKind, id: string, version: number): ProfileDef | WorkflowDef => {
    const raw = versionStore().get(kind, id, version)
    if (raw === null) throw new Error(`Version ${version} isn\u2019t there.`)
    return kind === 'profile' ? parseProfileDef(raw) : parseWorkflowDef(raw)
  }
  const changes = (kind: VersionedKind, a: ProfileDef | WorkflowDef, b: ProfileDef | WorkflowDef): string[] =>
    kind === 'profile' ? profileChanges(a as ProfileDef, b as ProfileDef) : workflowChanges(a as WorkflowDef, b as WorkflowDef)

  handle(IPC.listVersions, (k: unknown, id: unknown) => {
    const kind = kindOf(k)
    const key = mineId(kind, id)
    const list = versionStore().list(kind, key)
    return list.map((v, i) => {
      const prev = list[i + 1]
      let what: string[] = ['First version']
      try {
        if (prev) what = changes(kind, versionDef(kind, key, prev.version), versionDef(kind, key, v.version))
      } catch {
        what = ['(can\u2019t be compared)']
      }
      return { version: v.version, savedAt: v.savedAt, changes: what }
    })
  })
  handle(IPC.compareVersions, (k: unknown, id: unknown, from: unknown, to: unknown) => {
    const kind = kindOf(k)
    const key = mineId(kind, id)
    if (typeof from !== 'number' || typeof to !== 'number') throw new Error('Choose two versions.')
    return changes(kind, versionDef(kind, key, from), versionDef(kind, key, to))
  })
  handle(IPC.restoreVersion, (k: unknown, id: unknown, version: unknown) => {
    const kind = kindOf(k)
    const key = mineId(kind, id)
    if (typeof version !== 'number') throw new Error('Choose a version.')
    const def = versionDef(kind, key, version)
    if (kind === 'profile') profileStore().save(key, def)
    else workflowStore().save(key, def)
    return state()
  })
  handle(IPC.useLatestTeamVersion, (k: unknown, id: unknown) => {
    const kind = kindOf(k)
    const row = kind === 'profile' ? teamProfileRows.find((r) => r.id === id) : teamWorkflowRows.find((r) => r.id === id)
    if (!row) throw new Error('That isn\u2019t one of the team\u2019s any more.')
    const pin = versionStore().pin(kind, row.id)
    versionStore().setPin(kind, row.id, row.version, row.def, pin?.followLatest ?? false)
    return state()
  })
  handle(IPC.followTeamLatest, (k: unknown, id: unknown, on: unknown) => {
    const kind = kindOf(k)
    const row = kind === 'profile' ? teamProfileRows.find((r) => r.id === id) : teamWorkflowRows.find((r) => r.id === id)
    if (!row) throw new Error('That isn\u2019t one of the team\u2019s any more.')
    const pin = versionStore().pin(kind, row.id)
    if (on === true) versionStore().setPin(kind, row.id, row.version, row.def, true)
    else versionStore().setPin(kind, row.id, pin?.version ?? row.version, pin?.def ?? row.def, false)
    return state()
  })
  handle(IPC.listExperiments, (k: unknown, id: unknown) => {
    const kind = kindOf(k)
    const key = mineId(kind, id)
    return versionStore().experiments(kind === 'profile' ? profileRef('mine', key) : `workflow:${workflowRef('mine', key)}`)
  })
  handle(IPC.deleteExperiment, (id: unknown) => {
    if (typeof id !== 'string' || !UUID.test(id)) throw new Error('Invalid experiment.')
    versionStore().removeExperiment(id)
  })
  handle(IPC.runExperiment, async (k: unknown, id: unknown, rawVariant: unknown): Promise<Experiment> => {
    const kind = kindOf(k)
    const key = mineId(kind, id)
    const v = (rawVariant && typeof rawVariant === 'object' ? rawVariant : {}) as Record<string, unknown>
    const version = typeof v.version === 'number' ? v.version : versionStore().latest(kind, key)
    const model = typeof v.model === 'string' && /^claude-[a-z0-9-]+$/.test(v.model) ? v.model : null
    const def = versionDef(kind, key, version)
    const target = kind === 'profile' ? profileRef('mine', key) : `workflow:${workflowRef('mine', key)}`
    if (experimentsRunning.has(target)) throw new Error('An experiment is already running for it.')
    const { key: apiKey } = getApiKey()
    if (!apiKey) throw new Error('Add your Anthropic API key first.')
    if (usageState().blocked) throw new Error('Your monthly budget is reached, so experiments can\u2019t run.')
    experimentsRunning.add(target)
    const label = `Experiment: ${def.name} v${version}`
    const progress = (done: number, total: number): void => {
      const wc = mainWindow?.webContents
      if (wc && !wc.isDestroyed()) wc.send(IPC.experimentProgress, { target, done, total })
    }
    const score = async (prompt: string) => {
      const r = await structuredAnswer(apiKey, experimentsRoot(), prompt, SCORE_SCHEMA as unknown as Record<string, unknown>, 'You score an AI agent\u2019s answers fairly and consistently. Answer only with the requested JSON.', 'The scorer')
      recordLabelledUsage(label, { costUsd: r.costUsd, inputTokens: r.inputTokens, outputTokens: r.outputTokens, model: REVIEW_MODEL })
      return { output: r.output, costUsd: r.costUsd, error: r.error }
    }
    try {
      mkdirSync(experimentsRoot(), { recursive: true })
      let cases: ExperimentCase[]
      const results = new Map<string, CaseResult>()
      if (kind === 'profile') {
        const p = { ...(def as ProfileDef), ...(model ? { model } : {}) }
        if (!p.tests.length) throw new Error('Add test prompts first.')
        cases = p.tests.map((t) => ({ id: t.id, label: t.prompt, task: t.prompt, expected: t.expected }))
        const answers = new Map<string, { answer: string; ms: number }>()
        const run = await runProfileTests(`${key}-experiment`, p, experimentsRoot(), {
          apiKey,
          open: (folder) => unattendedSession(folder, SCRATCH_REF, (ref) => (ref === SCRATCH_REF ? resolved(SCRATCH_REF, p) : null)),
          review: (criteria, task, answer, folder) => reviewAnswer(apiKey, folder, criteria, task, answer),
          onUsage: (u) => recordLabelledUsage(label, u),
          onAnswer: (testId, answer, ms) => answers.set(testId, { answer, ms }),
          onProgress: (done, total) => progress(done, total + 1)
        })
        for (const r of run.results) {
          const t = p.tests.find((x) => x.id === r.testId)
          results.set(r.testId, { answer: answers.get(r.testId)?.answer ?? r.answer, costUsd: r.costUsd, ms: answers.get(r.testId)?.ms ?? 0, error: r.error, checksPass: t?.checks.length ? r.pass : null })
        }
      } else {
        const w = def as WorkflowDef
        if (!w.tests.length) throw new Error('Add test cases first.')
        cases = w.tests.map((t) => ({ id: t.id, label: inputsLabel(t.inputs), task: `${w.name} with ${inputsLabel(t.inputs)}`, expected: t.expected }))
        const base = join(experimentsRoot(), `${key}-workflow`)
        rmSync(base, { recursive: true, force: true })
        for (const [i, t] of w.tests.entries()) {
          const folder = join(base, `${i + 1}-${t.id}`)
          mkdirSync(folder, { recursive: true })
          // Another model, for every step: each step's profile with that model (the default profile too).
          const override = (ref: string): ResolvedProfile | null => {
            if (!model) return null
            if (ref === SCRATCH_REF) return resolved(SCRATCH_REF, parseProfileDef({ name: 'Default', model }))
            const base = resolveProfile(ref)
            return base ? { ...base, model } : null
          }
          const session = unattendedSession(folder, null, override)
          const started = Date.now()
          let cost = 0
          let last = ''
          let error: string | null = null
          try {
            const helpers = workflowHelpers(w, folder, apiKey)
            const res = await runWorkflow(w, parseInputs(w, t.inputs), {
              ...helpers,
              send: async (text, ref, _i, connectors) => {
                const tid = randomUUID()
                session.setProfile(ref ?? (model ? SCRATCH_REF : null))
                session.setStepConnectors(connectors)
                const a = new AnswerCollector(tid)
                let done: Extract<AgentEvent, { kind: 'done' }> | null = null
                let runModel: string | null = null
                await session.run(text, apiKey, (e) => {
                  a.add(e)
                  if (e.kind === 'started' && e.model) runModel = e.model
                  if (e.kind === 'done') {
                    done = e
                    cost += e.costUsd
                    recordLabelledUsage(label, { costUsd: e.costUsd, inputTokens: e.inputTokens, outputTokens: e.outputTokens, model: runModel })
                  }
                }, tid)
                const d = done as Extract<AgentEvent, { kind: 'done' }> | null
                last = a.text
                return { ok: Boolean(d?.ok), stopped: d ? d.stopped : true, answer: a.text, helpersUsed: [...a.helpers] }
              },
              note: () => {}
            })
            if (res.status === 'error') error = res.note
            else if (res.status === 'stopped') error = res.note
          } catch (err) {
            error = (err as Error).message
          }
          results.set(t.id, { answer: last, costUsd: cost, ms: Date.now() - started, error, checksPass: null })
          progress(i + 1, w.tests.length + 1)
        }
      }
      const rows = await scoreCases(cases, results, def.rubric, { score })
      progress(1, 1)
      const team = currentTeam()
      if (team) void syncUsage(team.id)
      return versionStore().addExperiment({ target, variant: { version, model }, at: Date.now(), rows })
    } finally {
      experimentsRunning.delete(target)
    }
  })
  handle(IPC.playground, async (rawDef: unknown, message: unknown): Promise<PlaygroundResult> => {
    const def = parseProfileDef(rawDef)
    if (typeof message !== 'string' || !message.trim() || message.length > 20_000) throw new Error('Type a message to try.')
    const { key: apiKey } = getApiKey()
    if (!apiKey) throw new Error('Add your Anthropic API key first.')
    if (usageState().blocked) throw new Error('Your monthly budget is reached.')
    const folder = join(experimentsRoot(), 'playground', randomUUID())
    mkdirSync(folder, { recursive: true })
    const session = unattendedSession(folder, SCRATCH_REF, (ref) => (ref === SCRATCH_REF ? resolved(SCRATCH_REF, def) : null))
    const turnId = randomUUID()
    let chat = chatReducer(initialChat, { type: 'user-sent', turnId, prompt: message })
    let model: string | null = null
    let cost = 0
    let error: string | null = null
    const started = Date.now()
    try {
      await session.run(message.trim(), apiKey, (e) => {
        chat = chatReducer(chat, { type: 'event', event: e })
        if (e.kind === 'started' && e.model) model = e.model
        if (e.kind === 'done') {
          cost += e.costUsd
          recordLabelledUsage(`Playground: ${def.name}`, { costUsd: e.costUsd, inputTokens: e.inputTokens, outputTokens: e.outputTokens, model })
          if (!e.ok) error = e.errors.join(' ') || 'The run ended with an error.'
        }
      }, turnId)
    } catch (err) {
      error = (err as Error).message
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
    const turn = chat.turns[0]!
    return {
      answer: turn.items.flatMap((i) => (i.type === 'text' ? [i.text] : [])).join('\n\n'),
      steps: turn.items.flatMap((i) => (i.type === 'step' ? [{ label: i.label, status: i.status }] : [])),
      costUsd: cost,
      ms: Date.now() - started,
      model,
      error: error ?? (turn.errors.length ? turn.errors.join(' ') : null)
    }
  })

  handle(IPC.deleteProfile, async (id: unknown) => {
    const p = typeof id === 'string' && UUID.test(id) ? profileStore().get(id) : null
    if (!p) throw new Error('That profile doesn\u2019t exist any more.')
    const published = teamProfileRows.some((r) => r.id === p.id)
    const ok = await confirm(
      `Delete the profile \u201c${p.def.name}\u201d?`,
      'Chats and tasks that use it go back to the default.' + (published ? ' The team\u2019s copy stays published until you unpublish it.' : ''),
      'Delete'
    )
    if (!ok) return state()
    profileStore().delete(p.id)
    if (session?.profileRef === profileRef('mine', p.id) && !session.running) session.setProfile(null)
    return state()
  })

  handle(IPC.copyProfile, (ref: unknown) => {
    const p = typeof ref === 'string' ? resolveProfile(ref) : null
    const full = p ? (profilesInfo().find((x) => x.ref === p.ref)?.def ?? null) : null
    if (!full) throw new Error('That profile isn\u2019t available.')
    const copy = profileStore().save(null, { ...full, name: `${full.name} (copy)`.slice(0, 60) })
    return { state: state(), id: copy.id }
  })

  handle(IPC.publishProfile, async (id: unknown, versionArg: unknown) => {
    const team = currentTeam()
    if (!team || !teamData || (team.role !== 'owner' && team.role !== 'admin')) throw new Error('Only the team\u2019s owner or an admin can publish profiles.')
    const p = typeof id === 'string' && UUID.test(id) ? profileStore().get(id) : null
    if (!p) throw new Error('That profile doesn\u2019t exist any more.')
    // Stage 36: a chosen version, or the latest.
    const latest = versionStore().latest('profile', p.id) || versionStore().record('profile', p.id, p.def)
    const version = typeof versionArg === 'number' && Number.isInteger(versionArg) ? versionArg : latest
    const def = version === latest ? p.def : parseProfileDef(versionStore().get('profile', p.id, version))
    const ok = await confirm(
      `Publish version ${version} of \u201c${def.name}\u201d to ${team.name}?`,
      'Everyone in the team can pick it for their chats and tasks: its instructions, model, settings and test prompts. ' +
        'Skills and connectors it names work for people who have them.',
      'Publish'
    )
    if (!ok) return state()
    await teamData.publishProfile(team.id, p.id, def, version)
    await loadTeamProfiles()
    return state()
  })

  handle(IPC.unpublishProfile, async (id: unknown) => {
    const team = currentTeam()
    if (!team || !teamData) throw new Error('Sign in to a team first.')
    if (typeof id !== 'string' || !UUID.test(id)) throw new Error('Invalid profile.')
    await teamData.unpublishProfile(team.id, id)
    await loadTeamProfiles()
    return state()
  })

  handle(IPC.refreshProfiles, async () => {
    await loadTeamProfiles()
    return state()
  })

  handle(IPC.runProfileTests, async (ref: unknown): Promise<ProfileTestRun> => {
    const info = profilesInfo().find((p) => p.ref === ref)
    if (!info) throw new Error('That profile isn\u2019t available.')
    if (!info.def.tests.length) throw new Error('Add a test prompt first.')
    if (testsRunning.has(info.id)) throw new Error('Its tests are already running.')
    const { key } = getApiKey()
    if (!key) throw new Error('Add your Anthropic API key first.')
    if (usageState().blocked) throw new Error('Your monthly budget is reached, so tests can\u2019t run.')
    testsRunning.add(info.id)
    const team = currentTeam()
    try {
      const run = await runProfileTests(info.id, info.def, profileTestsRoot(), {
        apiKey: key,
        open: (folder) =>
          new AgentSession(
            folder,
            getApprovalMode,
            getShellSettings,
            skillSet,
            () => ({
              ...sessionContextFor(folder),
              // Unattended: writes and (sandboxed) commands in the empty test folder are fine; anything else is refused.
              taskPolicy: { allowWrites: true, allowShell: true, allowConnectorChanges: false, allowWeb: true },
              unattended: true
            }),
            { sdkSessionId: null, modes: { plan: false, safe: false }, profileRef: info.ref }
          ),
        review: (criteria, task, answer, folder) => reviewAnswer(key, folder, criteria, task, answer),
        onUsage: (u) => {
          if (!u.costUsd && !u.inputTokens) return
          chatStore().recordUsage({
            runId: randomUUID(),
            chatId: null,
            teamId: team?.id ?? null,
            costUsd: u.costUsd,
            inputTokens: u.inputTokens,
            outputTokens: u.outputTokens,
            at: Date.now(),
            model: u.model,
            label: `Tests: ${info.def.name}`
          })
        },
        onProgress: (done, total) => {
          const wc = mainWindow?.webContents
          if (wc && !wc.isDestroyed()) wc.send(IPC.profileTestProgress, { ref: info.ref, done, total })
        }
      })
      if (info.scope === 'mine') profileStore().setLastRun(info.id, run)
      else teamTestRuns.set(info.id, run)
      if (team) void syncUsage(team.id)
      notifyAccountChanged()
      return run
    } finally {
      testsRunning.delete(info.id)
    }
  })

  handle(IPC.revealProfileTests, (ref: unknown) => {
    const info = profilesInfo().find((p) => p.ref === ref)
    if (!info) throw new Error('That profile isn\u2019t available.')
    shell.showItemInFolder(testsFolder(profileTestsRoot(), info.id))
  })

  handle(IPC.gitState, async () => {
    const folder = getWorkingFolder()
    return folder ? gitState(folder) : { kind: 'none' as const }
  })

  handle(IPC.gitDiff, async (path: unknown, from: unknown) => {
    const folder = getWorkingFolder()
    if (!folder) throw new Error('Choose a working folder first.')
    if (typeof path !== 'string' || (from !== undefined && typeof from !== 'string')) throw new Error('Invalid path.')
    return gitFileDiff(folder, path, from)
  })

  handle(IPC.todayPage, async () => {
    await loadTeamPages()
    return todayPage()
  })

  handle(IPC.saveTodayLayout, (items: unknown) => {
    setTodayLayout(parseLayout(items))
  })

  handle(IPC.refreshWidget, (id: unknown) => {
    runner().queueRun(taskId(id).id)
    return state()
  })

  handle(IPC.refreshAllWidgets, () => {
    for (const t of taskStore().list()) if (t.widget) runner().queueRun(t.id)
    for (const q of queryStore().list()) if (q.widget) void refreshSavedQuery(q.id).then(notifyAccountChanged)
    return state()
  })

  handle(IPC.addBuiltinWidget, (id: unknown) => {
    if (!BUILTIN_WIDGETS.some((b) => b.id === id)) throw new Error('Unknown widget.')
    const layout = parseLayout(getTodayLayout())
    const key = builtinKey(id as BuiltinWidget)
    if (!layout.some((i) => i.key === key)) setTodayLayout([...layout, { key, wide: id === 'spend-by-day' }])
  })

  handle(IPC.removeWidget, (key: unknown) => {
    if (typeof key !== 'string') throw new Error('Invalid widget.')
    if (key.startsWith('task:')) taskStore().setWidget(taskId(key.slice(5)).id, null)
    if (key.startsWith('query:') && UUID.test(key.slice(6))) queryStore().setWidget(key.slice(6), null)
    setTodayLayout(parseLayout(getTodayLayout()).filter((i) => i.key !== key))
    return state()
  })

  handle(IPC.publishTodayPage, async (name: unknown) => {
    const team = currentTeam()
    if (!team || !teamData || !isAdminOfTeam()) throw new Error('Only the team\u2019s owner or an admin can publish pages.')
    const page = todayPage()
    const tasks = new Map(taskStore().list().map((t) => [t.id, t]))
    const template = parseTemplate({
      name,
      widgets: page.widgets
        .filter((w) => w.source === 'task' && w.taskId && tasks.get(w.taskId))
        .map((w) => {
          const t = tasks.get(w.taskId!)!
          return { name: t.name, kind: t.widget, prompt: t.prompt, cadence: t.cadence, wide: w.wide }
        }),
      builtins: page.widgets.filter((w) => w.source === 'builtin').map((w) => ({ id: w.key.slice('builtin:'.length), wide: w.wide }))
    })
    const same = teamPageRows.find((r) => r.page.name === template.name)
    const ok = await confirm(
      `${same ? 'Update' : 'Publish'} the page \u201c${template.name}\u201d for ${team.name}?`,
      `Everyone in the team can add its ${template.widgets.length + template.builtins.length} widgets to their Today page. ` +
        'Each widget\u2019s name, what the agent does and its schedule are shared; folders, results and chats aren\u2019t.',
      same ? 'Update' : 'Publish'
    )
    if (ok) {
      await teamData.publishPage(team.id, same?.id ?? randomUUID(), template)
      await loadTeamPages()
    }
    return todayPage()
  })

  handle(IPC.unpublishTodayPage, async (id: unknown) => {
    const team = currentTeam()
    if (!team || !teamData) throw new Error('Sign in to a team first.')
    if (typeof id !== 'string' || !UUID.test(id)) throw new Error('Invalid page.')
    await teamData.unpublishPage(team.id, id)
    await loadTeamPages()
    return todayPage()
  })

  handle(IPC.applyTodayPage, async (id: unknown): Promise<boolean> => {
    const row = teamPageRows.find((r) => r.id === id)
    if (!row) throw new Error('That page isn\u2019t available any more.')
    const opts = {
      title: `Choose a folder for \u201c${row.page.name}\u201d`,
      message: 'Its widgets\u2019 tasks run in this folder.',
      properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[]
    }
    const picked = mainWindow ? await dialog.showOpenDialog(mainWindow, opts) : await dialog.showOpenDialog(opts)
    const folder = picked.canceled ? null : (picked.filePaths[0] ?? null)
    if (!folder) return false
    const list = row.page.widgets.map((w) => `\u2022 ${w.name}: ${w.prompt.slice(0, 160)}${w.prompt.length > 160 ? '\u2026' : ''}`).join('\n')
    const ok = await confirm(
      `Add \u201c${row.page.name}\u201d to your Today page?`,
      `${row.page.widgets.length ? `These tasks will run in ${folder} on their schedules, able to read and search files there (nothing else without your approval):\n${list}` : ''}` +
        `${row.page.builtins.length ? `\n\nBuilt-in widgets: ${row.page.builtins.map((b) => BUILTIN_WIDGETS.find((x) => x.id === b.id)!.name).join(', ')}.` : ''}`,
      'Add'
    )
    if (!ok) return false
    const layout: PageItem[] = parseLayout(getTodayLayout())
    for (const w of row.page.widgets) {
      let cadence
      try {
        cadence = parseCadence(w.cadence)
      } catch {
        cadence = { kind: 'daily' as const, at: '09:00' }
      }
      const t = taskStore().save(
        parseTask({ name: w.name, prompt: w.prompt, folder, cadence, policy: { allowWrites: false, allowShell: false, allowConnectorChanges: false }, widget: w.kind })
      )
      layout.push({ key: taskKey(t.id), wide: w.wide })
    }
    for (const b of row.page.builtins) if (!layout.some((i) => i.key === builtinKey(b.id))) layout.push({ key: builtinKey(b.id), wide: b.wide })
    setTodayLayout(layout)
    notifyAccountChanged()
    return true
  })

  handle(IPC.getMemory, () => new MemoryFile(memoryFile()).read())

  handle(IPC.saveMemory, (text: unknown, baseUpdatedAt: unknown) => {
    if (typeof text !== 'string') throw new Error('Invalid memory text.')
    if (baseUpdatedAt !== null && typeof baseUpdatedAt !== 'number') throw new Error('Invalid memory version.')
    return new MemoryFile(memoryFile()).write(text, baseUpdatedAt)
  })

  handle(IPC.setComputerSettings, async (next: unknown) => {
    if (!next || typeof next !== 'object') throw new Error('Invalid settings.')
    const r = next as Record<string, unknown>
    if (r.enabled !== undefined && typeof r.enabled !== 'boolean') throw new Error('Invalid settings.')
    if (r.blockedApps !== undefined && !(Array.isArray(r.blockedApps) && r.blockedApps.every((a) => typeof a === 'string'))) throw new Error('Invalid settings.')
    if (r.enabled === true && !getComputerSettings().enabled) {
      const ok = await confirm(
        'Turn on computer use?',
        'The agent will be able to see your main display and use the mouse and keyboard in other apps. Every action waits for your approval, ' +
          'and it never acts on Clippy, System Settings, password managers, terminals or password prompts. Screenshots of your screen are sent ' +
          'to Anthropic with your messages, so close anything private first. Press Esc or Stop to end it at any time.',
        'Turn On'
      )
      if (!ok) return state()
    }
    setComputerSettings({
      ...(r.enabled !== undefined ? { enabled: r.enabled as boolean } : {}),
      ...(r.blockedApps !== undefined ? { blockedApps: r.blockedApps as string[] } : {})
    })
    return state()
  })

  handle(IPC.computerShot, () => {
    const shot = session ? computerControllers.get(session)?.lastShot : null
    return shot ? { dataUrl: `data:image/jpeg;base64,${shot.jpeg.toString('base64')}`, width: shot.width, height: shot.height } : null
  })

  handle(IPC.requestAccessibility, () => {
    try {
      systemPreferences.isTrustedAccessibilityClient(true)
    } catch {
      // Not on macOS.
    }
    return state()
  })

  handle(IPC.openPrivacySettings, (pane: unknown) => {
    const anchor = pane === 'accessibility' ? 'Privacy_Accessibility' : pane === 'screen' ? 'Privacy_ScreenCapture' : null
    if (!anchor) throw new Error('Unknown settings pane.')
    void shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${anchor}`)
  })

  handle(IPC.computerOverlayState, () => computerRuntime().current)

  handle(IPC.setVoiceSettings, (next: unknown) => {
    if (!next || typeof next !== 'object') throw new Error('Invalid voice settings.')
    const r = next as Partial<VoiceSettings>
    if (r.shortcut !== undefined) {
      if (typeof r.shortcut !== 'string' || (r.shortcut && !isValidAccelerator(r.shortcut))) throw new Error('That isn\u2019t a shortcut Clippy can use.')
      if (r.shortcut && r.shortcut === getCaptureShortcut()) throw new Error('That\u2019s already the capture shortcut.')
      if (r.shortcut && r.shortcut === getSummonShortcut()) throw new Error('That\u2019s already the summon shortcut.')
      if (!registerVoiceShortcut(r.shortcut)) {
        registerVoiceShortcut(getVoiceSettings().shortcut)
        throw new Error('Another app already uses that shortcut. Try a different one.')
      }
    }
    setVoiceSettings(r)
    return state()
  })

  handle(IPC.downloadVoiceModel, async () => {
    const model = voiceModel(getVoiceSettings().model)
    const ok = await confirm(
      `Download the speech model (${model.name}, about ${model.approxMB} MB)?`,
      'Voice turns your speech into text on this Mac with Whisper, an open speech model. It\u2019s downloaded once from Hugging Face ' +
        `(${model.repo}), each file is checked against its published checksum, and it\u2019s kept in Clippy\u2019s data folder. ` +
        'After that, no audio or text leaves your Mac for transcription.',
      'Download'
    )
    if (ok) void voiceModels().download(model)
    return state()
  })

  handle(IPC.cancelVoiceDownload, () => {
    voiceModels().cancel(voiceModel(getVoiceSettings().model))
    return state()
  })

  handle(IPC.removeVoiceModel, async () => {
    const model = voiceModel(getVoiceSettings().model)
    const ok = await confirm(`Delete the speech model (${model.name})?`, 'Voice won\u2019t work until you download it again.', 'Delete')
    if (ok) voiceModels().remove(model)
    return state()
  })

  handle(IPC.focusWindow, () => showWindow())

  handle(IPC.installGit, async () => {
    if (gitAvailable()) return state()
    const ok = await confirm(
      'Install Git?',
      'Git comes with Apple\u2019s command line developer tools. macOS will show its own installer: choose Install. It takes a few minutes; Clippy notices when it\u2019s done.',
      'Install'
    )
    if (!ok) return state()
    execFile('/usr/bin/xcode-select', ['--install'], () => {})
    gitInstalling = true
    const started = Date.now()
    const poll = setInterval(() => {
      setGitPath(undefined)
      if (gitAvailable() || Date.now() - started > 60 * 60 * 1000) {
        clearInterval(poll)
        gitInstalling = false
        notifyAccountChanged()
      }
    }, 10_000)
    return state()
  })

  handle(IPC.restoreBackup, async (name: unknown) => {
    if (typeof name !== 'string' || !listBackups(backupsDir()).some((b) => b.name === name)) throw new Error('That isn\u2019t one of the backups.')
    if (session?.running || backgrounds.size) throw new Error('Stop the agent (and any running tasks) first.')
    const ok = await confirm(
      'Restore this backup and restart?',
      `Your chats go back to how they were on ${name.replace(/^chats-|\.sqlite$/g, '')}: anything since is lost. Settings, memory, skills and your key are kept. The current database is kept beside it, renamed.`,
      'Restore and Restart'
    )
    if (!ok) return state()
    store?.close()
    store = null
    restoreBackup(backupsDir(), name, dbPath())
    app.relaunch()
    app.exit(0)
    return state()
  })

  handle(IPC.markWhatsNewSeen, () => {
    setLastSeenVersion(app.getVersion())
    return state()
  })

  handle(IPC.setChatPinned, (chatId: unknown, pinned: unknown) => {
    if (typeof chatId !== 'string' || !UUID.test(chatId) || typeof pinned !== 'boolean') throw new Error('Invalid chat.')
    if (!chatStore().getChat(chatId)) throw new Error('That chat doesn\u2019t exist any more.')
    chatStore().setPinned(chatId, pinned)
    return state()
  })

  handle(IPC.setSummonShortcut, (accelerator: unknown) => {
    if (typeof accelerator !== 'string' || (accelerator && !isValidAccelerator(accelerator))) throw new Error('That isn\u2019t a shortcut Clippy can use.')
    if (accelerator && (accelerator === getCaptureShortcut() || accelerator === getVoiceSettings().shortcut)) {
      throw new Error('That shortcut is already used for capture or for talking.')
    }
    if (!registerSummon(accelerator)) {
      registerSummon(getSummonShortcut())
      throw new Error('Another app already uses that shortcut. Try a different one.')
    }
    setSummonShortcut(accelerator)
    return state()
  })

  handle(IPC.setWebSettings, (web: unknown) => {
    if (!web || typeof web !== 'object') throw new Error('Invalid web settings.')
    const { search, fetch } = web as Record<string, unknown>
    const ok = (v: unknown): boolean => v === undefined || v === 'ask' || v === 'allow' || v === 'off'
    if (!ok(search) || !ok(fetch)) throw new Error('Invalid web settings.')
    setWebSettings({ ...(search !== undefined ? { search: search as WebChoice } : {}), ...(fetch !== undefined ? { fetch: fetch as WebChoice } : {}) })
    return state()
  })

  handle(IPC.setShellSettings, (shell: unknown) => {
    if (!shell || typeof shell !== 'object') throw new Error('Invalid shell settings.')
    const { enabled, network } = shell as Record<string, unknown>
    if ((enabled !== undefined && typeof enabled !== 'boolean') || (network !== undefined && !isNetworkMode(network))) {
      throw new Error('Invalid shell settings.')
    }
    setShellSettings({ ...(enabled !== undefined ? { enabled } : {}), ...(network !== undefined ? { network } : {}) })
    return state()
  })

  handle(IPC.setApprovalMode, (mode: unknown) => {
    if (!isApprovalMode(mode)) throw new Error('Invalid approval setting.')
    setApprovalMode(mode)
    return state()
  })
}

/**
 * The see-through sidebar (Round 6): macOS's sidebar material behind the
 * window, which shows where the page is transparent (the chat list; see
 * html[data-vibrancy] in styles.css). Off unless turned on in Settings.
 */
function applyVibrancy(): void {
  if (process.platform !== 'darwin' || !mainWindow || mainWindow.isDestroyed()) return
  if (getVibrancy()) {
    mainWindow.setBackgroundColor('#00000000')
    mainWindow.setVibrancy('sidebar')
  } else {
    mainWindow.setVibrancy(null)
  }
}

function createWindow(hash?: string): void {
  const { maximized, ...bounds } = savedWindowOptions()
  mainWindow = new BrowserWindow({
    title: APP_NAME,
    ...bounds,
    minWidth: 900,
    minHeight: 480,
    show: false,
    // Round 2 (UI): no separate title bar. The window controls sit in the
    // sidebar and the toolbar, as in Apple's own apps; the toolbar's empty
    // parts drag the window (-webkit-app-region in styles.css).
    ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 20, y: 20 } } : {}),
    webPreferences: {
      preload: join(here, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: true
    }
  })
  hardenWindow(mainWindow)
  trackWindowBounds(mainWindow)
  applyVibrancy()
  if (maximized) mainWindow.maximize()
  mainWindow.once('ready-to-show', () => mainWindow?.show())
  if (!app.isPackaged) {
    // Surface UI problems in the terminal during development.
    mainWindow.webContents.on('preload-error', (_e, path, error) => console.error(`[preload] ${path}: ${error.message}`))
    mainWindow.webContents.on('console-message', (details) => {
      if (details.level === 'error' || details.level === 'warning') console.log(`[ui:${details.level}] ${details.message}`)
    })
    mainWindow.webContents.on('did-finish-load', () => console.log('[ui] loaded'))
  }
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (!app.isPackaged && devUrl) void mainWindow.loadURL(hash ? `${devUrl}#${hash}` : devUrl)
  else void mainWindow.loadFile(join(here, '../renderer/index.html'), hash ? { hash } : undefined)
}

function startApp(): void {
  app.setName(APP_NAME)
  // One copy at a time: a second launch (or a link opened while running) goes to the first.
  if (!app.requestSingleInstanceLock()) {
    app.quit()
    return
  }
  app.on('second-instance', (_e, argv) => {
    showWindow()
    const link = argv.find((a) => a.startsWith(`${LINK_SCHEME}://`))
    if (link) openDeepLink(link)
  })
  // macOS delivers links through open-url, including the one that launched the app.
  app.on('open-url', (event, url) => {
    event.preventDefault()
    openDeepLink(url)
  })
  // The packaged app registers the scheme through its Info.plist. In development
  // it isn't registered, so links don't open the development build.
  if (app.isPackaged) app.setAsDefaultProtocolClient(LINK_SCHEME)

  mkdirSync(app.getPath('userData'), { recursive: true })
  // Stage 46: the app's log, for Report a problem (keys removed as it's written).
  appLog = new LogFile(join(app.getPath('userData'), 'logs'))
  appLog.capture(console)
  // Speech model files are fetched by the window's worker from clippy-model:// (Stage 26).
  protocol.registerSchemesAsPrivileged([
    { scheme: MODEL_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }
  ])

  void app.whenReady().then(async () => {
    nativeTheme.themeSource = getTheme()
    // The microphone: the main window only, for push-to-talk (Stage 26).
    hardenSession(async (wc) => {
      if (!wc || wc !== mainWindow?.webContents) return false
      if (process.platform !== 'darwin') return true
      return microphoneStatus() === 'granted' || systemPreferences.askForMediaAccess('microphone')
    })
    // Stage 31: what could stop the app starting properly is checked first.
    const problems = startupProblems()
    if (problems.length) showStartupProblems(problems)
    else normalStart()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow(startupMode ? 'config-error' : undefined)
    })
  })

  app.on('window-all-closed', () => {
    void session?.stop()
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('will-quit', () => {
    globalShortcut.unregisterAll()
  })

  app.on('before-quit', () => {
    for (const b of backgrounds.values()) void b.session.stop()
    connectorManager?.stop()
    livePusher.stop()
    teamData?.stop()
    loopback?.stop()
    void session?.stop()
    watcher?.close()
    store?.close()
  })
}

startApp()
