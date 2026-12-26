// Proactive help (Stage 33): checks each watcher (a task started by new email,
// upcoming events or new items from a connector) every few minutes, and when
// something new comes in either suggests what to do (in For you) or runs the
// task, within a daily limit and outside quiet hours. Kept free of Electron
// (everything it reaches is passed in) so it can be tested.

import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import {
  dayKey,
  inQuietHours,
  itemsFromToolResult,
  newItems,
  parseTriage,
  senderMatches,
  type ProactiveSettings,
  type Suggestion,
  type SuggestionStatus,
  type Triage
} from '@shared/proactive'
import { causeNote, isWatch, type TriggerCause, type WatchItem, type WatchTrigger } from '@shared/triggers'
import type { TaskRunStatus } from '@shared/types'
import type { MailClient } from '../mail/providers'
import type { StoredTask } from '../tasks/taskStore'

/** How often watchers are looked at (each checks only when its own interval has passed). */
export const TICK_MS = 60_000

interface WatchState {
  /** The watcher's settings when it last checked: a change starts it afresh. */
  key: string
  seen: string[]
  lastCheckAt: number
  lastError: string | null
}

interface StateFile {
  watchers: Record<string, WatchState>
  day: string
  count: number
}

export interface WatcherInfo {
  lastCheckAt: number | null
  lastError: string | null
}

export interface ProactiveDeps {
  statePath: string
  suggestionsPath: string
  tasks(): StoredTask[]
  settings(): ProactiveSettings
  /** The connected mail account, or null. */
  mail(): MailClient | null
  /** Why email can't be watched now (the team turned it off), or null. */
  emailBlocked(): string | null
  /** Run a connector tool that only reads, returning its text. */
  callConnector(id: string, tool: string, args: Record<string, unknown>): Promise<string>
  /** Why watcher runs can't happen now (no key, budget reached), or null. */
  blocked(): string | null
  /** Ask the small model what to suggest (it records its own cost). */
  triage(task: StoredTask, cause: TriggerCause): Promise<{ output: unknown; costUsd: number; error: string | null }>
  /** Start the task's run (with the usual unattended rules). */
  run(taskId: string, cause: TriggerCause): void
  /** A line in the task's history. */
  record(taskId: string, status: TaskRunStatus, note: string, cause: TriggerCause | null, costUsd?: number): void
  notify(s: Suggestion): void
  onChange(): void
  now?: () => Date
}

function readJson<T>(path: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T
  } catch {
    return fallback
  }
}

function writeJson(path: string, data: unknown): void {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.tmp`
  writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 })
  renameSync(tmp, path)
}

/** The parts of a watcher that decide what counts as seen (not how often, or what it does). */
function watchKey(t: WatchTrigger): string {
  const { everyMinutes: _e, then: _t, ...rest } = t
  return JSON.stringify(rest)
}

export class ProactiveWatchers {
  private timer: ReturnType<typeof setInterval> | null = null
  private checking = false

  constructor(private readonly deps: ProactiveDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date()
  }

  private state(): StateFile {
    const s = readJson<Partial<StateFile>>(this.deps.statePath, {})
    return { watchers: s.watchers && typeof s.watchers === 'object' ? s.watchers : {}, day: typeof s.day === 'string' ? s.day : '', count: typeof s.count === 'number' ? s.count : 0 }
  }

  private save(s: StateFile): void {
    writeJson(this.deps.statePath, s)
  }

  start(): void {
    this.timer ??= setInterval(() => void this.tick(), TICK_MS)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  /** Watchers: the tasks with a watch trigger. */
  private watchers(): (StoredTask & { trigger: WatchTrigger })[] {
    return this.deps.tasks().filter((t): t is StoredTask & { trigger: WatchTrigger } => isWatch(t.trigger))
  }

  info(): Record<string, WatcherInfo> {
    const s = this.state()
    return Object.fromEntries(this.watchers().map((t) => [t.id, { lastCheckAt: s.watchers[t.id]?.lastCheckAt ?? null, lastError: s.watchers[t.id]?.lastError ?? null }]))
  }

  /** Check every watcher that's due. Nothing at all happens in quiet hours. */
  async tick(): Promise<void> {
    if (this.checking || inQuietHours(this.deps.settings(), this.now())) return
    this.checking = true
    try {
      for (const task of this.watchers()) {
        if (task.paused) continue
        const last = this.state().watchers[task.id]?.lastCheckAt ?? 0
        if (this.now().getTime() - last < task.trigger.everyMinutes * 60_000) continue
        await this.check(task)
      }
      // Forget watchers whose tasks were deleted.
      const s = this.state()
      const ids = new Set(this.watchers().map((t) => t.id))
      const gone = Object.keys(s.watchers).filter((id) => !ids.has(id))
      if (gone.length) {
        for (const id of gone) delete s.watchers[id]
        this.save(s)
      }
    } finally {
      this.checking = false
    }
  }

  /** Check one watcher now ("Check now"), whatever its interval. */
  async checkNow(taskId: string): Promise<void> {
    const task = this.watchers().find((t) => t.id === taskId)
    if (!task) throw new Error('That task isn’t a watcher.')
    if (this.checking) throw new Error('Watchers are being checked. Try again in a moment.')
    this.checking = true
    try {
      await this.check(task)
    } finally {
      this.checking = false
    }
  }

  private async items(t: WatchTrigger): Promise<{ items: WatchItem[]; source: string }> {
    if (t.kind === 'email' || t.kind === 'calendar') {
      const blocked = this.deps.emailBlocked()
      if (blocked) throw new Error(blocked)
      const mail = this.deps.mail()
      if (!mail) throw new Error('No email account is connected (Connectors → Email and calendars).')
      if (t.kind === 'email') {
        const found = await mail.search(t.words, 25)
        return {
          source: 'new email',
          items: found.filter((m) => senderMatches(m.from, t.from)).map((m) => ({ id: `m:${m.id}`, title: `${m.from}: ${m.subject}`, detail: m.snippet }))
        }
      }
      const from = this.now()
      const to = new Date(from.getTime() + t.withinHours * 3600_000)
      const events = await mail.events(from.toISOString(), to.toISOString(), '', 25)
      return {
        source: 'upcoming calendar events',
        items: events.map((e) => ({
          // A moved event counts as new again.
          id: `e:${e.id}@${e.start}`,
          title: `${e.title} (${e.start} to ${e.end})`,
          detail: [e.location && `Where: ${e.location}`, e.organizer && `Organizer: ${e.organizer}`, e.attendees.length ? `With: ${e.attendees.slice(0, 20).join(', ')}` : '']
            .filter(Boolean)
            .join('. ')
        }))
      }
    }
    const text = await this.deps.callConnector(t.connectorId, t.tool, t.args)
    return { source: `${t.connectorId}: ${t.tool.replace(/[_-]+/g, ' ')}`, items: itemsFromToolResult(text) }
  }

  private async check(task: StoredTask & { trigger: WatchTrigger }): Promise<void> {
    const key = watchKey(task.trigger)
    let found: { items: WatchItem[]; source: string }
    try {
      found = await this.items(task.trigger)
    } catch (err) {
      const s = this.state()
      const prev = s.watchers[task.id]
      s.watchers[task.id] = { key: prev?.key ?? '', seen: prev?.seen ?? [], lastCheckAt: this.now().getTime(), lastError: (err as Error).message.slice(0, 500) }
      this.save(s)
      this.deps.onChange()
      return
    }
    const s = this.state()
    const prev = s.watchers[task.id]
    // A new or changed watcher starts from what's there now: only what comes after counts.
    if (!prev || prev.key !== key) {
      s.watchers[task.id] = { key, seen: found.items.map((i) => i.id).slice(-1000), lastCheckAt: this.now().getTime(), lastError: null }
      this.save(s)
      this.deps.onChange()
      return
    }
    const { fresh, seen } = newItems(found.items, prev.seen)
    s.watchers[task.id] = { key, seen, lastCheckAt: this.now().getTime(), lastError: null }
    this.save(s)
    if (fresh.length) await this.fire(task, { kind: 'items', source: found.source, items: fresh })
    this.deps.onChange()
  }

  /** Something new came in: within the limits, suggest or run. */
  private async fire(task: StoredTask & { trigger: WatchTrigger }, cause: TriggerCause): Promise<void> {
    const s = this.state()
    const today = dayKey(this.now())
    if (s.day !== today) {
      s.day = today
      s.count = 0
    }
    const limit = this.deps.settings().dailyLimit
    if (s.count >= limit) {
      this.deps.record(task.id, 'skipped', `The daily limit for watchers (${limit}) is reached; this was left for you to look at.`, cause)
      return
    }
    const blocked = this.deps.blocked()
    if (blocked) {
      this.deps.record(task.id, 'skipped', blocked, cause)
      return
    }
    s.count++
    this.save(s)
    if (task.trigger.then === 'run') {
      this.deps.run(task.id, cause)
      return
    }
    const r = await this.deps.triage(task, cause)
    const t: Triage | null = r.error ? null : parseTriage(r.output)
    if (!t) {
      this.deps.record(task.id, 'error', r.error ?? 'The suggestion couldn’t be read.', cause, r.costUsd)
      return
    }
    if (!t.suggest) {
      this.deps.record(task.id, 'done', 'Looked at it: nothing to suggest.', cause, r.costUsd)
      return
    }
    const suggestion: Suggestion = {
      id: randomUUID(),
      taskId: task.id,
      taskName: task.name,
      folder: task.folder,
      title: t.title,
      why: t.why,
      prompt: t.prompt,
      cause,
      createdAt: this.now().getTime(),
      status: 'new',
      chatId: null
    }
    new SuggestionStore(this.deps.suggestionsPath).add(suggestion)
    this.deps.record(task.id, 'done', `Suggested: ${t.title}`, cause, r.costUsd)
    this.deps.notify(suggestion)
  }

  /** Runs and checks used today, and the limit. */
  usedToday(): { used: number; limit: number } {
    const s = this.state()
    return { used: s.day === dayKey(this.now()) ? s.count : 0, limit: this.deps.settings().dailyLimit }
  }
}

/** The For you list: suggestions, newest first (the last 200 are kept). */
export class SuggestionStore {
  constructor(private readonly path: string) {}

  list(): Suggestion[] {
    const raw = readJson<{ suggestions?: Suggestion[] }>(this.path, {})
    return Array.isArray(raw.suggestions) ? raw.suggestions.filter((s) => s && typeof s.id === 'string') : []
  }

  add(s: Suggestion): void {
    writeJson(this.path, { suggestions: [s, ...this.list()].slice(0, 200) })
  }

  get(id: string): Suggestion | null {
    return this.list().find((s) => s.id === id) ?? null
  }

  setStatus(id: string, status: SuggestionStatus, chatId: string | null = null): void {
    const list = this.list()
    const s = list.find((x) => x.id === id)
    if (!s) throw new Error('That suggestion isn’t there any more.')
    s.status = status
    if (chatId) s.chatId = chatId
    writeJson(this.path, { suggestions: list })
  }

  /** Remove the suggestions of a deleted watcher. */
  removeFor(taskId: string): void {
    writeJson(this.path, { suggestions: this.list().filter((s) => s.taskId !== taskId) })
  }
}

/** The cause as the agent sees it (for the suggestion's chat and the triage). */
export function causeText(cause: TriggerCause): string {
  return causeNote(cause)
}
