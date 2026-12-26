import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatStore } from '../src/main/chatStore'
import { TaskRunner, type RunnerDeps, type TaskSession } from '../src/main/tasks/runner'
import { parseTask, TaskStore } from '../src/main/tasks/taskStore'
import type { AgentEvent } from '../src/shared/types'

let folder: string
let clock: Date
let tasks: TaskStore

beforeEach(() => {
  folder = realpathSync(mkdtempSync(join(tmpdir(), 'clippy-tasks-')))
  clock = new Date(2026, 9, 14, 10, 0)
  tasks = new TaskStore(new ChatStore(':memory:').database)
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

const policy = { allowWrites: false, allowShell: false, allowConnectorChanges: false }
const done = (turnId: string, ok = true): AgentEvent => ({
  kind: 'done', turnId, ok, stopped: false, durationMs: 1, numTurns: 1, inputTokens: 1, outputTokens: 1, costUsd: 0.01, errors: []
})

function runner(over: Partial<RunnerDeps> = {}, session?: TaskSession) {
  const started: string[] = []
  const events: AgentEvent[] = []
  let chats = 0
  const r = new TaskRunner({
    store: tasks,
    open: () => {
      let id: string | null = null
      return {
        session: session ?? { run: async (_t, _k, emit, turnId) => emit(done(turnId)) },
        recorder: {
          get chatId() { return id },
          userSent: (_turnId, _p, _m, _a, title) => { id = `chat-${++chats}`; started.push(title) }
        }
      }
    },
    apiKey: () => 'sk-ant-test',
    blocked: () => null,
    onEvent: (e) => events.push(e),
    onRun: () => {},
    onChange: () => {},
    now: () => clock,
    ...over
  })
  return { r, started, events }
}

describe('TaskStore', () => {
  it('checks tasks and schedules their first run', () => {
    expect(() => parseTask({ name: '', prompt: 'x', folder, cadence: { kind: 'daily', at: '09:00' } })).toThrow('name')
    expect(() => parseTask({ name: 'x', prompt: 'x', folder: 'relative', cadence: { kind: 'daily', at: '09:00' } })).toThrow('folder')
    const t = tasks.save(parseTask({ name: 'Summary', prompt: 'Summarise new files', folder, cadence: { kind: 'minutes', every: 5 }, policy: { allowWrites: true } }), clock)
    expect(t).toMatchObject({ name: 'Summary', cadenceText: 'Every 5 minutes', paused: false, nextRunAt: new Date(2026, 9, 14, 10, 5).getTime(), policy: { allowWrites: true, allowShell: false } })
  })

  it('resuming a paused task schedules from now, not a catch-up', () => {
    const t = tasks.save(parseTask({ name: 'S', prompt: 'p', folder, cadence: { kind: 'minutes', every: 5 } }), clock)
    tasks.setPaused(t.id, true, clock)
    tasks.setPaused(t.id, false, new Date(2026, 9, 14, 12, 2))
    expect(tasks.get(t.id)?.nextRunAt).toBe(new Date(2026, 9, 14, 12, 5).getTime())
  })
})

describe('TaskRunner', () => {
  it('runs a due task once, as a chat named after it, and records the run', async () => {
    const t = tasks.save(parseTask({ name: 'Summary', prompt: 'Summarise new files', folder, cadence: { kind: 'minutes', every: 5 } }), clock)
    const { r, started } = runner()
    r.tick()
    expect(started).toEqual([])
    clock = new Date(2026, 9, 14, 10, 5)
    r.tick()
    await vi.waitFor(() => expect(tasks.runs(t.id)[0]?.status).toBe('done'))
    expect(started[0]).toMatch(/^Summary · /)
    expect(tasks.runs(t.id)[0]).toMatchObject({ chatId: 'chat-1', costUsd: 0.01 })
    expect(tasks.get(t.id)?.nextRunAt).toBe(new Date(2026, 9, 14, 10, 10).getTime())
  })

  it('runs once after the Mac slept through several runs (catch-up), then keeps to the schedule', async () => {
    const t = tasks.save(parseTask({ name: 'S', prompt: 'p', folder, cadence: { kind: 'minutes', every: 5 } }), clock)
    const { r } = runner()
    clock = new Date(2026, 9, 14, 10, 21) // missed 10:05, 10:10, 10:15, 10:20
    r.tick()
    await vi.waitFor(() => expect(r.running).toBeNull())
    r.tick()
    expect(tasks.runs(t.id)).toHaveLength(1)
    expect(tasks.get(t.id)?.nextRunAt).toBe(new Date(2026, 9, 14, 10, 25).getTime())
  })

  it('runs one task at a time, and leaves paused tasks alone', async () => {
    const a = tasks.save(parseTask({ name: 'A', prompt: 'p', folder, cadence: { kind: 'minutes', every: 5 } }), clock)
    const b = tasks.save(parseTask({ name: 'B', prompt: 'p', folder, cadence: { kind: 'minutes', every: 5 } }), clock)
    const c = tasks.save(parseTask({ name: 'C', prompt: 'p', folder, cadence: { kind: 'minutes', every: 5 } }), clock)
    tasks.setPaused(c.id, true, clock)
    let release!: () => void
    const slow: TaskSession = { run: (_t, _k, emit, turnId) => new Promise((res) => (release = () => (emit(done(turnId)), res()))) }
    const { r } = runner({}, slow)
    clock = new Date(2026, 9, 14, 10, 6)
    r.tick()
    r.tick()
    expect(tasks.runs(a.id).length + tasks.runs(b.id).length).toBe(1)
    expect(() => r.runNow(b.id)).toThrow('Another task is running')
    release()
    await vi.waitFor(() => expect(r.running).toBeNull())
    r.tick()
    await vi.waitFor(() => expect(tasks.runs(a.id).length + tasks.runs(b.id).length).toBe(2))
    expect(tasks.runs(c.id)).toEqual([])
  })

  it('records why a run was skipped', () => {
    const t = tasks.save(parseTask({ name: 'S', prompt: 'p', folder, cadence: { kind: 'minutes', every: 5 } }), clock)
    runner({ blocked: () => 'Budget reached.' }).r.runNow(t.id)
    expect(tasks.runs(t.id)[0]).toMatchObject({ status: 'skipped', note: 'Budget reached.', chatId: null })
    clock = new Date(clock.getTime() + 60_000)
    runner({ apiKey: () => null }).r.runNow(t.id)
    expect(tasks.runs(t.id)[0]).toMatchObject({ status: 'skipped', note: 'No Anthropic API key is set.' })
  })

  it('shows a run as waiting while an approval is open', async () => {
    const t = tasks.save(parseTask({ name: 'S', prompt: 'p', folder, cadence: { kind: 'minutes', every: 5 } }), clock)
    let answer!: () => void
    const waiting: TaskSession = {
      run: (_t, _k, emit, turnId) =>
        new Promise((res) => {
          emit({ kind: 'approval-request', turnId, approvalId: 'a1', toolUseId: 'tu', name: 'Write', label: 'Write a.md', input: {} })
          answer = () => {
            emit({ kind: 'approval-resolved', turnId, approvalId: 'a1', toolUseId: 'tu', outcome: 'approved' })
            emit(done(turnId))
            res()
          }
        })
    }
    const { r, events } = runner({}, waiting)
    r.runNow(t.id)
    await vi.waitFor(() => expect(tasks.runs(t.id)[0]?.status).toBe('waiting'))
    expect(events.some((e) => e.kind === 'approval-request')).toBe(true)
    answer()
    await vi.waitFor(() => expect(tasks.runs(t.id)[0]?.status).toBe('done'))
  })
})
