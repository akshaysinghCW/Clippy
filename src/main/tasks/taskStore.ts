// Scheduled tasks and their runs, in the chat database (Stage 16). Kept free
// of Electron so it can be tested with an in-memory database.

import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { describeCadence, nextRun, parseCadence, type Cadence } from '@shared/schedule'
import { parseProfileRef } from '@shared/profiles'
import { describeTrigger, parseTrigger, type TaskTrigger } from '@shared/triggers'
import { isWidgetKind, type WidgetKind } from '@shared/widgets'
import type { TaskInfo, TaskPolicy, TaskRunInfo, TaskRunStatus, TaskWorkflow } from '@shared/types'

export interface TaskInput {
  id?: string
  name: string
  prompt: string
  folder: string
  cadence: Cadence
  policy: TaskPolicy
  /** The agent profile its runs use (Stage 21), or null. */
  profileRef: string | null
  /** What starts it instead of a schedule (Stage 22), or null. */
  trigger: TaskTrigger | null
  /** Shown on the Today page as this (Stage 23): its runs answer in that shape. Null: not a widget. */
  widget: WidgetKind | null
  /** Runs this workflow with these inputs instead of one message (Stage 35), or null. */
  workflow: TaskWorkflow | null
}

function parseTaskWorkflow(raw: unknown): TaskWorkflow | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.ref !== 'string' || !parseProfileRef(r.ref)) throw new Error('Choose the workflow to run.')
  const inputs: Record<string, string> = {}
  if (r.inputs && typeof r.inputs === 'object') {
    for (const [k, v] of Object.entries(r.inputs as Record<string, unknown>)) if (typeof v === 'string' && k.length <= 30 && v.length <= 20_000) inputs[k] = v
  }
  return { ref: r.ref, inputs }
}

/** Check a task from the UI. Throws with an explanation. */
export function parseTask(raw: unknown): TaskInput {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const name = typeof r.name === 'string' ? r.name.trim() : ''
  if (!name || name.length > 80) throw new Error('Give the task a name (up to 80 characters).')
  const workflow = parseTaskWorkflow(r.workflow)
  const prompt = (typeof r.prompt === 'string' ? r.prompt.trim() : '') || (workflow ? 'Runs a workflow.' : '')
  if (!prompt || prompt.length > 20_000) throw new Error('Write what the agent should do.')
  const folder = typeof r.folder === 'string' ? r.folder : ''
  if (!folder.startsWith('/')) throw new Error('Choose a folder for the task.')
  const p = r.policy && typeof r.policy === 'object' ? (r.policy as Record<string, unknown>) : {}
  const trigger = parseTrigger(r.trigger)
  if (trigger?.kind === 'after-task' && trigger.taskId === r.id) throw new Error('A task can\u2019t start after itself.')
  return {
    id: typeof r.id === 'string' && r.id ? r.id : undefined,
    name,
    prompt,
    folder,
    // A triggered task keeps a schedule only for if it's switched back to one.
    cadence: trigger && !r.cadence ? { kind: 'daily', at: '09:00' } : parseCadence(r.cadence),
    policy: {
      allowWrites: p.allowWrites === true,
      allowShell: p.allowShell === true,
      allowConnectorChanges: p.allowConnectorChanges === true,
      allowWeb: p.allowWeb === true
    },
    profileRef: r.profileRef ? (parseProfileRef(r.profileRef) ? (r.profileRef as string) : fail('Choose a profile for the task.')) : null,
    trigger,
    widget: workflow ? null : r.widget === null || r.widget === undefined || r.widget === '' ? null : isWidgetKind(r.widget) ? r.widget : fail('Choose how the widget shows its answer.'),
    workflow
  }
}

function triggerJson(t: TaskTrigger | null): string | null {
  return t ? JSON.stringify(t) : null
}

function fail(message: string): never {
  throw new Error(message)
}

interface TaskRow {
  id: string
  name: string
  prompt: string
  folder: string
  cadence: string
  policy: string
  paused: number
  created_at: number
  next_run_at: number | null
  profile_ref: string | null
  trigger: string | null
  widget: string | null
  team_task_id: string | null
  workflow: string | null
}

interface RunRow {
  id: string
  task_id: string
  chat_id: string | null
  started_at: number
  finished_at: number | null
  status: string
  note: string
  cost_usd: number
  cause: string | null
  result: string | null
}

const run = (r: RunRow): TaskRunInfo => ({
  id: r.id,
  taskId: r.task_id,
  chatId: r.chat_id,
  startedAt: r.started_at,
  finishedAt: r.finished_at,
  status: r.status as TaskRunStatus,
  note: r.note,
  costUsd: r.cost_usd,
  cause: r.cause ?? null
})

export interface StoredTask extends TaskInfo {
  createdAt: number
}

export class TaskStore {
  constructor(private readonly db: DatabaseSync) {}

  private toTask(r: TaskRow): StoredTask | null {
    try {
      const cadence = parseCadence(JSON.parse(r.cadence))
      const policy = JSON.parse(r.policy) as TaskPolicy
      const last = this.db.prepare('SELECT * FROM task_runs WHERE task_id = ? ORDER BY started_at DESC LIMIT 1').get(r.id) as RunRow | undefined
      let trigger: TaskTrigger | null = null
      try {
        trigger = r.trigger ? parseTrigger(JSON.parse(r.trigger)) : null
      } catch {
        trigger = null
      }
      return {
        id: r.id,
        name: r.name,
        prompt: r.prompt,
        folder: r.folder,
        cadence,
        cadenceText: describeCadence(cadence),
        policy: {
          allowWrites: policy.allowWrites === true,
          allowShell: policy.allowShell === true,
          allowConnectorChanges: policy.allowConnectorChanges === true,
          allowWeb: policy.allowWeb === true
        },
        paused: r.paused === 1,
        nextRunAt: r.next_run_at,
        lastRun: last ? run(last) : null,
        profileRef: r.profile_ref ?? null,
        trigger,
        triggerText: trigger ? describeTrigger(trigger, (id) => this.nameOf(id)) : null,
        widget: isWidgetKind(r.widget) ? r.widget : null,
        teamTaskId: r.team_task_id ?? null,
        workflow: (() => {
          try {
            return r.workflow ? parseTaskWorkflow(JSON.parse(r.workflow)) : null
          } catch {
            return null
          }
        })(),
        createdAt: r.created_at
      }
    } catch {
      return null
    }
  }

  private nameOf(id: string): string | null {
    const row = this.db.prepare('SELECT name FROM tasks WHERE id = ?').get(id) as { name: string } | undefined
    return row?.name ?? null
  }

  list(): StoredTask[] {
    return (this.db.prepare('SELECT * FROM tasks ORDER BY name').all() as unknown as TaskRow[])
      .map((r) => this.toTask(r))
      .filter((t): t is StoredTask => t !== null)
  }

  get(id: string): StoredTask | null {
    const r = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow | undefined
    return r ? this.toTask(r) : null
  }

  /** Link a task to its published copy in the team (Stage 34), or unlink it. */
  setTeamTask(id: string, teamTaskId: string | null): void {
    this.db.prepare('UPDATE tasks SET team_task_id = ? WHERE id = ?').run(teamTaskId, id)
  }

  /** The local task published as this team task, if it's on this Mac. */
  byTeamTask(teamTaskId: string): StoredTask | null {
    const r = this.db.prepare('SELECT id FROM tasks WHERE team_task_id = ?').get(teamTaskId) as { id: string } | undefined
    return r ? this.get(r.id) : null
  }

  /** Add or change a task. A new task, or a changed schedule, gets its next run time from `now`. */
  save(input: TaskInput, now = new Date()): StoredTask {
    const old = input.id ? this.get(input.id) : null
    const id = old?.id ?? randomUUID()
    const createdAt = old?.createdAt ?? now.getTime()
    const sameSchedule = old && JSON.stringify(old.cadence) === JSON.stringify(input.cadence)
    const next = input.trigger
      ? null
      : sameSchedule && !old.trigger && old.nextRunAt !== null
        ? old.nextRunAt
        : nextRun(input.cadence, now, new Date(createdAt)).getTime()
    if (old) {
      this.db
        .prepare(
          'UPDATE tasks SET name = ?, prompt = ?, folder = ?, cadence = ?, policy = ?, next_run_at = ?, profile_ref = ?, trigger = ?, widget = ?, workflow = ? WHERE id = ?'
        )
        .run(
          input.name,
          input.prompt,
          input.folder,
          JSON.stringify(input.cadence),
          JSON.stringify(input.policy),
          next,
          input.profileRef,
          triggerJson(input.trigger),
          input.widget,
          input.workflow ? JSON.stringify(input.workflow) : null,
          id
        )
    } else {
      this.db
        .prepare(
          'INSERT INTO tasks (id, name, prompt, folder, cadence, policy, paused, created_at, next_run_at, profile_ref, trigger, widget, workflow) ' +
            'VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          id,
          input.name,
          input.prompt,
          input.folder,
          JSON.stringify(input.cadence),
          JSON.stringify(input.policy),
          createdAt,
          next,
          input.profileRef,
          triggerJson(input.trigger),
          input.widget,
          input.workflow ? JSON.stringify(input.workflow) : null
        )
    }
    return this.get(id)!
  }

  /** Show a task on the Today page as this, or not (null). */
  setWidget(id: string, widget: WidgetKind | null): void {
    this.db.prepare('UPDATE tasks SET widget = ? WHERE id = ?').run(widget, id)
  }

  delete(id: string): void {
    this.db.prepare('DELETE FROM tasks WHERE id = ?').run(id)
  }

  /** Pause, or resume (which schedules the next run from `now`, so a long pause doesn't trigger a catch-up). */
  setPaused(id: string, paused: boolean, now = new Date()): void {
    const t = this.get(id)
    if (!t) throw new Error('That task doesn’t exist.')
    const next = t.trigger ? null : paused ? t.nextRunAt : nextRun(t.cadence, now, new Date(t.createdAt)).getTime()
    this.db.prepare('UPDATE tasks SET paused = ?, next_run_at = ? WHERE id = ?').run(paused ? 1 : 0, next, id)
  }

  setNextRun(id: string, at: number): void {
    this.db.prepare('UPDATE tasks SET next_run_at = ? WHERE id = ?').run(at, id)
  }

  /** `cause` says what started a triggered run ("3 files in Inbox"). */
  startRun(taskId: string, status: TaskRunStatus, note = '', at = Date.now(), cause: string | null = null): string {
    const id = randomUUID()
    this.db
      .prepare('INSERT INTO task_runs (id, task_id, started_at, status, note, finished_at, cause) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, taskId, at, status, note, status === 'skipped' ? at : null, cause)
    return id
  }

  /** A widget run's structured answer (Stage 23), kept as JSON. */
  setRunResult(id: string, result: unknown): void {
    this.db.prepare('UPDATE task_runs SET result = ? WHERE id = ?').run(JSON.stringify(result ?? null), id)
  }

  /** A task's latest runs that have a result, newest first (for its widget, and its trend). */
  results(taskId: string, limit = 2): { runId: string; chatId: string | null; at: number; result: unknown }[] {
    const rows = this.db
      .prepare("SELECT id, chat_id, started_at, result FROM task_runs WHERE task_id = ? AND result IS NOT NULL AND result <> 'null' ORDER BY started_at DESC LIMIT ?")
      .all(taskId, limit) as { id: string; chat_id: string | null; started_at: number; result: string }[]
    return rows.map((r) => {
      let result: unknown = null
      try {
        result = JSON.parse(r.result)
      } catch {
        result = null
      }
      return { runId: r.id, chatId: r.chat_id, at: r.started_at, result }
    })
  }

  updateRun(id: string, change: { chatId?: string; status?: TaskRunStatus; note?: string; costUsd?: number; finished?: boolean }): void {
    const r = this.db.prepare('SELECT * FROM task_runs WHERE id = ?').get(id) as RunRow | undefined
    if (!r) return
    this.db
      .prepare('UPDATE task_runs SET chat_id = ?, status = ?, note = ?, cost_usd = ?, finished_at = ? WHERE id = ?')
      .run(
        change.chatId ?? r.chat_id,
        change.status ?? r.status,
        change.note ?? r.note,
        change.costUsd ?? r.cost_usd,
        change.finished ? Date.now() : r.finished_at,
        id
      )
  }

  runs(taskId: string, limit = 30): TaskRunInfo[] {
    return (this.db.prepare('SELECT * FROM task_runs WHERE task_id = ? ORDER BY started_at DESC LIMIT ?').all(taskId, limit) as unknown as RunRow[]).map(run)
  }

  /** Runs left "running" or "waiting" when the app quit can't continue: mark them stopped. */
  settleUnfinished(): void {
    this.db.prepare("UPDATE task_runs SET status = 'stopped', note = 'The app was quit during the run.', finished_at = started_at WHERE status IN ('running', 'waiting')").run()
  }
}
