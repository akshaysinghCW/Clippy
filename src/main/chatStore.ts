// Saved chats, in SQLite (Node's built-in `node:sqlite`, so there's no native
// module to rebuild for Electron). Kept free of Electron so it can be tested
// with an in-memory database.
//
// A chat belongs to one working folder. Its timeline is stored turn by turn as
// JSON (the same `Turn` objects the UI shows), along with the SDK session id
// that lets a reopened chat resume with the agent's full context.

import { DatabaseSync } from 'node:sqlite'
import { dropDoubledReplies, settleTurn, type Turn } from '@shared/chatState'
import type { ChatModes, ChatSummary, ModelCost } from '@shared/types'
import { correctRecorded, type CostTotals } from '@shared/runCost'
import { cleanTitle } from '@shared/chatTitle'

const SCHEMA_VERSION = 19

/** One finished run's cost (Stage 14). */
export interface UsageRecord {
  runId: string
  chatId: string | null
  /** The team that was current when it ran, if any (its budget applies). */
  teamId: string | null
  costUsd: number
  inputTokens: number
  outputTokens: number
  at: number
  /** The model it used (Stage 21), if known. */
  model?: string | null
  /** What it was, when it isn't a chat's run (for example, a profile's tests). */
  label?: string | null
}

/** Start of the current calendar month, local time. */
export function monthStart(now = new Date()): number {
  return new Date(now.getFullYear(), now.getMonth(), 1).getTime()
}
const MAX_TITLE_CHARS = 80

/** Where a local chat is shared (Stage 13): the shared copy's id and its team. */
export interface ChatShare {
  sharedId: string
  teamId: string
}

export interface SavedChat {
  summary: ChatSummary
  folder: string
  sdkSessionId: string | null
  modes: ChatModes
  turns: Turn[]
  share: ChatShare | null
  /** The agent profile it uses (Stage 21). */
  profileRef: string | null
  /** The model chosen in the message box, or null for the profile's (or the default). */
  model: string | null
  /** Stage 39: the chat and message it was forked from. */
  forkedFrom: ForkedFrom | null
}

export interface ForkedFrom {
  chatId: string
  turnId: string
  title: string
}

/** One of your saves in the editor (Stage 28). */
export interface UserEdit {
  id: string
  path: string
  before: string
  after: string
  at: number
  undone: boolean
}

/** A chat found by search (Stage 20). */
export interface ChatSearchHit {
  chatId: string
  title: string
  folder: string
  updatedAt: number
  /** Text around the match, with matches between \u0002 and \u0003 ("" if only the title matched). */
  snippet: string
}

/** What search sees of a turn: the message and the agent's text. */
export function searchText(turn: Turn): string {
  const parts = [turn.prompt, ...turn.items.flatMap((i) => (i.type === 'text' ? [i.text] : []))]
  return parts.join('\n').trim()
}

/** The words of a search, at most eight. */
export function searchWords(query: string): string[] {
  return (query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, 8)
}

/** An FTS5 query: every word, each as a prefix. Only letters and digits get through, so nothing is FTS syntax. */
export function ftsQuery(query: string): string | null {
  const words = searchWords(query)
  return words.length ? words.map((w) => `"${w}"*`).join(' ') : null
}

/** A short title from the first message: its first line, tidied (see cleanTitle). */
export function titleFrom(prompt: string): string {
  return cleanTitle(prompt.trim().split('\n')[0] ?? '', MAX_TITLE_CHARS)
}

function parseModes(raw: unknown): ChatModes {
  try {
    const m = JSON.parse(String(raw)) as Partial<ChatModes>
    return { plan: m.plan === true, safe: m.safe === true }
  } catch {
    return { plan: false, safe: false }
  }
}

function parseTurn(raw: unknown): Turn | null {
  try {
    const t = JSON.parse(String(raw)) as Turn
    return t && typeof t.id === 'string' && Array.isArray(t.items) ? dropDoubledReplies(settleTurn(t)) : null
  } catch {
    return null
  }
}

/** A file the agent changed in a message (Stage 19). `before` is null when the message created it. */
export interface FileChangeRecord {
  turnId: string
  path: string
  before: string | null
  after: string | null
  created: boolean
  /** Too large to keep its text, so there's no diff. */
  tooLarge: boolean
}

/** Text larger than this isn't kept for a diff. */
export const MAX_CHANGE_TEXT = 1024 * 1024

export class ChatStore {
  private readonly db: DatabaseSync

  /** `path` is a file path, or ':memory:' for tests. */
  constructor(path: string) {
    this.db = new DatabaseSync(path)
    this.db.exec('PRAGMA foreign_keys = ON')
    if (path !== ':memory:') this.db.exec('PRAGMA journal_mode = WAL')
    this.migrate()
  }

  private migrate(): void {
    const { user_version: version } = this.db.prepare('PRAGMA user_version').get() as { user_version: number }
    if (version >= SCHEMA_VERSION) return
    if (version < 1) this.createV1()
    if (version < 2) {
      // Stage 13: remember where a chat is shared.
      this.db.exec(`
        ALTER TABLE chats ADD COLUMN shared_id TEXT;
        ALTER TABLE chats ADD COLUMN shared_team_id TEXT;
        PRAGMA user_version = 2;
      `)
    }
    if (version < 3) {
      // Stage 14: what each run cost, for usage and budgets.
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS usage (
          run_id TEXT PRIMARY KEY,
          chat_id TEXT,
          team_id TEXT,
          cost_usd REAL NOT NULL,
          input_tokens INTEGER NOT NULL,
          output_tokens INTEGER NOT NULL,
          at INTEGER NOT NULL,
          synced INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS usage_by_time ON usage (at);
        PRAGMA user_version = 3;
      `)
    }
    if (version < 4) {
      // Stage 16: scheduled tasks and their runs.
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS tasks (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          prompt TEXT NOT NULL,
          folder TEXT NOT NULL,
          cadence TEXT NOT NULL,
          policy TEXT NOT NULL,
          paused INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          next_run_at INTEGER
        );
        CREATE TABLE IF NOT EXISTS task_runs (
          id TEXT PRIMARY KEY,
          task_id TEXT NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
          chat_id TEXT,
          started_at INTEGER NOT NULL,
          finished_at INTEGER,
          status TEXT NOT NULL,
          note TEXT NOT NULL DEFAULT '',
          cost_usd REAL NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS task_runs_by_task ON task_runs (task_id, started_at DESC);
        PRAGMA user_version = 4;
      `)
    }
    if (version < 5) {
      // Stage 19: the files each message changed, with their text before and after.
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS file_changes (
          chat_id TEXT NOT NULL REFERENCES chats (id) ON DELETE CASCADE,
          turn_id TEXT NOT NULL,
          path TEXT NOT NULL,
          before TEXT,
          after TEXT,
          created INTEGER NOT NULL,
          too_large INTEGER NOT NULL DEFAULT 0,
          undone INTEGER NOT NULL DEFAULT 0,
          at INTEGER NOT NULL,
          PRIMARY KEY (chat_id, turn_id, path)
        );
        PRAGMA user_version = 5;
      `)
    }
    if (version < 6) {
      // Stage 20: full-text search over what chats say (the messages and the agent's text).
      this.db.exec(`
        CREATE VIRTUAL TABLE IF NOT EXISTS chat_search USING fts5 (
          chat_id UNINDEXED, turn_id UNINDEXED, body, tokenize = 'unicode61 remove_diacritics 2'
        );
      `)
      const rows = this.db.prepare('SELECT chat_id, data FROM turns').all() as { chat_id: string; data: string }[]
      for (const row of rows) {
        const t = parseTurn(row.data)
        if (t) this.indexTurn(row.chat_id, t)
      }
      this.db.exec('PRAGMA user_version = 6')
    }
    if (version < 7) {
      // Stage 21: agent profiles, the profile each chat and task uses, and the model of each run.
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS profiles (
          id TEXT PRIMARY KEY,
          data TEXT NOT NULL,
          last_run TEXT,
          updated_at INTEGER NOT NULL
        );
      `)
      this.addColumn('chats', 'profile_ref', 'TEXT')
      this.addColumn('tasks', 'profile_ref', 'TEXT')
      this.addColumn('usage', 'model', 'TEXT')
      this.addColumn('usage', 'label', 'TEXT')
      this.db.exec('PRAGMA user_version = 7')
    }
    if (version < 8) {
      // Stage 22: what starts a task (null: its schedule), and what started each run.
      this.addColumn('tasks', 'trigger', 'TEXT')
      this.addColumn('task_runs', 'cause', 'TEXT')
      this.db.exec('PRAGMA user_version = 8')
    }
    if (version < 9) {
      // Stage 23: tasks shown as Today widgets, and each run's structured result.
      this.addColumn('tasks', 'widget', 'TEXT')
      this.addColumn('task_runs', 'result', 'TEXT')
      this.db.exec('PRAGMA user_version = 9')
    }
    if (version < 10) {
      // Stage 27: each run's cost by model; the chat's running totals; and a
      // fix for costs recorded before, which were the chat's running total
      // rather than the run's own cost (kept in raw_cost_usd).
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS usage_models (
          run_id TEXT NOT NULL,
          model TEXT NOT NULL,
          cost_usd REAL NOT NULL,
          input_tokens INTEGER NOT NULL,
          output_tokens INTEGER NOT NULL,
          PRIMARY KEY (run_id, model)
        );
      `)
      this.addColumn('chats', 'cost_total', 'REAL')
      this.addColumn('chats', 'model_totals', 'TEXT')
      this.addColumn('usage', 'raw_cost_usd', 'REAL')
      this.correctRecordedCosts()
      this.db.exec('PRAGMA user_version = 10')
    }
    if (version < 11) {
      // Stage 28: your own edits in the app's editor, so they show in Changes and can be undone.
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS user_edits (
          id TEXT PRIMARY KEY,
          folder TEXT NOT NULL,
          path TEXT NOT NULL,
          before TEXT NOT NULL,
          after TEXT NOT NULL,
          at INTEGER NOT NULL,
          undone INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS user_edits_by_folder ON user_edits (folder, at DESC);
        PRAGMA user_version = 11;
      `)
    }
    if (version < 12) {
      // Stage 29: pinned chats.
      this.addColumn('chats', 'pinned_at', 'INTEGER')
      this.db.exec('PRAGMA user_version = 12')
    }
    if (version < 13) {
      // Stage 34: a task published to the team keeps the published copy's id.
      this.addColumn('tasks', 'team_task_id', 'TEXT')
      this.db.exec('PRAGMA user_version = 13')
    }
    if (version < 14) {
      // Stage 35: workflows, and tasks that run one.
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS workflows (
          id TEXT PRIMARY KEY,
          data TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        );
      `)
      this.addColumn('tasks', 'workflow', 'TEXT')
      this.db.exec('PRAGMA user_version = 14')
    }
    if (version < 15) {
      // Stage 36: every saved version of profiles and workflows (what's there now is version 1),
      // experiment results, and the version of each team profile or workflow you use.
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS profile_versions (
          id TEXT NOT NULL,
          version INTEGER NOT NULL,
          data TEXT NOT NULL,
          saved_at INTEGER NOT NULL,
          PRIMARY KEY (id, version)
        );
        CREATE TABLE IF NOT EXISTS workflow_versions (
          id TEXT NOT NULL,
          version INTEGER NOT NULL,
          data TEXT NOT NULL,
          saved_at INTEGER NOT NULL,
          PRIMARY KEY (id, version)
        );
        INSERT OR IGNORE INTO profile_versions (id, version, data, saved_at) SELECT id, 1, data, updated_at FROM profiles;
        INSERT OR IGNORE INTO workflow_versions (id, version, data, saved_at) SELECT id, 1, data, updated_at FROM workflows;
        CREATE TABLE IF NOT EXISTS experiments (
          id TEXT PRIMARY KEY,
          target TEXT NOT NULL,
          data TEXT NOT NULL,
          at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS experiments_by_target ON experiments (target, at DESC);
        CREATE TABLE IF NOT EXISTS team_pins (
          kind TEXT NOT NULL,
          item_id TEXT NOT NULL,
          version INTEGER NOT NULL,
          data TEXT NOT NULL,
          follow_latest INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (kind, item_id)
        );
        PRAGMA user_version = 15;
      `)
    }
    if (version < 16) {
      // Stage 37: Data Studio's saved queries.
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS saved_queries (
          id TEXT PRIMARY KEY,
          folder TEXT NOT NULL,
          name TEXT NOT NULL,
          sql TEXT NOT NULL,
          files TEXT NOT NULL,
          widget TEXT,
          last_result TEXT,
          last_run_at INTEGER,
          last_error TEXT,
          created_at INTEGER NOT NULL
        );
        PRAGMA user_version = 16;
      `)
    }
    if (version < 17) {
      // Stage 39: a forked chat remembers the chat and message it came from.
      this.addColumn('chats', 'forked_from', 'TEXT')
      this.db.exec('PRAGMA user_version = 17')
    }
    if (version < 18) {
      // Stage 45: data imports (into Parquet files in the app's data folder) and their runs.
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS data_imports (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          source TEXT NOT NULL,
          cadence TEXT,
          created_at INTEGER NOT NULL,
          next_run_at INTEGER,
          last_run_at INTEGER,
          last_rows INTEGER,
          last_error TEXT
        );
        CREATE TABLE IF NOT EXISTS data_import_runs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          import_id TEXT NOT NULL REFERENCES data_imports (id) ON DELETE CASCADE,
          at INTEGER NOT NULL,
          rows INTEGER,
          bytes INTEGER,
          file TEXT,
          error TEXT
        );
        CREATE INDEX IF NOT EXISTS data_import_runs_by_import ON data_import_runs (import_id, at);
        PRAGMA user_version = 18;
      `)
    }
    if (version < 19) {
      // Dec 2026: the model chosen in the message box, for each chat (null: the profile's or the default).
      this.addColumn('chats', 'model', 'TEXT')
      this.db.exec('PRAGMA user_version = 19')
    }
  }

  /** The open database, for the task store (Stage 16), which keeps its tables here too. */
  get database(): DatabaseSync {
    return this.db
  }

  /** Record a finished run. A run recorded twice counts once. */
  recordUsage(u: UsageRecord): void {
    this.db
      .prepare(
        'INSERT OR IGNORE INTO usage (run_id, chat_id, team_id, cost_usd, input_tokens, output_tokens, at, model, label) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(u.runId, u.chatId, u.teamId, u.costUsd, u.inputTokens, u.outputTokens, u.at, u.model ?? null, u.label ?? null)
  }

  /** Total cost since `since`, for one team (or all runs with null). */
  spendSince(since: number, teamId: string | null): number {
    const row = (teamId
      ? this.db.prepare('SELECT COALESCE(SUM(cost_usd), 0) AS total FROM usage WHERE at >= ? AND team_id = ?').get(since, teamId)
      : this.db.prepare('SELECT COALESCE(SUM(cost_usd), 0) AS total FROM usage WHERE at >= ?').get(since)) as { total: number }
    return row.total
  }

  /** Cost and tokens per day since `since` (local dates, newest first). */
  usageByDay(since: number): { day: string; costUsd: number; inputTokens: number; outputTokens: number; runs: number }[] {
    const rows = this.db
      .prepare('SELECT at, cost_usd, input_tokens, output_tokens FROM usage WHERE at >= ? ORDER BY at DESC')
      .all(since) as { at: number; cost_usd: number; input_tokens: number; output_tokens: number }[]
    const days = new Map<string, { day: string; costUsd: number; inputTokens: number; outputTokens: number; runs: number }>()
    for (const r of rows) {
      const d = new Date(r.at)
      const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      const cur = days.get(day) ?? { day, costUsd: 0, inputTokens: 0, outputTokens: 0, runs: 0 }
      cur.costUsd += r.cost_usd
      cur.inputTokens += r.input_tokens
      cur.outputTokens += r.output_tokens
      cur.runs += 1
      days.set(day, cur)
    }
    return [...days.values()]
  }

  /** The costliest chats since `since`, with their titles (deleted chats show as such). */
  usageByChat(since: number, limit = 20): { chatId: string | null; title: string; costUsd: number; runs: number }[] {
    const rows = this.db
      .prepare(
        'SELECT u.chat_id AS chat_id, COALESCE(c.title, u.label) AS title, SUM(u.cost_usd) AS cost, COUNT(*) AS runs FROM usage u ' +
          'LEFT JOIN chats c ON c.id = u.chat_id WHERE u.at >= ? GROUP BY u.chat_id, CASE WHEN u.chat_id IS NULL THEN u.label END ORDER BY cost DESC LIMIT ?'
      )
      .all(since, limit) as { chat_id: string | null; title: string | null; cost: number; runs: number }[]
    return rows.map((r) => ({ chatId: r.chat_id, title: r.title ?? 'A deleted chat', costUsd: r.cost, runs: r.runs }))
  }

  /** Cost per model since `since` (runs from before Stage 21 have no model). */
  usageByModel(since: number): { model: string | null; costUsd: number; runs: number; inputTokens: number; outputTokens: number }[] {
    const rows = this.db
      .prepare(
        // A run's models (helpers can use another) when known, otherwise the run's main model.
        'SELECT model, SUM(cost) AS cost, COUNT(*) AS runs, SUM(input) AS input, SUM(output) AS output FROM (' +
          ' SELECT m.model AS model, m.cost_usd AS cost, m.input_tokens AS input, m.output_tokens AS output FROM usage_models m JOIN usage u ON u.run_id = m.run_id WHERE u.at >= ?' +
          ' UNION ALL SELECT u.model, u.cost_usd, u.input_tokens, u.output_tokens FROM usage u WHERE u.at >= ? AND NOT EXISTS (SELECT 1 FROM usage_models m WHERE m.run_id = u.run_id)' +
          ') GROUP BY model ORDER BY cost DESC'
      )
      .all(since, since) as { model: string | null; cost: number; runs: number; input: number; output: number }[]
    return rows.map((r) => ({ model: r.model, costUsd: r.cost, runs: r.runs, inputTokens: r.input, outputTokens: r.output }))
  }

  /** Runs for a team not yet reported to it. */
  unsyncedUsage(teamId: string, limit = 200): UsageRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM usage WHERE team_id = ? AND synced = 0 ORDER BY at LIMIT ?')
      .all(teamId, limit) as { run_id: string; chat_id: string | null; team_id: string; cost_usd: number; input_tokens: number; output_tokens: number; at: number }[]
    return rows.map((r) => ({
      runId: r.run_id,
      chatId: r.chat_id,
      teamId: r.team_id,
      costUsd: r.cost_usd,
      inputTokens: r.input_tokens,
      outputTokens: r.output_tokens,
      at: r.at
    }))
  }

  markUsageSynced(runIds: string[]): void {
    const stmt = this.db.prepare('UPDATE usage SET synced = 1 WHERE run_id = ?')
    for (const id of runIds) stmt.run(id)
  }

  private createV1(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS chats (
        id TEXT PRIMARY KEY,
        folder TEXT NOT NULL,
        title TEXT NOT NULL,
        sdk_session_id TEXT,
        modes TEXT NOT NULL DEFAULT '{"plan":false,"safe":false}',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS chats_by_folder ON chats (folder, updated_at DESC);
      CREATE TABLE IF NOT EXISTS turns (
        chat_id TEXT NOT NULL REFERENCES chats (id) ON DELETE CASCADE,
        turn_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        data TEXT NOT NULL,
        PRIMARY KEY (chat_id, turn_id)
      );
      PRAGMA user_version = 1;
    `)
  }

  createChat(chat: { id: string; folder: string; title: string; modes: ChatModes; profileRef?: string | null }, now = Date.now()): void {
    this.db
      .prepare('INSERT INTO chats (id, folder, title, modes, created_at, updated_at, profile_ref) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(chat.id, chat.folder, chat.title, JSON.stringify(chat.modes), now, now, chat.profileRef ?? null)
  }

  setChatProfile(chatId: string, profileRef: string | null): void {
    this.db.prepare('UPDATE chats SET profile_ref = ? WHERE id = ?').run(profileRef, chatId)
  }

  /** The model chosen in the message box for this chat, or null for the profile's (or the default). */
  setChatModel(chatId: string, model: string | null): void {
    this.db.prepare('UPDATE chats SET model = ? WHERE id = ?').run(model, chatId)
  }

  /** Chats for one folder, most recently used first. */
  listChats(folder: string): ChatSummary[] {
    const rows = this.db
      .prepare('SELECT id, title, updated_at, shared_id, pinned_at FROM chats WHERE folder = ? ORDER BY updated_at DESC, rowid DESC')
      .all(folder) as { id: string; title: string; updated_at: number; shared_id: string | null; pinned_at: number | null }[]
    return rows.map((r) => ({ id: r.id, title: r.title, updatedAt: r.updated_at, shared: r.shared_id !== null, ...(r.pinned_at ? { pinned: true } : {}) }))
  }

  /** Mark a chat as shared (or not). */
  setShare(chatId: string, share: ChatShare | null): void {
    this.db
      .prepare('UPDATE chats SET shared_id = ?, shared_team_id = ? WHERE id = ?')
      .run(share?.sharedId ?? null, share?.teamId ?? null, chatId)
  }

  getShare(chatId: string): ChatShare | null {
    const row = this.db.prepare('SELECT shared_id, shared_team_id FROM chats WHERE id = ?').get(chatId) as
      | { shared_id: string | null; shared_team_id: string | null }
      | undefined
    return row?.shared_id && row.shared_team_id ? { sharedId: row.shared_id, teamId: row.shared_team_id } : null
  }

  /** The shared copies' ids of all shared local chats. */
  sharedIds(): string[] {
    return (this.db.prepare('SELECT shared_id FROM chats WHERE shared_id IS NOT NULL').all() as { shared_id: string }[]).map((r) => r.shared_id)
  }

  /** Forget shares that no longer exist (unshared elsewhere, or the team was left). */
  clearShares(keep: (share: ChatShare) => boolean): void {
    const rows = this.db.prepare('SELECT id, shared_id, shared_team_id FROM chats WHERE shared_id IS NOT NULL').all() as {
      id: string
      shared_id: string
      shared_team_id: string
    }[]
    for (const r of rows) if (!keep({ sharedId: r.shared_id, teamId: r.shared_team_id })) this.setShare(r.id, null)
  }

  getChat(id: string): SavedChat | null {
    const row = this.db
      .prepare('SELECT id, folder, title, sdk_session_id, modes, updated_at, shared_id, shared_team_id, profile_ref, model, forked_from FROM chats WHERE id = ?')
      .get(id) as
      | {
          id: string
          folder: string
          title: string
          sdk_session_id: string | null
          modes: string
          updated_at: number
          shared_id: string | null
          shared_team_id: string | null
          profile_ref: string | null
          model: string | null
          forked_from: string | null
        }
      | undefined
    if (!row) return null
    let forkedFrom: ForkedFrom | null = null
    try {
      const f = row.forked_from ? (JSON.parse(row.forked_from) as Partial<ForkedFrom>) : null
      if (f && typeof f.chatId === 'string' && typeof f.turnId === 'string') forkedFrom = { chatId: f.chatId, turnId: f.turnId, title: typeof f.title === 'string' ? f.title : '' }
    } catch {
      forkedFrom = null
    }
    const turns = (this.db.prepare('SELECT data FROM turns WHERE chat_id = ? ORDER BY seq').all(id) as { data: string }[])
      .map((r) => parseTurn(r.data))
      .filter((t): t is Turn => t !== null)
    return {
      summary: { id: row.id, title: row.title, updatedAt: row.updated_at, shared: row.shared_id !== null },
      folder: row.folder,
      sdkSessionId: row.sdk_session_id,
      modes: parseModes(row.modes),
      turns,
      share: row.shared_id && row.shared_team_id ? { sharedId: row.shared_id, teamId: row.shared_team_id } : null,
      profileRef: row.profile_ref ?? null,
      model: row.model ?? null,
      forkedFrom
    }
  }

  /**
   * A new chat with a chat's turns up to and including `upToTurnId` (Stage 39),
   * on the forked SDK session. Its copied turns can't undo their file changes
   * (the SDK doesn't copy undo history), so they're marked as from the fork.
   */
  forkChat(sourceId: string, upToTurnId: string, newId: string, sdkSessionId: string, now = Date.now()): SavedChat {
    const src = this.getChat(sourceId)
    if (!src) throw new Error('That chat doesn\u2019t exist any more.')
    const upTo = src.turns.findIndex((t) => t.id === upToTurnId)
    if (upTo < 0) throw new Error('That message isn\u2019t in the chat any more.')
    const title = `${src.summary.title} (fork)`.slice(0, 200)
    this.createChat({ id: newId, folder: src.folder, title, modes: src.modes, profileRef: src.profileRef }, now)
    if (src.model) this.setChatModel(newId, src.model)
    this.db
      .prepare('UPDATE chats SET sdk_session_id = ?, forked_from = ? WHERE id = ?')
      .run(sdkSessionId, JSON.stringify({ chatId: src.summary.id, turnId: upToTurnId, title: src.summary.title }), newId)
    src.turns.slice(0, upTo + 1).forEach((t, seq) => this.saveTurn(newId, seq, { ...t, fromFork: true }, now))
    return this.getChat(newId)!
  }

  /** Where a chat was forked from (Stage 39), without loading its turns. */
  forkedFrom(id: string): ForkedFrom | null {
    const r = this.db.prepare('SELECT forked_from FROM chats WHERE id = ?').get(id) as { forked_from: string | null } | undefined
    try {
      const f = r?.forked_from ? (JSON.parse(r.forked_from) as ForkedFrom) : null
      return f && typeof f.chatId === 'string' ? f : null
    } catch {
      return null
    }
  }

  /** Save (or replace) one turn. `seq` keeps turns in order. */
  saveTurn(chatId: string, seq: number, turn: Turn, now = Date.now()): void {
    this.db
      .prepare(
        'INSERT INTO turns (chat_id, turn_id, seq, data) VALUES (?, ?, ?, ?) ' +
          'ON CONFLICT (chat_id, turn_id) DO UPDATE SET data = excluded.data, seq = excluded.seq'
      )
      .run(chatId, turn.id, seq, JSON.stringify(turn))
    this.db.prepare('UPDATE chats SET updated_at = ? WHERE id = ?').run(now, chatId)
    this.indexTurn(chatId, turn)
  }

  /** Turn costs recorded as running totals into each run's own cost (once; the originals are kept). */
  private correctRecordedCosts(): void {
    const rows = this.db
      .prepare('SELECT rowid, run_id, chat_id, cost_usd FROM usage WHERE chat_id IS NOT NULL AND raw_cost_usd IS NULL ORDER BY chat_id, at, rowid')
      .all() as { rowid: number; run_id: string; chat_id: string; cost_usd: number }[]
    const byChat = new Map<string, typeof rows>()
    for (const r of rows) byChat.set(r.chat_id, [...(byChat.get(r.chat_id) ?? []), r])
    const fix = this.db.prepare('UPDATE usage SET raw_cost_usd = cost_usd, cost_usd = ? WHERE rowid = ?')
    const total = this.db.prepare('UPDATE chats SET cost_total = ? WHERE id = ? AND cost_total IS NULL')
    for (const [chatId, list] of byChat) {
      const fixed = correctRecorded(list.map((r) => r.cost_usd))
      list.forEach((r, i) => fix.run(fixed[i]!, r.rowid))
      total.run(Math.max(...list.map((r) => r.cost_usd)), chatId)
    }
  }

  /** The chat's cost so far (null for a chat with none recorded yet). */
  chatCosts(chatId: string): CostTotals | null {
    const row = this.db.prepare('SELECT cost_total, model_totals FROM chats WHERE id = ?').get(chatId) as
      | { cost_total: number | null; model_totals: string | null }
      | undefined
    if (!row || row.cost_total === null) return null
    let models: CostTotals['models'] = null
    try {
      models = row.model_totals ? (JSON.parse(row.model_totals) as CostTotals['models']) : null
    } catch {
      models = null
    }
    return { total: row.cost_total, models }
  }

  setChatCosts(chatId: string, costs: CostTotals): void {
    this.db.prepare('UPDATE chats SET cost_total = ?, model_totals = ? WHERE id = ?').run(costs.total, costs.models ? JSON.stringify(costs.models) : null, chatId)
  }

  /** A run's cost by model. */
  recordModelUsage(runId: string, models: Record<string, ModelCost>): void {
    const stmt = this.db.prepare('INSERT OR REPLACE INTO usage_models (run_id, model, cost_usd, input_tokens, output_tokens) VALUES (?, ?, ?, ?, ?)')
    for (const [model, c] of Object.entries(models)) stmt.run(runId, model, c.costUsd, c.inputTokens, c.outputTokens)
  }

  /** Add a column unless it's already there (so a migration can safely run again). */
  private addColumn(table: string, column: string, type: string): void {
    const cols = this.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
    if (!cols.some((c) => c.name === column)) this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
  }

  private indexTurn(chatId: string, turn: Turn): void {
    this.db.prepare('DELETE FROM chat_search WHERE chat_id = ? AND turn_id = ?').run(chatId, turn.id)
    const body = searchText(turn)
    if (body) this.db.prepare('INSERT INTO chat_search (chat_id, turn_id, body) VALUES (?, ?, ?)').run(chatId, turn.id, body)
  }

  /**
   * Chats in every folder whose title or text has all the words in `query`
   * (each word also matches longer words it starts), best match first, one
   * hit per chat. Snippets mark the matches with \u0002 and \u0003.
   */
  searchChats(query: string, limit = 30): ChatSearchHit[] {
    const match = ftsQuery(query)
    if (!match) return []
    const hits = new Map<string, ChatSearchHit>()
    const rows = this.db
      .prepare(
        `SELECT s.chat_id, c.title, c.folder, c.updated_at, snippet(chat_search, 2, char(2), char(3), '…', 14) AS snippet
         FROM chat_search s JOIN chats c ON c.id = s.chat_id
         WHERE chat_search MATCH ? ORDER BY bm25(chat_search) LIMIT ?`
      )
      .all(match, limit * 4) as { chat_id: string; title: string; folder: string; updated_at: number; snippet: string }[]
    for (const r of rows) {
      if (!hits.has(r.chat_id)) hits.set(r.chat_id, { chatId: r.chat_id, title: r.title, folder: r.folder, updatedAt: r.updated_at, snippet: r.snippet })
    }
    // Titles too (a chat whose title matches but whose saved text doesn't).
    const words = searchWords(query)
    const titled = this.db
      .prepare(`SELECT id, title, folder, updated_at FROM chats WHERE ${words.map(() => "title LIKE ? ESCAPE '\\'").join(' AND ')} ORDER BY updated_at DESC LIMIT ?`)
      .all(...words.map((w) => `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`), limit) as { id: string; title: string; folder: string; updated_at: number }[]
    for (const r of titled) {
      if (!hits.has(r.id)) hits.set(r.id, { chatId: r.id, title: r.title, folder: r.folder, updatedAt: r.updated_at, snippet: '' })
    }
    return [...hits.values()].slice(0, limit)
  }

  /** The most recently used chats in every folder (for the Today page). */
  recentChats(limit = 8): (ChatSummary & { folder: string })[] {
    const rows = this.db
      .prepare('SELECT id, title, updated_at, shared_id, folder FROM chats ORDER BY updated_at DESC, rowid DESC LIMIT ?')
      .all(limit) as { id: string; title: string; updated_at: number; shared_id: string | null; folder: string }[]
    return rows.map((r) => ({ id: r.id, title: r.title, updatedAt: r.updated_at, shared: r.shared_id !== null, folder: r.folder }))
  }

  /** One of your saves in the editor (Stage 28). */
  recordUserEdit(edit: { id: string; folder: string; path: string; before: string; after: string }, at = Date.now()): void {
    this.db
      .prepare('INSERT INTO user_edits (id, folder, path, before, after, at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(edit.id, edit.folder, edit.path, edit.before, edit.after, at)
    // Keep the last 200 per folder.
    this.db
      .prepare('DELETE FROM user_edits WHERE folder = ? AND id NOT IN (SELECT id FROM user_edits WHERE folder = ? ORDER BY at DESC LIMIT 200)')
      .run(edit.folder, edit.folder)
  }

  /** Your recent saves in a folder, newest first. */
  userEdits(folder: string, limit = 30): UserEdit[] {
    const rows = this.db
      .prepare('SELECT id, path, before, after, at, undone FROM user_edits WHERE folder = ? ORDER BY at DESC LIMIT ?')
      .all(folder, limit) as { id: string; path: string; before: string; after: string; at: number; undone: number }[]
    return rows.map((r) => ({ id: r.id, path: r.path, before: r.before, after: r.after, at: r.at, undone: r.undone === 1 }))
  }

  userEdit(id: string): (UserEdit & { folder: string }) | null {
    const r = this.db.prepare('SELECT * FROM user_edits WHERE id = ?').get(id) as
      | { id: string; folder: string; path: string; before: string; after: string; at: number; undone: number }
      | undefined
    return r ? { id: r.id, folder: r.folder, path: r.path, before: r.before, after: r.after, at: r.at, undone: r.undone === 1 } : null
  }

  markUserEditUndone(id: string): void {
    this.db.prepare('UPDATE user_edits SET undone = 1 WHERE id = ?').run(id)
  }

  /** Pin a chat to the top of the list, or unpin it (Stage 29). */
  setPinned(chatId: string, pinned: boolean, now = Date.now()): void {
    this.db.prepare('UPDATE chats SET pinned_at = ? WHERE id = ?').run(pinned ? now : null, chatId)
  }

  /** Pinned chats in every folder, most recently pinned first. */
  pinnedChats(): { id: string; title: string; folder: string; updatedAt: number }[] {
    const rows = this.db
      .prepare('SELECT id, title, folder, updated_at FROM chats WHERE pinned_at IS NOT NULL ORDER BY pinned_at DESC')
      .all() as { id: string; title: string; folder: string; updated_at: number }[]
    return rows.map((r) => ({ id: r.id, title: r.title, folder: r.folder, updatedAt: r.updated_at }))
  }

  /** Folders that have chats, most recently used first. */
  chatFolders(): string[] {
    const rows = this.db.prepare('SELECT folder, MAX(updated_at) AS at FROM chats GROUP BY folder ORDER BY at DESC').all() as { folder: string }[]
    return rows.map((r) => r.folder)
  }

  setSessionId(chatId: string, sdkSessionId: string | null): void {
    this.db.prepare('UPDATE chats SET sdk_session_id = ? WHERE id = ?').run(sdkSessionId, chatId)
  }

  setModes(chatId: string, modes: ChatModes): void {
    this.db.prepare('UPDATE chats SET modes = ? WHERE id = ?').run(JSON.stringify(modes), chatId)
  }

  /**
   * Record a change to a file in a message. The first change in a message
   * keeps the file's text from before it; later ones update the text after.
   */
  recordFileChange(chatId: string, change: Omit<FileChangeRecord, 'tooLarge'>, at = Date.now()): void {
    const fits = (t: string | null): boolean => t === null || t.length <= MAX_CHANGE_TEXT
    const tooLarge = !fits(change.before) || !fits(change.after) ? 1 : 0
    const before = tooLarge ? null : change.before
    const after = tooLarge ? null : change.after
    this.db
      .prepare(
        `INSERT INTO file_changes (chat_id, turn_id, path, before, after, created, too_large, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (chat_id, turn_id, path) DO UPDATE SET
           after = excluded.after,
           too_large = MAX(too_large, excluded.too_large),
           before = CASE WHEN excluded.too_large = 1 THEN NULL ELSE before END,
           at = excluded.at`
      )
      .run(chatId, change.turnId, change.path, before, after, change.created ? 1 : 0, tooLarge, at)
  }

  /** The changes that haven't been undone, oldest first. */
  fileChanges(chatId: string): FileChangeRecord[] {
    const rows = this.db
      .prepare('SELECT turn_id, path, before, after, created, too_large FROM file_changes WHERE chat_id = ? AND undone = 0 ORDER BY at, rowid')
      .all(chatId) as { turn_id: string; path: string; before: string | null; after: string | null; created: number; too_large: number }[]
    return rows.map((r) => ({
      turnId: r.turn_id,
      path: r.path,
      before: r.before,
      after: r.after,
      created: r.created === 1,
      tooLarge: r.too_large === 1
    }))
  }

  /** Mark these messages' changes as undone. */
  markChangesUndone(chatId: string, turnIds: string[]): void {
    const stmt = this.db.prepare('UPDATE file_changes SET undone = 1 WHERE chat_id = ? AND turn_id = ?')
    for (const id of turnIds) stmt.run(chatId, id)
  }

  deleteChat(id: string): void {
    this.db.prepare('DELETE FROM chats WHERE id = ?').run(id)
    this.db.prepare('DELETE FROM chat_search WHERE chat_id = ?').run(id)
  }

  close(): void {
    this.db.close()
  }
}
