// Runs scheduled tasks in the background (Stage 16): one at a time, each in
// its own agent session, saved as a new chat. Kept free of Electron (the
// session, key, budget and notifications are passed in) so the timing can be
// tested.

import { randomUUID } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { dueAction } from '@shared/schedule'
import { causeNote, causeSummary, mergeCause, SETTLE_MS, TRIGGER_GAP_MS, type TriggerCause } from '@shared/triggers'
import type { AgentEvent } from '@shared/types'
import type { StoredTask, TaskStore } from './taskStore'
import { runWorkflow, type StepRun, type WorkflowIO } from '../workflows/runner'
import type { WorkflowDef } from '@shared/workflows'

/** The parts of an agent session and chat recorder the runner uses. */
export interface TaskSession {
  run(text: string, apiKey: string, emit: (event: AgentEvent) => void, turnId: string): Promise<void>
  /** For a workflow's steps (Stage 35): the profile for the next message. */
  setProfile?(ref: string | null): void
  /** And the connectors the step allows (Stage 36). */
  setStepConnectors?(list: string[] | null): void
}

/** What a workflow task needs (Stage 35): the workflow and inputs, and the parts of a run that aren't messages. */
export type TaskWorkflowSetup =
  | ({ def: WorkflowDef; inputs: Record<string, string>; profileLabel: (ref: string | null) => { ref: string; name: string } | null } & Pick<WorkflowIO, 'review' | 'fileExists' | 'profile'>)
  | { error: string }

/** The agent's answer in a run: its text blocks (not helpers'), in order. */
export class AnswerCollector {
  private readonly blocks = new Map<string, string>()
  readonly helpers = new Set<string>()
  constructor(private readonly turnId: string) {}

  add(e: AgentEvent): void {
    if (e.turnId !== this.turnId) return
    if (e.kind === 'text-delta') this.blocks.set(e.blockKey, (this.blocks.get(e.blockKey) ?? '') + e.text)
    else if (e.kind === 'text' && !e.parent) this.blocks.set(e.blockKey, e.text)
    else if (e.kind === 'tool-call' && e.name === 'Agent') {
      const t = (e.input as { subagent_type?: unknown } | undefined)?.subagent_type
      if (typeof t === 'string') this.helpers.add(t)
    }
  }

  get text(): string {
    return [...this.blocks.values()].map((b) => b.trim()).filter(Boolean).join('\n\n')
  }
}
export interface TaskRecorder {
  readonly chatId: string | null
  userSent(turnId: string, prompt: string, modes: { plan: boolean; safe: boolean }, attachments: [], title: string, profile?: { ref: string; name: string } | null): void
}

export interface RunnerDeps {
  store: TaskStore
  /** A fresh session and recorder for a run of `task`, in its folder, with its profile (if it's still there). */
  open(task: StoredTask): { session: TaskSession; recorder: TaskRecorder; profile?: { ref: string; name: string } | null }
  apiKey(): string | null
  /** Why runs can't start now (for example, the budget is reached), or null. */
  blocked(): string | null
  /** Every event of a run, with its task and chat (to record, show, and notify). */
  onEvent(event: AgentEvent, task: StoredTask, chatId: string | null): void
  /** A run started (with its chat) or finished. */
  onRun(task: StoredTask, chatId: string | null, finished: boolean): void
  onChange(): void
  /** For a task that runs a workflow (Stage 35). */
  workflow?(task: StoredTask): TaskWorkflowSetup
  now?: () => Date
}

export class TaskRunner {
  private current: { taskId: string; wrote: Set<string>; held: Set<string>; heldFolder: string } | null = null
  /** Triggered runs waiting: what started them, and when they may start (settled). */
  private readonly pending = new Map<string, { cause: TriggerCause | null; readyAt: number; manual: boolean }>()
  /** When each task's last triggered run started (at most one a minute). */
  private readonly lastTriggered = new Map<string, number>()
  private wake: ReturnType<typeof setTimeout> | null = null

  constructor(private readonly deps: RunnerDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date()
  }

  get running(): string | null {
    return this.current?.taskId ?? null
  }

  /** Triggered runs waiting to start, by task (for the UI). */
  get waiting(): string[] {
    return [...this.pending.keys()]
  }

  /**
   * A trigger fired for a task (Stage 22). The run starts once things have
   * settled, nothing else is running, and a minute has passed since the
   * task's last triggered run; files that arrive meanwhile join it.
   */
  trigger(taskId: string, cause: TriggerCause, settleMs = SETTLE_MS): void {
    const task = this.deps.store.get(taskId)
    if (!task || task.paused) return
    const prev = this.pending.get(taskId)
    this.pending.set(taskId, { cause: mergeCause(prev?.cause ?? null, cause), readyAt: this.now().getTime() + settleMs, manual: prev?.manual ?? false })
    this.scheduleWake()
    if (!prev) this.deps.onChange()
  }

  /**
   * Run a task as soon as nothing else is running (Refresh on the Today page),
   * without changing its schedule. A run already waiting or going is enough.
   */
  queueRun(taskId: string): void {
    const task = this.deps.store.get(taskId)
    if (!task) throw new Error('That task doesn\u2019t exist.')
    if (this.current?.taskId === taskId) return
    const prev = this.pending.get(taskId)
    this.pending.set(taskId, { cause: prev?.cause ?? null, readyAt: prev?.readyAt ?? this.now().getTime(), manual: true })
    if (!this.current) this.tick()
    else this.scheduleWake()
    this.deps.onChange()
  }

  /**
   * A file appeared or changed for a task watching a folder. While the task's
   * own run is going, changes are held, and the files it wrote itself are
   * dropped when it finishes (so it doesn't start itself again).
   */
  fileChanged(taskId: string, folder: string, path: string): void {
    if (this.current?.taskId === taskId) {
      this.current.held.add(path)
      this.current.heldFolder = folder
      return
    }
    this.trigger(taskId, { kind: 'files', folder, files: [path] })
  }

  private scheduleWake(): void {
    if (this.wake) clearTimeout(this.wake)
    this.wake = null
    if (!this.pending.size) return
    const now = this.now().getTime()
    let at = Infinity
    for (const [id, p] of this.pending) at = Math.min(at, p.manual ? p.readyAt : Math.max(p.readyAt, (this.lastTriggered.get(id) ?? -Infinity) + TRIGGER_GAP_MS))
    this.wake = setTimeout(() => this.tick(), Math.max(0, at - now) + 50)
  }

  /** Start the first task that's due (one at a time). Missed runs become one run, now. */
  tick(): void {
    if (this.current) return
    const now = this.now()
    for (const [id, p] of this.pending) {
      if (now.getTime() < p.readyAt) continue
      if (!p.manual && now.getTime() < (this.lastTriggered.get(id) ?? -Infinity) + TRIGGER_GAP_MS) continue
      this.pending.delete(id)
      const task = this.deps.store.get(id)
      if (!task || (task.paused && !p.manual)) continue
      if (p.cause) this.lastTriggered.set(id, now.getTime())
      void this.start(task, p.cause)
      this.scheduleWake()
      return
    }
    this.scheduleWake()
    for (const task of this.deps.store.list()) {
      if (task.paused || task.nextRunAt === null) continue
      const action = dueAction(task.cadence, new Date(task.nextRunAt), now, new Date(task.createdAt))
      if (!action.run) continue
      this.deps.store.setNextRun(task.id, action.next.getTime())
      void this.start(task)
      return
    }
  }

  /** Run a task now, without changing its schedule. */
  runNow(taskId: string): void {
    if (this.current) throw new Error('Another task is running. Try again when it finishes.')
    const task = this.deps.store.get(taskId)
    if (!task) throw new Error('That task doesn’t exist.')
    void this.start(task)
  }

  private skip(task: StoredTask, why: string, cause: TriggerCause | null): void {
    this.deps.store.startRun(task.id, 'skipped', why, this.now().getTime(), cause ? causeSummary(cause) : null)
    this.deps.onChange()
  }

  private async start(task: StoredTask, cause: TriggerCause | null = null): Promise<void> {
    let folderOk = false
    try {
      folderOk = existsSync(task.folder) && statSync(task.folder).isDirectory()
    } catch {
      folderOk = false
    }
    if (!folderOk) return this.skip(task, `Its folder isn’t there any more (${task.folder}).`, cause)
    const key = this.deps.apiKey()
    if (!key) return this.skip(task, 'No Anthropic API key is set.', cause)
    const blocked = this.deps.blocked()
    if (blocked) return this.skip(task, blocked, cause)

    this.current = { taskId: task.id, wrote: new Set(), held: new Set(), heldFolder: '' }
    const runId = this.deps.store.startRun(task.id, 'running', '', this.now().getTime(), cause ? causeSummary(cause) : null)
    let chatId: string | null = null
    let title = task.name
    let outcome = 'stopped' as 'done' | 'error' | 'stopped'
    // A triggered run's message says what started it, so the agent and you can see it.
    const prompt = cause ? `${causeNote(cause)}\n\n${task.prompt}` : task.prompt
    try {
      const { session, recorder, profile } = this.deps.open(task)
      const turnId = randomUUID()
      const stamp = this.now().toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
      title = `${task.name} · ${stamp}`
      if (task.workflow) {
        const setup = this.deps.workflow?.(task) ?? { error: 'Workflows aren\u2019t available here.' }
        if ('error' in setup) throw new Error(setup.error)
        let total = 0
        let firstTurn = true
        const send = async (text: string, profileRef: string | null, _index: number, connectors: string[] | null): Promise<StepRun> => {
          const tid = firstTurn ? turnId : randomUUID()
          // A triggered run's first step says what started it.
          const message = firstTurn && cause ? `${causeNote(cause)}\n\n${text}` : text
          session.setProfile?.(profileRef)
          session.setStepConnectors?.(connectors)
          recorder.userSent(tid, message, { plan: false, safe: false }, [], title, setup.profileLabel(profileRef))
          if (firstTurn) {
            chatId = recorder.chatId
            this.deps.store.updateRun(runId, { chatId: chatId ?? undefined })
            this.deps.onRun(task, chatId, false)
            this.deps.onChange()
          }
          firstTurn = false
          const answer = new AnswerCollector(tid)
          let done: Extract<AgentEvent, { kind: 'done' }> | null = null
          lastTurn = tid
          await session.run(message, key, (event) => {
            answer.add(event)
            if (event.kind === 'approval-request') this.deps.store.updateRun(runId, { status: 'waiting' })
            else if (event.kind === 'approval-resolved') this.deps.store.updateRun(runId, { status: 'running' })
            else if (event.kind === 'file-changed') this.current?.wrote.add(event.path)
            else if (event.kind === 'done') {
              done = event
              total += event.costUsd
              this.deps.store.updateRun(runId, { costUsd: total })
            }
            this.deps.onEvent(event, task, chatId)
            if (event.kind === 'approval-request' || event.kind === 'approval-resolved' || event.kind === 'done') this.deps.onChange()
          }, tid)
          const d = done as Extract<AgentEvent, { kind: 'done' }> | null
          return { ok: Boolean(d?.ok), stopped: d ? d.stopped : true, answer: answer.text, helpersUsed: [...answer.helpers] }
        }
        let lastTurn = turnId
        const res = await runWorkflow(setup.def, setup.inputs, {
          send,
          review: setup.review,
          fileExists: setup.fileExists,
          profile: setup.profile,
          note: (_index, text, outcome) => this.deps.onEvent({ kind: 'workflow-note', turnId: lastTurn, text, outcome }, task, chatId)
        })
        outcome = res.status === 'done' ? 'done' : res.status === 'stopped' ? 'stopped' : 'error'
        this.deps.store.updateRun(runId, { status: res.status === 'stopped' ? 'stopped' : res.status, note: res.note.slice(0, 500), costUsd: total, finished: true })
        return
      }
      recorder.userSent(turnId, prompt, { plan: false, safe: false }, [], title, profile ?? null)
      chatId = recorder.chatId
      this.deps.store.updateRun(runId, { chatId: chatId ?? undefined })
      this.deps.onRun(task, chatId, false)
      this.deps.onChange()
      let finished = false
      await session.run(prompt, key, (event) => {
        if (event.kind === 'file-changed') this.current?.wrote.add(event.path)
        if (event.kind === 'approval-request') this.deps.store.updateRun(runId, { status: 'waiting' })
        else if (event.kind === 'approval-resolved') this.deps.store.updateRun(runId, { status: 'running' })
        else if (event.kind === 'done') {
          finished = true
          outcome = event.stopped ? 'stopped' : event.ok ? 'done' : 'error'
          if (task.widget && event.output !== undefined && event.ok) this.deps.store.setRunResult(runId, event.output)
          this.deps.store.updateRun(runId, {
            status: event.stopped ? 'stopped' : event.ok ? 'done' : 'error',
            note: event.errors.join(' ').slice(0, 500),
            costUsd: event.costUsd,
            finished: true
          })
        }
        this.deps.onEvent(event, task, chatId)
        if (event.kind === 'approval-request' || event.kind === 'approval-resolved' || event.kind === 'done') this.deps.onChange()
      }, turnId)
      if (!finished) this.deps.store.updateRun(runId, { status: 'stopped', finished: true })
    } catch (err) {
      outcome = 'error'
      this.deps.store.updateRun(runId, { status: 'error', note: (err as Error).message.slice(0, 500), finished: true })
    } finally {
      const own = this.current
      this.current = null
      // Changes from outside during the run start the next one; the run's own files don't.
      const others = own ? [...own.held].filter((p) => !own.wrote.has(p)) : []
      if (own && others.length) this.trigger(task.id, { kind: 'files', folder: own.heldFolder, files: others })
      // Tasks that run after this one.
      for (const next of this.deps.store.list()) {
        const t = next.trigger
        if (t?.kind !== 'after-task' || t.taskId !== task.id || next.id === task.id) continue
        if (outcome === 'stopped' || (t.onlyIfOk && outcome !== 'done')) continue
        this.trigger(next.id, { kind: 'after-task', taskName: task.name, status: outcome === 'done' ? 'finished' : 'finished with an error', chatTitle: chatId ? title : null }, 0)
      }
      this.deps.onRun(task, chatId, true)
      this.deps.onChange()
      // Another task may have come due meanwhile; queued and triggered runs go next.
      setTimeout(() => this.tick(), 1000)
      this.scheduleWake()
    }
  }
}
