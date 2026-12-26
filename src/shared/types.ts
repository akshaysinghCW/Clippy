// Contract between the main process and the UI. Everything that crosses the
// preload bridge is described here.

import type { ProfileInfo, ProfileTestRun } from './profiles'
import type { TaskTrigger } from './triggers'
import type { WebSettings } from './web'
import type { ComputerSettings } from './computerUse'
import type { ModelStatus, VoiceSettings } from './voice'
import type { StartupProblem } from './startup'
import type { PageItem, TodayPage, WidgetKind } from './widgets'
import type { Turn } from './chatState'
import type { DeepLink } from './deepLink'
import type { Guardrails } from './guardrails'
import type { ConnectorDef, ConnectorTool } from './connectors'
import type { MailAccess, MailAccountInfo, MailProvider } from './mail'
import type { ProactiveSettings, Suggestion } from './proactive'
import type { TeamTaskInfo } from './teamTasks'
import type { WorkflowInfo } from './workflows'
import type { Experiment, ExperimentVariant } from './experiments'
import type { DataFile, QueryResult, SavedQuery, TableInfo } from './dataStudio'
import type { AuditEntry } from './audit'
import type { LiveChatInfo } from './liveShare'
import type { Discussion, Mentionable, ThreadNotification } from './threads'
import type { CompanySetup } from './companySignIn'
import type { DataImport, ImportRun } from './dataImports'
import type { ProblemReport, ReceivedReport, ReportDraft, ReportOutcome } from './problemReport'

/** What the playground shows (Stage 36). */
export interface PlaygroundResult {
  answer: string
  /** What the agent did, in words, with how each step went. */
  steps: { label: string; status: string }[]
  costUsd: number
  ms: number
  model: string | null
  error: string | null
}
import type { Cadence } from './schedule'

export type KeySource = 'env' | 'stored' | null

/** Which tool calls wait for the user's approval. */
export type ApprovalMode = 'writes' | 'all' | 'off'

/** Network access for shell commands: none, or ask for each new host. */
export type NetworkMode = 'off' | 'ask'

export interface ShellSettings {
  /** The agent can run shell commands, always inside the sandbox. */
  enabled: boolean
  network: NetworkMode
}

export interface AppState {
  appName: string
  /** Absolute path of the working folder, or null until one is chosen. */
  folder: string | null
  key: { hasKey: boolean; source: KeySource; canStore: boolean }
  running: boolean
  approvalMode: ApprovalMode
  /** Tools the user chose to always allow for the current chat. */
  alwaysAllowed: string[]
  /** The current chat's modes. Both are off in a new chat. */
  modes: ChatModes
  shell: ShellSettings
  /** Web tools (Stage 24): ask, allow or off, for searching and for reading pages. */
  web: WebSettings
  /** Computer use (Stage 25). */
  computer: ComputerInfo
  /** Voice (Stage 26): settings, the speech model's status, and microphone permission. */
  voice: { settings: VoiceSettings; status: ModelStatus; microphone: ScreenPermission; shortcutActive: boolean }
  /** Saved chats for the current folder, most recent first. */
  chats: ChatSummary[]
  /** The open chat, or null for a new chat that hasn't been sent yet. */
  chatId: string | null
  /** How many skills are switched on. */
  skillsOn: number
  capture: CaptureState
  /** A one-off message from startup (moving data across the rename), shown once. */
  startupNotice: string | null
  desktop: DesktopSettings
  /** True until first-run setup is finished (API key and working folder). */
  firstRun: boolean
  account: AccountState
  /** The Supabase project: the one built into this copy, and one chosen in Settings (web addresses' host names only). */
  backend: { builtIn: string | null; custom: string | null }
  /** A newer version in the team's releases folder, if there is one. */
  update: UpdateInfo | null
  /** The current team's projects. */
  projects: Project[]
  /** The project linked to the current working folder, if any. */
  currentProjectId: string | null
  /** Chats shared in the current team. */
  shared: SharedChatSummary[]
  /** The current team's settings (Stage 14), or null when not in a team. */
  teamSettings: TeamSettingsInfo | null
  /** Skills the current team publishes; they're on for every member. */
  teamSkills: TeamSkillInfo[]
  usage: UsageState
  connectors: ConnectorInfo[]
  /** Connectors the current team publishes. */
  teamConnectors: TeamConnectorInfo[]
  /**
   * Stage 34: the current team's tasks you can see. `problem` says why they
   * can't be used (the database update isn't run); empty outside a team.
   */
  teamTasks: { tasks: TeamTaskInfo[]; problem: string | null }
  /** Stage 35: your workflows and the team's, why the team's can't be loaded (if so), and the one running in this chat. */
  workflows: WorkflowInfo[]
  workflowsProblem: string | null
  workflowRunning: { name: string } | null
  /** Stage 32: email and calendars. Off ("not set up") until this build has the app registrations. */
  mail: { providers: MailAccountInfo[]; access: MailAccess }
  /**
   * Stage 33: proactive help. `watchers` has an entry per watcher task (none
   * until you add one: the For you list only shows once there is one).
   */
  proactive: {
    settings: ProactiveSettings
    watchers: Record<string, { lastCheckAt: number | null; lastError: string | null }>
    /** Suggestions waiting for you, newest first. */
    suggestions: Suggestion[]
    usedToday: number
    quietNow: boolean
  }
  /** Stage 31: whether the Anthropic API can be reached, and since when. */
  network: { online: boolean; since: number | null }
  /** When the team's data last loaded, or null. */
  teamLoadedAt: number | null
  /** Git on this Mac, and whether Apple's installer is running. */
  gitTools: { installed: boolean; installing: boolean }
  /** Backups of the chat database, newest first. */
  backups: { name: string; at: number; size: number }[]
  /** The last version whose release notes you saw (Stage 30); null if not known. */
  lastSeenVersion: string | null
  /** Pinned chats in every folder, newest first (Stage 29). */
  pinnedChats: PinnedChat[]
  /** The shortcut that brings Clippy forward from any app ("" for none), and whether it's working. */
  summon: { shortcut: string; active: boolean }
  /** Triggered tasks waiting to start (Stage 22): settling, or within a minute of their last run. */
  tasksWaiting: string[]
  /** Agent profiles (Stage 21): yours, then the team's. */
  profiles: ProfileInfo[]
  /** The open chat's profile reference ("mine:<id>" or "team:<id>"), or null for the default. */
  chatProfileRef: string | null
  /** The model chosen for this chat in the message box, or null for the profile's (or the default). */
  chatModel: string | null
  /**
   * Stage 42: live shared chats in the current team: not set up (the
   * database update isn't there), off or on (the team's switch), or null
   * outside a team; and the live chat you host, if the open chat is one.
   */
  live: { status: 'not-set-up' | 'off' | 'on' | null; hosting: LiveChatInfo | null; presence: { userId: string; name: string; typing: boolean }[] }
  /** Stage 43: your unread mentions and replies in the current team's side threads (null outside a team, or before its database update). */
  mentions: { unread: number } | null
  /** Stage 39: the open chat was forked from this chat (its title), at this message. */
  chatForkedFrom: { chatId: string; turnId: string; title: string } | null
  /** You can publish profiles to the current team (owner or admin). */
  canPublishProfiles: boolean
  /** Why the team's profiles couldn't be loaded (for example, the database update isn't run yet). */
  teamProfilesProblem: string | null
  /** Scheduled tasks (Stage 16). */
  tasks: TaskInfo[]
  /** Chats a scheduled task is running in right now (you can leave them; the task keeps going). */
  backgroundChatIds: string[]
}

/**
 * What a scheduled run may do without asking. Read-only tools are always
 * allowed; anything not allowed here waits for your approval, with a notification.
 */
export interface TaskPolicy {
  /** Write and edit files in the task's folder. */
  allowWrites: boolean
  /** Run shell commands (in the sandbox, as always). */
  allowShell: boolean
  /** Use connector tools that can change things. */
  allowConnectorChanges: boolean
  /** Search the web and read web pages (Stage 24). */
  allowWeb?: boolean
}

export type TaskRunStatus = 'running' | 'waiting' | 'done' | 'error' | 'stopped' | 'skipped'

export interface TaskRunInfo {
  id: string
  taskId: string
  /** The chat the run made (null if it was skipped). */
  chatId: string | null
  startedAt: number
  finishedAt: number | null
  status: TaskRunStatus
  /** Why it was skipped, or what went wrong. */
  note: string
  costUsd: number
  /** For a triggered run: what started it, in short ("3 files in Inbox"). */
  cause: string | null
}

/** Where a team task's results go, and who sees them (Stage 34). */
export interface TeamTaskSharing {
  projectId: string
  audienceAll: boolean
  /** Chosen people's user ids, when not everyone. */
  audience: string[]
}

export interface TaskInfo {
  id: string
  name: string
  prompt: string
  folder: string
  cadence: Cadence
  /** In words: "Weekdays at 09:00". */
  cadenceText: string
  policy: TaskPolicy
  paused: boolean
  nextRunAt: number | null
  lastRun: TaskRunInfo | null
  /** The agent profile its runs use (Stage 21), or null for the default. */
  profileRef: string | null
  /** What starts it instead of its schedule (Stage 22), or null for the schedule. */
  trigger: TaskTrigger | null
  /** The trigger in words ("When files matching *.pdf appear or change in Inbox"), or null. */
  triggerText: string | null
  /** Shown on the Today page as this (Stage 23), or null. */
  widget: WidgetKind | null
  /** Published to the team as this team task (Stage 34): it runs here, and its results are shared. */
  teamTaskId: string | null
  /** Runs a workflow instead of one message (Stage 35), or null. */
  workflow: TaskWorkflow | null
}

/** A task's workflow (Stage 35): which one, and the inputs it runs with. */
export interface TaskWorkflow {
  ref: string
  inputs: Record<string, string>
}

export interface ConnectorInfo {
  def: ConnectorDef
  enabled: boolean
  /** A local connector's command, as one line. */
  command: string | null
  /** A local connector whose command you haven't accepted (or that changed since). */
  needsAccept: boolean
  /** Environment values a local connector still needs. */
  missingEnv: string[]
  /** A remote connector using a header: whether its key is saved. */
  hasKey: boolean
  /** A remote connector using OAuth: whether you're signed in, and whether a sign-in is waiting for the browser. */
  signedIn: boolean
  signingIn: boolean
  tools: ConnectorTool[]
  toolsCheckedAt: number | null
  fromTeam: boolean
  /** The team changed it; it's off until you review the change. */
  teamChanged: boolean
  /** Why your team's rules stop it, if they do. */
  blockedByTeam: string | null
}

export interface TeamConnectorInfo {
  def: ConnectorDef
  updatedAt: string
  /** You've added it on this Mac. */
  added: boolean
}

/** What you enter with a connector: secrets are kept on this Mac only. */
export interface ConnectorSecrets {
  /** Local: environment values by name (an empty value keeps the saved one). */
  env?: Record<string, string>
  /** Remote with a header: the key (empty keeps the saved one). */
  headerValue?: string
}

export interface TeamSettingsInfo {
  instructions: string
  guardrails: Guardrails
  /** You're the team's owner or an admin. */
  canEdit: boolean
  updatedAt: string | null
}

export interface TeamSkillInfo {
  skillId: string
  name: string
  description: string
  sizeBytes: number
  updatedAt: string
  /** Downloaded and checked on this Mac. */
  installed: boolean
}

export interface UsageState {
  /** Spent this calendar month (in the current team, when you're in one). */
  monthSpend: number
  /** Your monthly budget in the current team, if one is set. */
  budget: number | null
  teamName: string | null
  /** At or over 80% of the budget. */
  warning: boolean
  /** At or over the budget: new runs are refused. */
  blocked: boolean
}

export interface UsageReport {
  monthSpend: number
  budget: number | null
  /** Cost per model this month (null: runs from before the model was recorded). */
  byModel: { model: string | null; costUsd: number; runs: number; inputTokens: number; outputTokens: number }[]
  byDay: { day: string; costUsd: number; inputTokens: number; outputTokens: number; runs: number }[]
  byChat: { chatId: string | null; title: string; costUsd: number; runs: number }[]
}

export interface MemberUsage {
  userId: string
  name: string
  email: string
  monthSpend: number
  budget: number | null
}

export type TeamRole = 'owner' | 'admin' | 'member'

export interface TeamSummary {
  id: string
  name: string
  role: TeamRole
}

export interface AccountState {
  /** False when this build has no Supabase project set (see docs/SUPABASE.md). */
  configured: boolean
  signedIn: boolean
  email: string | null
  displayName: string | null
  userId: string | null
  teams: TeamSummary[]
  currentTeamId: string | null
  /** A sign-in in progress: waiting for the emailed link, or for the browser. */
  pending: 'email' | 'browser' | null
  /** Why the last sign-in or team load failed, if it did. */
  error: string | null
}

export interface TeamMember {
  userId: string
  email: string
  displayName: string
  role: TeamRole
  joinedAt: string
}

export interface TeamInvite {
  id: string
  code: string
  role: 'admin' | 'member'
  uses: number
  maxUses: number
  expiresAt: string
  revoked: boolean
}

/** A team project, with the folder it's linked to on this Mac (if any). */
export interface Project {
  id: string
  teamId: string
  name: string
  /** Given to the agent in new chats in the project's folder. */
  instructions: string
  /** You created it, or you're the team's owner or an admin. */
  canEdit: boolean
  localFolder: string | null
}

export interface SharedChatSummary {
  id: string
  teamId: string
  projectId: string | null
  projectName: string | null
  title: string
  /** The last part of the sharer's folder path. */
  folderName: string
  sharedBy: string
  /** You shared it. */
  mine: boolean
  /** You can take it down (you shared it, or you're the team's owner or an admin). */
  canRemove: boolean
  turnCount: number
  updatedAt: string
}

export interface SharedChat extends SharedChatSummary {
  turns: Turn[]
}

export interface InvitePreview {
  teamName: string
  role: 'admin' | 'member'
}

export interface UpdateInfo {
  version: string
  notes: string
}

export type ThemeSetting = 'system' | 'light' | 'dark'

export interface DesktopSettings {
  theme: ThemeSetting
  /** Notify when an approval is needed or a run finishes while the app isn't in front. */
  notifications: boolean
  /** Start the app when you log in to your Mac. */
  openAtLogin: boolean
  /** The chat list lets the desktop show through, softly blurred (macOS only; Round 6). */
  vibrancy: boolean
  version: string
  /** Where the app keeps its data. */
  dataFolder: string
}

/** Commands from the app menu and the menu-bar icon. */
export type MenuCommand =
  | 'new-chat'
  | 'choose-folder'
  | 'settings'
  | 'find'
  | 'find-next'
  | 'find-prev'
  | 'capture'
  | 'memory'
  | 'skills'
  /** Show or hide the files panel (Round 6). */
  | 'toggle-files'
  | 'export-pdf'
  | 'palette'
  | 'back'
  | 'forward'
  | 'next-chat'
  | 'prev-chat'
  | 'show-chat'
  | 'show-today'
  | 'focus-message'
  | 'shortcuts'
  | 'whats-new'
  | 'report-problem'

/** macOS Screen Recording permission, as `systemPreferences.getMediaAccessStatus('screen')` reports it. */
export type ScreenPermission = 'granted' | 'denied' | 'not-determined' | 'restricted' | 'unknown'

export interface CaptureState {
  /** The global shortcut as an Electron accelerator ("Command+Alt+Shift+S"), or "" when it's off. */
  shortcut: string
  /** False if the shortcut couldn't be registered (another app uses it). */
  shortcutActive: boolean
  permission: ScreenPermission
}

/** A screenshot waiting to go with the next message. The image itself stays in the main process. */
export interface Attachment {
  id: string
  name: string
  width: number
  height: number
  /** A small JPEG data URL for the composer and the timeline. */
  thumbnail: string
}

export type CaptureResult =
  | { ok: true; attachment: Attachment }
  | { ok: false; reason: 'permission'; permission: ScreenPermission }
  | { ok: false; reason: 'failed'; message: string }

export interface MemoryState {
  /** Where the memory file is (shown so the user knows what the agent edits). */
  path: string
  text: string
  /** When the file last changed (ms), or null if it doesn't exist yet. Pass it back when saving. */
  updatedAt: number | null
}

export interface SkillInfo {
  /** The skill's folder name in the app's skills library. */
  id: string
  name: string
  description: string
  /** From SKILL.md, e.g. "Proprietary. LICENSE.txt has complete terms". */
  license?: string
  enabled: boolean
}

export interface ChatSummary {
  id: string
  title: string
  updatedAt: number
  /** Shared with a team (Stage 13). */
  shared: boolean
  /** Pinned to the top of the list (Stage 29). */
  pinned?: boolean
}

/** A pinned chat, in any folder (Stage 29). */
export interface PinnedChat {
  id: string
  title: string
  folder: string
  updatedAt: number
}

/** A file or folder in the working folder. `path` is relative to it, with "/" separators. */
export interface FileEntry {
  name: string
  path: string
  kind: 'file' | 'dir' | 'link'
  size: number
  mtimeMs: number
}

export type FilePreview =
  | { kind: 'text'; text: string; truncated: boolean; size: number }
  | { kind: 'image'; dataUrl: string; size: number }
  /** PDFs and other documents: a Quick Look thumbnail of the first page, when macOS can make one. */
  | { kind: 'document'; thumbnail: string | null; size: number }
  | { kind: 'binary'; size: number }
  | { kind: 'too-large'; size: number }
  | { kind: 'dir' }

export interface OpenedChat {
  state: AppState
  turns: Turn[]
}

export interface ChatModes {
  /** The agent proposes a plan first and changes nothing until it's approved. */
  plan: boolean
  /** Only read-only tools; writes are refused. */
  safe: boolean
}

export type TaskStatus = 'pending' | 'in_progress' | 'completed'

export interface AgentTask {
  id: string
  subject: string
  status: TaskStatus
}

/** One thing that happened during an agent run, in the order it happened. */
export type AgentEvent =
  | { kind: 'started'; turnId: string; model?: string }
  /** Streaming text; append to the text block identified by `blockKey`. */
  | { kind: 'text-delta'; turnId: string; blockKey: string; text: string }
  /** A complete text block that wasn't streamed. */
  | {
      kind: 'text'
      turnId: string
      blockKey: string
      text: string
      /** Written by a helper (Stage 27): the step that asked it. */
      parent?: string
    }
  | {
      kind: 'tool-call'
      turnId: string
      toolUseId: string
      name: string
      label: string
      input: unknown
      /** A helper's call (Stage 27): the step that asked the helper, and its name. */
      parent?: string
      agent?: string
    }
  | {
      kind: 'tool-result'
      turnId: string
      toolUseId: string
      isError: boolean
      text: string
      /** For a step that asked a helper: what the helper did. */
      helper?: HelperStats
    }
  /** The folder guard refused a tool call. */
  | { kind: 'refused'; turnId: string; toolUseId: string; name: string; reason: string }
  /** Stage 35: what a workflow decided after this step (its check, a skip, or a stop). */
  | { kind: 'workflow-note'; turnId: string; text: string; outcome: 'passed' | 'stopped' | 'skipped' | 'failed' }
  | { kind: 'tasks'; turnId: string; tasks: AgentTask[] }
  /** A tool call is paused until the user answers with `respondApproval(approvalId, …)`. */
  | {
      kind: 'approval-request'
      turnId: string
      approvalId: string
      toolUseId: string
      name: string
      label: string
      input: Record<string, unknown>
      /** The helper asking (Stage 27), when it isn't the agent itself. */
      agent?: string
      /** Set for a plan approval (ExitPlanMode): the plan to show. */
      plan?: string
    }
  | {
      kind: 'approval-resolved'
      turnId: string
      approvalId: string
      toolUseId: string
      outcome: ApprovalOutcome
      /** The input the tool runs with, when the user edited it. */
      input?: Record<string, unknown>
      reason?: string
    }
  | {
      kind: 'done'
      turnId: string
      ok: boolean
      stopped: boolean
      durationMs: number
      numTurns: number
      inputTokens: number
      outputTokens: number
      costUsd: number
      errors: string[]
      /** A run asked for structured output (a Today widget's task): its answer. */
      output?: unknown
      /**
       * The chat's cost so far (the CLI reports a running total over the
       * resumed session; `costUsd` is this run's part of it).
       */
      chatCostUsd?: number
      /** Running totals by model, as the CLI reports them. */
      modelTotals?: Record<string, ModelCost>
      /** This run's cost by model (helpers on another model show separately), when it's known. */
      modelCosts?: Record<string, ModelCost>
    }
  | { kind: 'error'; turnId: string; message: string }
  /**
   * The agent wrote or edited a file in the working folder (`path` is relative
   * to it). `before` and `after` are the file's text, for the Changes list;
   * they're kept in the main process and not sent to the window.
   */
  | { kind: 'file-changed'; turnId: string; path: string; created: boolean; before?: string | null; after?: string | null }
  /** The user undid the file changes of this message and every later one. */
  | { kind: 'files-undone'; turnId: string; files: string[] }

/** One of your saves in the editor (Stage 28). */
export interface UserEditInfo {
  id: string
  path: string
  before: string
  after: string
  at: number
  undone: boolean
}

/** A file the agent changed in the open chat (Stage 19): its text before the chat changed it, and now. */
export interface ChatFileChange {
  path: string
  /** `unchanged`: changed and then put back (by the agent or by you). */
  status: 'created' | 'edited' | 'deleted' | 'unchanged'
  before: string | null
  after: string | null
  /** Too large (or not text) to show a diff. */
  noDiff: boolean
  /** The messages that changed it. */
  turnIds: string[]
}

/** The working folder's Git state, when it's in a repository. Read with `git status`; nothing is changed. */
export interface GitInfo {
  branch: string
  /** HEAD isn't on a branch (`branch` is then the short commit id). */
  detached: boolean
  /** No commits yet. */
  noCommits: boolean
  files: GitFileStatus[]
  /** More changed files than are listed. */
  truncated: boolean
}

export interface GitFileStatus {
  /** Relative to the working folder. */
  path: string
  /** For a rename: where it was. */
  from?: string
  status: 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'conflicted'
}

/** Git in the working folder: its state, or why there's none. */
export type GitState = { kind: 'repo'; info: GitInfo } | { kind: 'none' } | { kind: 'no-git' } | { kind: 'error'; message: string }

/** A file's text in the last commit, and now. */
export interface GitFileDiff {
  before: string | null
  after: string | null
  /** Binary or too large to show. */
  noDiff: boolean
}

/** A saved chat found by search (Stage 20), in any folder. */
export interface ChatSearchResult {
  chatId: string
  title: string
  folder: string
  updatedAt: number
  /** Text around the match; matches are between \u0002 and \u0003. Empty if only the title matched. */
  snippet: string
}

/** A team's shared chat found by searching its text. */
export interface SharedSearchHit {
  sharedId: string
  title: string
  snippet: string
}

export interface SearchResults {
  chats: ChatSearchResult[]
  shared: SharedSearchHit[]
  /** Why shared chats couldn't be searched by their text (they're still matched by title). */
  sharedProblem?: string
}

/** Options for one message (slash commands): plan or safe mode just for it. */
export interface SendOptions {
  plan?: boolean
  safe?: boolean
  /** Stage 38: said aloud in voice mode (the agent is asked to start with a short spoken summary). */
  voice?: boolean
}

/** What a helper did when the agent asked it (Stage 27). */
export interface HelperStats {
  name: string
  model: string | null
  tokens: number
  toolUses: number
  durationMs: number
}

/** Cost and tokens for one model (Stage 27). */
export interface ModelCost {
  costUsd: number
  inputTokens: number
  outputTokens: number
}

/** Computer use as the settings show it (Stage 25). */
export interface ComputerInfo {
  settings: ComputerSettings
  /** The helper is in this build (it needs Apple's command line tools to build). */
  available: boolean
  /** Apps it never acts on, whatever the settings. */
  alwaysBlocked: string[]
  permissions: { screen: ScreenPermission; accessibility: boolean }
}

/** What the floating panel shows while the agent uses the computer. */
export interface ComputerOverlayState {
  active: boolean
  status: string
  /** An action waiting for approval. */
  pending: { approvalId: string; label: string } | null
}

/** The user's answer to an approval request. */
export type ApprovalDecision =
  | { behavior: 'approve'; alwaysAllow?: boolean }
  | { behavior: 'edit'; input: Record<string, unknown> }
  | { behavior: 'reject'; reason: string }

/** How an approval request ended. `cancelled` means the run stopped while it was waiting. */
export type ApprovalOutcome = 'approved' | 'edited' | 'rejected' | 'cancelled'

export interface SendResult {
  turnId: string
}

/** The API the preload exposes as `window.clippy`. */
export interface ClippyApi {
  getState(): Promise<AppState>
  chooseFolder(): Promise<AppState>
  setApiKey(key: string): Promise<AppState>
  clearApiKey(): Promise<AppState>
  /**
   * Start a run. `turnId` is created by the UI (a UUID) so the turn exists before events arrive.
   * `attachmentIds` are screenshots from `capture()` to send with the message.
   */
  send(text: string, turnId: string, attachmentIds?: string[], options?: SendOptions): Promise<SendResult>
  /** Search saved chats in every folder, and the team's shared chats. */
  searchChats(query: string): Promise<SearchResults>
  /** Folders with chats, most recent first (for "new chat in…"). */
  chatFolders(): Promise<string[]>
  /** Make a folder that has chats (or a task or project folder) the working folder, with a new chat. */
  useFolder(folder: string): Promise<AppState>
  stop(): Promise<void>
  newChat(): Promise<AppState>
  /** Answer a pending approval. Rejects if an edited input isn't allowed (the request stays pending). */
  respondApproval(approvalId: string, decision: ApprovalDecision): Promise<void>
  setApprovalMode(mode: ApprovalMode): Promise<AppState>
  /** Change the current chat's modes. Plan mode can't change during a run; safe mode applies right away. */
  setChatModes(modes: Partial<ChatModes>): Promise<AppState>
  /** Change the shell settings. They apply from the next message. */
  setShellSettings(shell: Partial<ShellSettings>): Promise<AppState>
  /** Change the web tool settings. They apply from the next message. */
  setWebSettings(web: Partial<WebSettings>): Promise<AppState>
  /** Change computer use settings (turning it on asks first, in a native dialog). */
  setComputerSettings(next: Partial<ComputerSettings>): Promise<AppState>
  /** The screenshot the agent last saw in this chat, for approval cards. */
  computerShot(): Promise<{ dataUrl: string; width: number; height: number } | null>
  /** Ask macOS for Accessibility permission (it shows its own prompt). */
  requestAccessibility(): Promise<AppState>
  openPrivacySettings(pane: 'screen' | 'accessibility'): Promise<void>
  /** Change voice settings (a new shortcut is checked, and refused if another app has it). */
  setVoiceSettings(next: Partial<VoiceSettings>): Promise<AppState>
  /** Download the speech model after a native confirmation (progress arrives in the app state). */
  downloadVoiceModel(): Promise<AppState>
  cancelVoiceDownload(): Promise<AppState>
  /** Delete the downloaded speech model, after a native confirmation. */
  removeVoiceModel(): Promise<AppState>
  /** The talk shortcut was pressed in another app: start or stop. */
  onVoiceShortcut(listener: () => void): () => void
  /** Bring the window forward (after talking from another app). */
  focusWindow(): Promise<void>
  /** Start Apple's installer for Git (after a native confirmation). */
  installGit(): Promise<AppState>
  /** Restore a backup of the chat database and restart (after a native confirmation). */
  restoreBackup(name: string): Promise<AppState>
  /** The configuration-error screen (Stage 31): what's wrong, and the ways out. */
  startupProblems(): Promise<{ problems: StartupProblem[]; backups: { name: string; at: number; size: number }[]; dataFolder: string }>
  startupRestore(name: string): Promise<boolean>
  startupContinue(): Promise<void>
  startupRetry(): Promise<void>
  startupRevealData(): Promise<void>
  startupQuit(): Promise<void>
  /** You've seen this version's release notes (Stage 30). */
  markWhatsNewSeen(): Promise<AppState>
  /** Pin a chat to the top of the list, or unpin it (Stage 29). */
  setChatPinned(chatId: string, pinned: boolean): Promise<AppState>
  /** Set the summon shortcut ("" turns it off). Refused if another app or shortcut has it. */
  setSummonShortcut(accelerator: string): Promise<AppState>
  /** The summon shortcut was pressed: focus the message box. */
  onFocusMessage(listener: () => void): () => void
  /** The floating panel's state, and changes to it. */
  computerOverlayState(): Promise<ComputerOverlayState>
  onComputerOverlay(listener: (state: ComputerOverlayState) => void): () => void
  /** Open a saved chat. Not allowed while the agent is running. */
  openChat(chatId: string): Promise<OpenedChat>
  /** Delete a saved chat after a native confirmation. Resolves with the new state (unchanged if cancelled). */
  deleteChat(chatId: string): Promise<AppState>
  /** List one folder inside the working folder ("" is the working folder itself). */
  listFiles(dir: string): Promise<FileEntry[]>
  previewFile(path: string): Promise<FilePreview>
  openFile(path: string): Promise<void>
  revealFile(path: string): Promise<void>
  /** Move to the Trash after a native confirmation. Resolves false if cancelled. */
  trashFile(path: string): Promise<boolean>
  /** Copy files dropped on the panel into `dir`. Only real dropped files work. Resolves with the new paths. */
  addDroppedFiles(files: File[], dir: string): Promise<string[]>
  /** Called (debounced) when anything in the working folder changes. */
  onFilesChanged(listener: () => void): () => void
  listSkills(): Promise<SkillInfo[]>
  /** Switch a skill on or off. Applies from the next message. */
  setSkillEnabled(id: string, enabled: boolean): Promise<SkillInfo[]>
  /** Download Anthropic's public skills after a native confirmation. Resolves with the ids added (none if cancelled). */
  getPublicSkills(): Promise<{ added: string[]; skills: SkillInfo[] }>
  /** Move a skill to the Trash after a native confirmation. */
  removeSkill(id: string): Promise<SkillInfo[]>
  /** Show the skills folder in Finder, so the user can add their own skills. */
  revealSkillsFolder(): Promise<void>
  /** Capture the screen (hiding this window) and hold it for the next message. */
  capture(): Promise<CaptureResult>
  removeAttachment(id: string): Promise<void>
  /** Called when the global shortcut captured the screen (or failed to). */
  onCaptured(listener: (result: CaptureResult) => void): () => void
  /** Set the global shortcut ("" turns it off). Rejects if it isn't valid or another app has it. */
  setCaptureShortcut(accelerator: string): Promise<AppState>
  openScreenRecordingSettings(): Promise<void>
  setDesktopSettings(settings: Partial<Pick<DesktopSettings, 'theme' | 'notifications' | 'openAtLogin' | 'vibrancy'>>): Promise<AppState>
  /** Show the app's data folder in Finder. */
  revealDataFolder(): Promise<void>
  /** Commands from the app menu and the menu-bar icon. */
  onMenuCommand(listener: (command: MenuCommand) => void): () => void
  /** clippy:// links opened from a browser or another app. */
  onDeepLink(listener: (link: DeepLink) => void): () => void
  finishFirstRun(): Promise<AppState>
  signInWithEmail(email: string): Promise<AppState>
  signInWithGoogle(): Promise<AppState>
  /** Stage 44: sign in through your company's single sign-on, found by your work email's domain. */
  signInWithCompany(email: string): Promise<AppState>
  cancelSignIn(): Promise<AppState>
  signOut(): Promise<AppState>
  /** Called when the account or teams change (sign-in finished in the browser, for example). */
  onAccountChanged(listener: () => void): () => void
  /** Stage 35: a message the app sent in the open chat (a workflow's step), to show like one you sent. */
  onTurnStarted(listener: (t: { turnId: string; prompt: string; modes: ChatModes; profile: string | null }) => void): () => void
  createTeam(name: string): Promise<AppState>
  renameTeam(teamId: string, name: string): Promise<AppState>
  selectTeam(teamId: string): Promise<AppState>
  listMembers(teamId: string): Promise<TeamMember[]>
  listInvites(teamId: string): Promise<TeamInvite[]>
  createInvite(teamId: string, role: 'admin' | 'member', maxUses: number): Promise<{ code: string; link: string }>
  revokeInvite(inviteId: string): Promise<void>
  previewInvite(code: string): Promise<InvitePreview | null>
  acceptInvite(code: string): Promise<AppState>
  setMemberRole(teamId: string, userId: string, role: 'admin' | 'member'): Promise<void>
  /** Remove someone, or leave (your own id), after a native confirmation. Resolves false if cancelled. */
  removeMember(teamId: string, userId: string): Promise<boolean>
  /** Delete a team after a native confirmation. */
  deleteTeam(teamId: string): Promise<AppState>
  /** Open the download for `update` in the browser. */
  downloadUpdate(): Promise<void>
  copyText(text: string): Promise<void>
  createProject(name: string, instructions: string): Promise<AppState>
  updateProject(projectId: string, name: string, instructions: string): Promise<AppState>
  /** Delete after a native confirmation. */
  deleteProject(projectId: string): Promise<AppState>
  /** Choose a folder on this Mac for the project, and make it the working folder. */
  linkProjectFolder(projectId: string): Promise<AppState>
  unlinkProjectFolder(projectId: string): Promise<AppState>
  /** Make the project's linked folder the working folder. */
  openProject(projectId: string): Promise<AppState>
  /** Share a saved chat with the current team (optionally under a project), after a native confirmation. */
  shareChat(chatId: string, projectId: string | null): Promise<AppState>
  unshareChat(chatId: string): Promise<AppState>
  getSharedChat(sharedId: string): Promise<SharedChat | null>
  /** Take down someone's shared chat (owner or admin), after a native confirmation. */
  removeSharedChat(sharedId: string): Promise<AppState>
  /** Get live updates for one shared chat (null stops). */
  watchSharedChat(sharedId: string | null): Promise<void>
  /** Called when shared chats change (the list, or the one being watched). */
  onSharedChanged(listener: (sharedId: string | null) => void): () => void
  /** Owners and admins: save the team's instructions and guardrails. */
  saveTeamSettings(instructions: string, guardrails: Guardrails): Promise<AppState>
  /** Owners and admins: publish one of your skills to the team, after a native confirmation. */
  publishTeamSkill(skillId: string): Promise<AppState>
  /** Owners and admins: stop publishing a skill, after a native confirmation. */
  removeTeamSkill(skillId: string): Promise<AppState>
  /** Your usage on this Mac: this month, by day and by chat. */
  getUsage(): Promise<UsageReport>
  /** Owners and admins: everyone's spending in the team this month, with budgets. */
  getTeamUsage(): Promise<MemberUsage[]>
  /** Owners and admins: set a member's monthly budget in US dollars (null removes it). */
  setMemberBudget(userId: string, monthlyUsd: number | null): Promise<AppState>
  /** Add or change a connector. A new or changed local command is shown in a native confirmation first. */
  saveConnector(def: unknown, secrets: ConnectorSecrets): Promise<AppState>
  /** Connect and list its tools. Rejects with the reason if it can't connect. */
  testConnector(id: string): Promise<AppState>
  setConnectorEnabled(id: string, enabled: boolean): Promise<AppState>
  /** Start OAuth sign-in in the browser; the app updates when it finishes. */
  signInConnector(id: string): Promise<AppState>
  signOutConnector(id: string): Promise<AppState>
  /** Remove after a native confirmation, with its secrets. */
  removeConnector(id: string): Promise<AppState>
  /** Owners and admins: publish a connector's definition (never its secrets) to the team. */
  publishConnector(id: string): Promise<AppState>
  unpublishConnector(id: string): Promise<AppState>
  /** Add a team connector on this Mac (off until set up). */
  addTeamConnector(id: string): Promise<AppState>
  /** Take the team's changed definition (shown in a native confirmation for local connectors). */
  acceptTeamConnectorChange(id: string): Promise<AppState>
  /** Stage 32: sign in to email and calendars in the browser (replacing any account connected before); the app updates when it finishes. */
  connectMail(provider: MailProvider): Promise<AppState>
  cancelMailSignIn(): Promise<AppState>
  disconnectMail(): Promise<AppState>
  setMailAccess(access: MailAccess): Promise<AppState>
  /** Stage 33: the daily limit and quiet hours for watchers. */
  setProactiveSettings(settings: unknown): Promise<AppState>
  /** Check a watcher now, whatever its interval (limits and quiet hours still apply to what it does). */
  checkWatcherNow(taskId: string): Promise<AppState>
  /** Say yes to a suggestion: returns where to start the chat and its first message (sent like any other). */
  acceptSuggestion(id: string): Promise<{ folder: string; message: string }>
  dismissSuggestion(id: string): Promise<AppState>
  /**
   * Stage 34: owners and admins publish one of their tasks to the team (they
   * run it; each run's chat is shared to the project for the audience).
   */
  publishTeamTask(localTaskId: string, sharing: TeamTaskSharing): Promise<AppState>
  /** Change where a task you run sends its results, and who sees them. */
  updateTeamTaskSharing(teamTaskId: string, sharing: TeamTaskSharing): Promise<AppState>
  /** Stop publishing (yours), or remove it as the team's owner or an admin. Its shared results go too. */
  unpublishTeamTask(teamTaskId: string): Promise<AppState>
  subscribeTeamTask(teamTaskId: string, on: boolean): Promise<AppState>
  /** Copy a team task to run yourself, in a folder you choose. Resolves with the new task's id, or null if cancelled. */
  copyTeamTask(teamTaskId: string): Promise<{ state: AppState; taskId: string | null }>
  /** Who changed what, newest first. */
  teamTaskHistory(teamTaskId: string): Promise<{ version: number; changedBy: string; changedAt: string; changes: string[] }[]>
  /** Stage 35: add (null id) or change one of your workflows. */
  saveWorkflow(id: string | null, def: unknown): Promise<AppState>
  /** Delete one of yours, after a native confirmation. */
  deleteWorkflow(id: string): Promise<AppState>
  /** Owners and admins: publish one of your workflows to the team (its profiles must be the team's, or published). */
  /** Publish a version of it (the latest if not given). */
  publishWorkflow(id: string, version?: number): Promise<AppState>
  unpublishWorkflow(id: string): Promise<AppState>
  /** Run a workflow in the open chat, which must be new (start one first). Its steps arrive like messages. */
  runWorkflow(ref: string, inputs: Record<string, string>): Promise<AppState>
  /** Choose a file for a workflow's input: its path inside the working folder, or null. */
  chooseWorkflowFile(): Promise<string | null>
  /** Stage 37, Data Studio: the data files in the working folder. */
  dataFiles(): Promise<DataFile[]>
  /** Load these files (relative paths) as tables; anything that couldn't be loaded is in `problems`. */
  dataOpen(files: string[]): Promise<{ tables: TableInfo[]; problems: string[] }>
  /** Ask in plain words: the agent proposes a query (shown before it runs). `previous` is a query to change. */
  dataAsk(question: string, previous: { sql: string; error: string | null } | null): Promise<{ sql: string; explanation: string }>
  dataQuery(sql: string): Promise<QueryResult>
  /** Stop the query or the agent that's running. */
  dataStop(): Promise<void>
  /** Save all of a query's rows as CSV or Excel in the working folder; resolves with its path there, or null if cancelled. */
  dataExport(sql: string, format: 'csv' | 'xlsx'): Promise<string | null>
  /** Saved queries for the working folder. */
  savedQueries(): Promise<SavedQuery[]>
  saveQuery(id: string | null, name: string, sql: string): Promise<SavedQuery[]>
  deleteQuery(id: string): Promise<SavedQuery[]>
  /** Show a saved query on the Today page as this (runs it now), or take it off (null). */
  setQueryWidget(id: string, kind: WidgetKind | null): Promise<SavedQuery[]>
  refreshQueryWidget(id: string): Promise<void>
  /** Stage 39: a new chat with this chat up to and including this message and its answer. Resolves with the new chat's id. */
  forkChat(chatId: string, turnId: string): Promise<{ state: AppState; chatId: string }>
  /** Stage 40: owners and admins: the team's audit log (newest first), or why it can't be shown. */
  teamActivity(): Promise<{ entries: AuditEntry[]; problem: string | null }>
  /** Save the entries shown as CSV (a save dialog); resolves with the file name, or null if cancelled. */
  exportTeamActivity(entries: AuditEntry[]): Promise<string | null>
  /** Stage 42: owners and admins: switch live shared chats on or off for the team. */
  setLiveChats(on: boolean): Promise<AppState>
  /** Make the open chat (which must be shared) live, or end it. */
  startLiveChat(): Promise<AppState>
  endLiveChat(): Promise<AppState>
  /** The host: pause guests' messages, invite a team member, change who may approve, remove someone. */
  pauseLiveChat(paused: boolean): Promise<AppState>
  inviteToLiveChat(userId: string, canApprove: boolean): Promise<AppState>
  setLiveApprover(userId: string, canApprove: boolean): Promise<AppState>
  removeFromLiveChat(userId: string): Promise<AppState>
  /** A guest: the live chat behind a shared chat (null if it isn't live for you); watch it (null stops). */
  liveChat(sharedId: string): Promise<LiveChatInfo | null>
  watchLiveChat(sharedId: string | null): Promise<void>
  sendToLiveChat(sharedId: string, text: string): Promise<void>
  cancelLiveMessage(messageId: string): Promise<void>
  answerLiveApproval(approvalId: string, decision: 'approve' | 'reject', reason: string): Promise<void>
  leaveLiveChat(sharedId: string): Promise<void>
  liveTyping(typing: boolean): Promise<void>
  /** Stage 43: a shared chat's side threads and your private notes. */
  discussion(sharedId: string): Promise<Discussion>
  /** Start a thread on a message, or reply; "@Name" mentions team members who can read the chat. */
  startThread(sharedId: string, turnId: string, body: string): Promise<Discussion>
  replyToThread(sharedId: string, threadId: string, body: string): Promise<Discussion>
  resolveThread(sharedId: string, threadId: string, resolved: boolean): Promise<Discussion>
  removeThread(sharedId: string, threadId: string): Promise<Discussion>
  editComment(sharedId: string, commentId: string, body: string): Promise<Discussion>
  removeComment(sharedId: string, commentId: string): Promise<Discussion>
  /** Your note on a message, only for you (empty removes it). */
  saveNote(sharedId: string, turnId: string, body: string): Promise<Discussion>
  /** Your mentions and replies in the current team, and marking them read (null: all). */
  notifications(): Promise<ThreadNotification[] | null>
  markNotificationsRead(ids: string[] | null): Promise<AppState>
  /** Team members you can @mention. */
  mentionable(): Promise<Mentionable[]>
  /** Stage 45: data imports (`running`: a run is under way). */
  dataImports(): Promise<(DataImport & { running: boolean })[]>
  /** Add (id null) or change an import; `secret` sets the key for its header (omit to keep it). Returns its id. */
  saveDataImport(id: string | null, def: unknown, secret?: string): Promise<string>
  deleteDataImport(id: string): Promise<void>
  runDataImport(id: string): Promise<ImportRun>
  dataImportRuns(id: string): Promise<ImportRun[]>
  chooseImportFile(): Promise<string | null>
  /** Read-only tools of the connectors that are on, for a connector import. */
  importConnectorTools(): Promise<{ connector: string; connectorName: string; tool: string; title: string }[]>
  /** Data Studio's data tools in chats (off by default). */
  dataTools(): Promise<boolean>
  setDataTools(on: boolean): Promise<boolean>
  /** Stage 46: a problem report's starting point (a screenshot of the window as it is now, the diagnostics, the recent log). */
  reportDraft(): Promise<ReportDraft>
  /** Send it to the team, or save it as a file (null if the save was cancelled). */
  sendReport(report: ProblemReport): Promise<ReportOutcome>
  /** The team's reports (owners and admins); null before the database update. */
  problemReports(): Promise<ReceivedReport[] | null>
  setReportStatus(id: string, status: 'new' | 'seen' | 'done'): Promise<void>
  removeReport(id: string): Promise<void>
  /** Stage 44: the current team's company sign-in and directory sync. */
  companySetup(): Promise<CompanySetup>
  addCompanyDomain(domain: string): Promise<CompanySetup>
  removeCompanyDomain(domain: string): Promise<CompanySetup>
  /** Connect the directory, or replace its token: the token comes back once. */
  connectDirectory(): Promise<{ setup: CompanySetup; token: string } | null>
  setDirectoryEnabled(enabled: boolean): Promise<CompanySetup>
  disconnectDirectory(): Promise<CompanySetup>
  onLiveChanged(listener: (p: { sharedId: string; presence: { userId: string; name: string; typing: boolean }[] }) => void): () => void
  /** Add or change a scheduled task (a new one gets its first run time from now). */
  saveTask(task: unknown): Promise<AppState>
  /** Delete after a native confirmation (its chats are kept). */
  deleteTask(id: string): Promise<AppState>
  setTaskPaused(id: string, paused: boolean): Promise<AppState>
  /** Run it now, in the background, without changing its schedule. */
  runTaskNow(id: string): Promise<AppState>
  /** The task's recent runs, newest first. */
  taskRuns(id: string): Promise<TaskRunInfo[]>
  /** Choose a folder for a task (doesn't change the working folder). */
  chooseTaskFolder(): Promise<string | null>
  /**
   * Save what's on screen as a PDF (the page is laid out for printing first:
   * the chat only). Asks where to save; resolves with the path, or null if cancelled.
   */
  exportPdf(suggestedName: string): Promise<string | null>
  /** A text file to edit (Stage 28): its text and a hash to tell later whether it changed. */
  readTextFile(path: string): Promise<{ path: string; text: string; hash: string }>
  /**
   * Save an edited file. If it changed on disk since it was read (`baseHash`),
   * nothing is written and its current text comes back to compare.
   */
  saveTextFile(
    path: string,
    text: string,
    baseHash: string
  ): Promise<{ ok: true; hash: string } | { ok: false; current: string | null; currentHash: string | null }>
  /** Your recent saves in this folder (newest first), to see and undo. */
  userEdits(): Promise<UserEditInfo[]>
  /** Put a file back as it was before one of your saves (asks first if it changed since). */
  undoUserEdit(id: string): Promise<boolean>
  /** The files the agent changed in the open chat, with their text before and now. */
  chatChanges(): Promise<ChatFileChange[]>
  /**
   * Undo the file changes of message `turnId` and every later message (after
   * a native confirmation). Resolves with the files put back, or null if cancelled.
   */
  undoChanges(turnId: string): Promise<string[] | null>
  gitState(): Promise<GitState>
  /** Choose the open chat's profile (null: the default). Applies from the next message. */
  setChatProfile(ref: string | null): Promise<AppState>
  /** Choose this chat's model (null: the profile's, or the default). Applies from the next message. */
  setChatModel(model: string | null): Promise<AppState>
  /** Settings → Team server: check an address and publishable key without saving. */
  testBackend(url: string, key: string): Promise<{ ok: boolean; message: string }>
  /** Check, save and restart with that project (signs out first). Only returns if it can't be used. */
  setBackend(url: string, key: string): Promise<{ ok: boolean; message: string }>
  /** Go back to the project built into this copy (signs out, restarts). */
  useBuiltInBackend(): Promise<void>
  /** Add (id null) or change one of your profiles. */
  saveProfile(id: string | null, def: unknown): Promise<AppState>
  /** Delete one of your profiles, after a native confirmation. */
  deleteProfile(id: string): Promise<AppState>
  /** Copy a team profile into your own, to change it. Resolves with the copy's id. */
  copyProfile(ref: string): Promise<{ state: AppState; id: string }>
  /** Owners and admins: publish one of your profiles to the team (or update the team's copy). */
  /** Publish a version of it (the latest if not given). */
  publishProfile(id: string, version?: number): Promise<AppState>
  /** Stage 36: a profile's or workflow's saved versions, newest first, with what each changed. */
  listVersions(kind: 'profile' | 'workflow', id: string): Promise<{ version: number; savedAt: number; changes: string[] }[]>
  /** What differs between two versions, in words. */
  compareVersions(kind: 'profile' | 'workflow', id: string, from: number, to: number): Promise<string[]>
  /** Go back: save an old version as the newest. */
  restoreVersion(kind: 'profile' | 'workflow', id: string, version: number): Promise<AppState>
  /** The team's: start using its latest published version, or always follow the latest. */
  useLatestTeamVersion(kind: 'profile' | 'workflow', id: string): Promise<AppState>
  followTeamLatest(kind: 'profile' | 'workflow', id: string, on: boolean): Promise<AppState>
  /** Run a profile's or workflow's test set with a version (and maybe another model), scored. */
  runExperiment(kind: 'profile' | 'workflow', id: string, variant: ExperimentVariant): Promise<Experiment>
  listExperiments(kind: 'profile' | 'workflow', id: string): Promise<Experiment[]>
  deleteExperiment(id: string): Promise<void>
  onExperimentProgress(listener: (p: { target: string; done: number; total: number }) => void): () => void
  /** Try a profile (saved or not) on one message, in an empty folder, without saving a chat. */
  playground(def: unknown, message: string): Promise<PlaygroundResult>
  unpublishProfile(id: string): Promise<AppState>
  /** Reload the team's profiles. */
  refreshProfiles(): Promise<AppState>
  /** Run a profile's test prompts (each in an empty folder, unattended). Resolves when all have run. */
  runProfileTests(ref: string): Promise<ProfileTestRun>
  /** Progress of a test run: done of total. */
  onProfileTestProgress(listener: (p: { ref: string; done: number; total: number }) => void): () => void
  /** Show the folder the last test run used, in Finder. */
  revealProfileTests(ref: string): Promise<void>
  gitDiff(path: string, from?: string): Promise<GitFileDiff>
  /** The Today page: its widgets with their latest results, and the team's page templates. */
  todayPage(): Promise<TodayPage>
  /** Save the order and widths of the page's widgets. */
  saveTodayLayout(items: PageItem[]): Promise<void>
  /** Run a widget's task as soon as nothing else is running. */
  refreshWidget(taskId: string): Promise<AppState>
  refreshAllWidgets(): Promise<AppState>
  addBuiltinWidget(id: string): Promise<void>
  /** Take a widget off the page (a task's widget stays a task, without the widget). */
  removeWidget(key: string): Promise<AppState>
  /** Owners and admins: publish this page's layout to the team, after a native confirmation. */
  publishTodayPage(name: string): Promise<TodayPage>
  unpublishTodayPage(id: string): Promise<TodayPage>
  /** Make a team page's widgets here: choose a folder for their tasks, then confirm. Resolves false if cancelled. */
  applyTodayPage(id: string): Promise<boolean>
  getMemory(): Promise<MemoryState>
  /** Save the user's edit. Rejects if the file changed since `baseUpdatedAt` (reload, then edit again). */
  saveMemory(text: string, baseUpdatedAt: number | null): Promise<MemoryState>
  /** Subscribe to agent events. Returns an unsubscribe function. */
  onEvent(listener: (event: AgentEvent) => void): () => void
}

/** IPC channel names. Kept in one place so main and preload can't drift. */
export const IPC = {
  getState: 'app:get-state',
  chooseFolder: 'folder:choose',
  setApiKey: 'key:set',
  clearApiKey: 'key:clear',
  send: 'chat:send',
  stop: 'chat:stop',
  newChat: 'chat:new',
  respondApproval: 'approval:respond',
  setApprovalMode: 'approval:set-mode',
  setChatModes: 'chat:set-modes',
  setShellSettings: 'shell:set',
  setWebSettings: 'web:set',
  setComputerSettings: 'computer:set',
  computerShot: 'computer:shot',
  requestAccessibility: 'computer:request-accessibility',
  openPrivacySettings: 'computer:open-privacy',
  computerOverlayState: 'computer:overlay-state',
  computerOverlay: 'computer:overlay',
  setVoiceSettings: 'voice:set',
  downloadVoiceModel: 'voice:download',
  cancelVoiceDownload: 'voice:cancel-download',
  removeVoiceModel: 'voice:remove-model',
  voiceShortcut: 'voice:shortcut',
  focusWindow: 'app:focus-window',
  setChatPinned: 'chat:pin',
  markWhatsNewSeen: 'app:whats-new-seen',
  installGit: 'git:install',
  restoreBackup: 'backup:restore',
  startupProblems: 'startup:problems',
  startupRestore: 'startup:restore',
  startupContinue: 'startup:continue',
  startupRetry: 'startup:retry',
  startupRevealData: 'startup:reveal-data',
  startupQuit: 'startup:quit',
  setSummonShortcut: 'app:set-summon',
  focusMessage: 'app:focus-message',
  openChat: 'chat:open',
  deleteChat: 'chat:delete',
  listFiles: 'files:list',
  previewFile: 'files:preview',
  openFile: 'files:open',
  revealFile: 'files:reveal',
  trashFile: 'files:trash',
  addFiles: 'files:add',
  filesChanged: 'files:changed',
  listSkills: 'skills:list',
  setSkillEnabled: 'skills:set-enabled',
  getPublicSkills: 'skills:get-public',
  removeSkill: 'skills:remove',
  revealSkillsFolder: 'skills:reveal',
  capture: 'capture:take',
  removeAttachment: 'capture:remove',
  captured: 'capture:captured',
  setCaptureShortcut: 'capture:set-shortcut',
  openScreenRecordingSettings: 'capture:open-settings',
  setDesktopSettings: 'desktop:set',
  revealDataFolder: 'desktop:reveal-data',
  menuCommand: 'menu:command',
  deepLink: 'app:deep-link',
  finishFirstRun: 'app:finish-first-run',
  signInWithEmail: 'account:sign-in-email',
  signInWithGoogle: 'account:sign-in-google',
  signInWithCompany: 'account:sign-in-company',
  companySetup: 'company:get',
  addCompanyDomain: 'company:add-domain',
  removeCompanyDomain: 'company:remove-domain',
  connectDirectory: 'company:connect-directory',
  setDirectoryEnabled: 'company:directory-enabled',
  disconnectDirectory: 'company:disconnect-directory',
  cancelSignIn: 'account:cancel-sign-in',
  signOut: 'account:sign-out',
  accountChanged: 'account:changed',
  createTeam: 'team:create',
  renameTeam: 'team:rename',
  selectTeam: 'team:select',
  listMembers: 'team:members',
  listInvites: 'team:invites',
  createInvite: 'team:create-invite',
  revokeInvite: 'team:revoke-invite',
  previewInvite: 'team:preview-invite',
  acceptInvite: 'team:accept-invite',
  setMemberRole: 'team:set-role',
  removeMember: 'team:remove-member',
  deleteTeam: 'team:delete',
  downloadUpdate: 'app:download-update',
  copyText: 'app:copy-text',
  createProject: 'project:create',
  updateProject: 'project:update',
  deleteProject: 'project:delete',
  linkProjectFolder: 'project:link',
  unlinkProjectFolder: 'project:unlink',
  openProject: 'project:open',
  shareChat: 'share:chat',
  unshareChat: 'share:unshare',
  getSharedChat: 'share:get',
  removeSharedChat: 'share:remove',
  watchSharedChat: 'share:watch',
  sharedChanged: 'share:changed',
  saveTeamSettings: 'team:save-settings',
  publishTeamSkill: 'team:publish-skill',
  removeTeamSkill: 'team:remove-skill',
  getUsage: 'usage:get',
  getTeamUsage: 'usage:team',
  setMemberBudget: 'usage:set-budget',
  saveConnector: 'connector:save',
  testConnector: 'connector:test',
  setConnectorEnabled: 'connector:enable',
  signInConnector: 'connector:sign-in',
  signOutConnector: 'connector:sign-out',
  removeConnector: 'connector:remove',
  publishConnector: 'connector:publish',
  unpublishConnector: 'connector:unpublish',
  addTeamConnector: 'connector:add-team',
  acceptTeamConnectorChange: 'connector:accept-team-change',
  connectMail: 'mail:connect',
  cancelMailSignIn: 'mail:cancel',
  disconnectMail: 'mail:disconnect',
  setMailAccess: 'mail:access',
  setProactiveSettings: 'proactive:settings',
  checkWatcherNow: 'proactive:check',
  acceptSuggestion: 'proactive:accept',
  dismissSuggestion: 'proactive:dismiss',
  publishTeamTask: 'team-task:publish',
  updateTeamTaskSharing: 'team-task:sharing',
  unpublishTeamTask: 'team-task:unpublish',
  subscribeTeamTask: 'team-task:subscribe',
  copyTeamTask: 'team-task:copy',
  teamTaskHistory: 'team-task:history',
  saveWorkflow: 'workflow:save',
  deleteWorkflow: 'workflow:delete',
  publishWorkflow: 'workflow:publish',
  unpublishWorkflow: 'workflow:unpublish',
  runWorkflow: 'workflow:run',
  chooseWorkflowFile: 'workflow:choose-file',
  turnStarted: 'chat:turn-started',
  dataFiles: 'data:files',
  dataOpen: 'data:open',
  dataAsk: 'data:ask',
  dataQuery: 'data:query',
  dataStop: 'data:stop',
  dataExport: 'data:export',
  savedQueries: 'data:saved',
  dataImports: 'imports:list',
  saveDataImport: 'imports:save',
  deleteDataImport: 'imports:delete',
  runDataImport: 'imports:run',
  dataImportRuns: 'imports:runs',
  chooseImportFile: 'imports:choose-file',
  importConnectorTools: 'imports:connector-tools',
  dataTools: 'data:tools',
  reportDraft: 'report:draft',
  sendReport: 'report:send',
  problemReports: 'report:list',
  setReportStatus: 'report:status',
  removeReport: 'report:remove',
  setDataTools: 'data:set-tools',
  saveQuery: 'data:save-query',
  deleteQuery: 'data:delete-query',
  setQueryWidget: 'data:query-widget',
  refreshQueryWidget: 'data:refresh-widget',
  forkChat: 'chat:fork',
  teamActivity: 'team:activity',
  exportTeamActivity: 'team:activity-export',
  setLiveChats: 'live:set-enabled',
  startLiveChat: 'live:start',
  endLiveChat: 'live:end',
  pauseLiveChat: 'live:pause',
  inviteToLiveChat: 'live:invite',
  setLiveApprover: 'live:approver',
  removeFromLiveChat: 'live:remove',
  liveChat: 'live:get',
  watchLiveChat: 'live:watch',
  sendToLiveChat: 'live:send',
  cancelLiveMessage: 'live:cancel',
  answerLiveApproval: 'live:answer',
  leaveLiveChat: 'live:leave',
  liveTyping: 'live:typing',
  discussion: 'threads:get',
  startThread: 'threads:start',
  replyToThread: 'threads:reply',
  resolveThread: 'threads:resolve',
  removeThread: 'threads:remove',
  editComment: 'threads:edit-comment',
  removeComment: 'threads:remove-comment',
  saveNote: 'threads:note',
  notifications: 'threads:notifications',
  markNotificationsRead: 'threads:mark-read',
  mentionable: 'threads:mentionable',
  liveChanged: 'live:changed',
  saveTask: 'task:save',
  deleteTask: 'task:delete',
  setTaskPaused: 'task:pause',
  runTaskNow: 'task:run-now',
  taskRuns: 'task:runs',
  chooseTaskFolder: 'task:choose-folder',
  exportPdf: 'chat:export-pdf',
  chatChanges: 'changes:list',
  readTextFile: 'files:read-text',
  saveTextFile: 'files:save-text',
  userEdits: 'files:user-edits',
  undoUserEdit: 'files:undo-user-edit',
  searchChats: 'search:chats',
  chatFolders: 'search:folders',
  useFolder: 'folder:use',
  undoChanges: 'changes:undo',
  gitState: 'git:state',
  setChatProfile: 'profile:set-chat',
  setChatModel: 'model:set-chat',
  testBackend: 'backend:test',
  setBackend: 'backend:set',
  useBuiltInBackend: 'backend:use-built-in',
  saveProfile: 'profile:save',
  deleteProfile: 'profile:delete',
  copyProfile: 'profile:copy',
  publishProfile: 'profile:publish',
  listVersions: 'versions:list',
  compareVersions: 'versions:compare',
  restoreVersion: 'versions:restore',
  useLatestTeamVersion: 'versions:use-latest',
  followTeamLatest: 'versions:follow-latest',
  runExperiment: 'experiment:run',
  listExperiments: 'experiment:list',
  deleteExperiment: 'experiment:delete',
  experimentProgress: 'experiment:progress',
  playground: 'playground:run',
  unpublishProfile: 'profile:unpublish',
  refreshProfiles: 'profile:refresh',
  runProfileTests: 'profile:run-tests',
  profileTestProgress: 'profile:test-progress',
  revealProfileTests: 'profile:reveal-tests',
  gitDiff: 'git:diff',
  getMemory: 'memory:get',
  todayPage: 'today:get',
  saveTodayLayout: 'today:save-layout',
  refreshWidget: 'today:refresh',
  refreshAllWidgets: 'today:refresh-all',
  addBuiltinWidget: 'today:add-builtin',
  removeWidget: 'today:remove',
  publishTodayPage: 'today:publish',
  unpublishTodayPage: 'today:unpublish',
  applyTodayPage: 'today:apply',
  saveMemory: 'memory:save',
  event: 'agent:event'
} as const
