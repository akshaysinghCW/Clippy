import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ChatStore } from '../src/main/chatStore'
import { TaskRunner, type RunnerDeps, type TaskSession } from '../src/main/tasks/runner'
import { parseTask, TaskStore } from '../src/main/tasks/taskStore'
import { TriggerWatcher } from '../src/main/tasks/triggerWatcher'
import {
  causeNote,
  describeTrigger,
  fileCounts,
  makesLoop,
  MAX_LISTED_FILES,
  parseTrigger,
  patternTest,
  splitPatterns,
  TRIGGER_GAP_MS
} from '../src/shared/triggers'
import type { AgentEvent } from '../src/shared/types'

let folder: string
let clock: Date
let tasks: TaskStore

beforeEach(() => {
  folder = realpathSync(mkdtempSync(join(tmpdir(), 'clippy-triggers-')))
  clock = new Date(2026, 9, 14, 10, 0)
  tasks = new TaskStore(new ChatStore(':memory:').database)
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

const policy = { allowWrites: true, allowShell: false, allowConnectorChanges: false }
const done = (turnId: string, ok = true): AgentEvent => ({
  kind: 'done', turnId, ok, stopped: false, durationMs: 1, numTurns: 1, inputTokens: 1, outputTokens: 1, costUsd: 0.01, errors: ok ? [] : ['x']
})
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

function runner(session?: (prompt: string, emit: (e: AgentEvent) => void, turnId: string) => Promise<void> | void, over: Partial<RunnerDeps> = {}) {
  const prompts: { task: string; prompt: string }[] = []
  let chats = 0
  const r = new TaskRunner({
    store: tasks,
    open: (task) => {
      let id: string | null = null
      const s: TaskSession = { run: async (text, _k, emit, turnId) => { await (session ?? ((_p, e, t) => e(done(t))))(text, emit, turnId) } }
      return {
        session: s,
        recorder: {
          get chatId() { return id },
          userSent: (_turnId, p) => { id = `chat-${++chats}`; prompts.push({ task: task.name, prompt: p }) }
        }
      }
    },
    apiKey: () => 'k',
    blocked: () => null,
    onEvent: () => {},
    onRun: () => {},
    onChange: () => {},
    now: () => clock,
    ...over
  })
  return { r, prompts }
}

const advance = (ms: number) => (clock = new Date(clock.getTime() + ms))
const settle = async () => { await wait(0); await wait(0) }

describe('trigger definitions', () => {
  it('check triggers and patterns', () => {
    expect(parseTrigger(null)).toBeNull()
    expect(parseTrigger({ kind: 'files', folder: './Inbox/', patterns: [' *.pdf ', '*.pdf'] })).toEqual({ kind: 'files', folder: 'Inbox', patterns: ['*.pdf'] })
    expect(() => parseTrigger({ kind: 'files', folder: '../elsewhere', patterns: [] })).toThrow(/inside/)
    expect(() => parseTrigger({ kind: 'files', folder: '', patterns: ['a/b'] })).toThrow(/no folders/)
    expect(() => parseTrigger({ kind: 'after-task', taskId: 'x' })).toThrow(/task/)
    expect(() => parseTrigger({ kind: 'cron' })).toThrow(/starts/)
    expect(splitPatterns('*.pdf, *.docx,,*.pdf')).toEqual(['*.pdf', '*.docx'])
    expect(patternTest('report-*.csv')('Report-May.CSV')).toBe(true)
    expect(patternTest('*.pdf')('a.pdf.txt')).toBe(false)
    expect(patternTest('a+b(1).txt')('a+b(1).txt')).toBe(true)
  })

  it('ignore hidden files, partial downloads and unmatched names', () => {
    expect(fileCounts('Inbox/a.pdf', ['*.pdf'])).toBe(true)
    expect(fileCounts('Inbox/a.txt', ['*.pdf'])).toBe(false)
    expect(fileCounts('.DS_Store', [])).toBe(false)
    expect(fileCounts('.git/index', [])).toBe(false)
    expect(fileCounts('a.pdf.crdownload', [])).toBe(false)
    expect(fileCounts('notes.md', [])).toBe(true)
  })

  it('describe triggers and causes', () => {
    expect(describeTrigger({ kind: 'files', folder: 'Inbox', patterns: ['*.pdf'] }, () => null)).toBe('When files matching *.pdf appear or change in Inbox')
    expect(describeTrigger({ kind: 'after-task', taskId: 'x', onlyIfOk: true }, () => 'Fetch')).toBe('After “Fetch” finishes without an error')
    const many = Array.from({ length: MAX_LISTED_FILES + 5 }, (_, i) => `Inbox/${i}.pdf`)
    const note = causeNote({ kind: 'files', folder: 'Inbox', files: many })
    expect(note).toContain(`${many.length} files appeared or changed in Inbox`)
    expect(note).toContain('- Inbox/0.pdf')
    expect(note).toContain('…and 5 more')
  })

  it('find loops of tasks starting each other', () => {
    const t = new Map([
      ['a', { kind: 'after-task' as const, taskId: 'b', onlyIfOk: true }],
      ['b', { kind: 'after-task' as const, taskId: 'c', onlyIfOk: true }],
      ['c', null]
    ])
    expect(makesLoop('c', 'a', t)).toBe(true)
    expect(makesLoop('d', 'a', t)).toBe(false)
  })
})

describe('triggered runs', () => {
  const filesTask = () =>
    tasks.save(parseTask({ name: 'Summarise PDFs', prompt: 'Summarise each into Inbox/summaries.', folder, policy, trigger: { kind: 'files', folder: 'Inbox', patterns: ['*.pdf'] } }), clock)

  it('have no schedule, and say which files started them in the run’s first message', async () => {
    const t = filesTask()
    expect(t).toMatchObject({ nextRunAt: null, triggerText: 'When files matching *.pdf appear or change in Inbox' })
    const { r, prompts } = runner()
    r.tick()
    expect(prompts).toEqual([])
    r.fileChanged(t.id, 'Inbox', 'Inbox/a.pdf')
    r.tick()
    expect(prompts).toEqual([]) // still settling
    advance(3500)
    r.tick()
    await settle()
    expect(prompts).toHaveLength(1)
    expect(prompts[0]!.prompt).toMatch(/^This run was started because a file appeared or changed in Inbox[\s\S]*- Inbox\/a\.pdf\n\nSummarise each/)
    expect(tasks.runs(t.id)[0]).toMatchObject({ status: 'done', cause: 'Inbox/a.pdf in Inbox' })
  })

  it('start at most once a minute, with every file that arrived listed', async () => {
    const t = filesTask()
    const { r, prompts } = runner()
    r.fileChanged(t.id, 'Inbox', 'Inbox/1.pdf')
    advance(3500)
    r.tick()
    await settle()
    for (let i = 2; i <= 50; i++) r.fileChanged(t.id, 'Inbox', `Inbox/${i}.pdf`)
    advance(5000)
    r.tick()
    await settle()
    expect(prompts).toHaveLength(1)
    advance(TRIGGER_GAP_MS)
    r.tick()
    await settle()
    expect(prompts).toHaveLength(2)
    expect(prompts[1]!.prompt).toContain('49 files appeared or changed')
    expect(prompts[1]!.prompt).toContain('- Inbox/50.pdf')
  })

  it('don’t start again from the files their own run wrote, but do from others that arrived meanwhile', async () => {
    const t = filesTask()
    let r!: TaskRunner
    const made = runner(async (_p, emit, turnId) => {
      r.fileChanged(t.id, 'Inbox', 'Inbox/summaries/a.pdf')
      emit({ kind: 'file-changed', turnId, path: 'Inbox/summaries/a.pdf', created: true })
      r.fileChanged(t.id, 'Inbox', 'Inbox/b.pdf')
      emit(done(turnId))
    })
    r = made.r
    r.fileChanged(t.id, 'Inbox', 'Inbox/a.pdf')
    advance(3500)
    r.tick()
    await settle()
    advance(TRIGGER_GAP_MS + 5000)
    r.tick()
    await settle()
    expect(made.prompts).toHaveLength(2)
    expect(made.prompts[1]!.prompt).toContain('- Inbox/b.pdf')
    expect(made.prompts[1]!.prompt).not.toContain('- Inbox/summaries/a.pdf')
  })

  it('chain: a task runs after another finishes (only if it went well, when asked)', async () => {
    const first = tasks.save(parseTask({ name: 'Fetch', prompt: 'Fetch', folder, cadence: { kind: 'daily', at: '09:00' }, policy }), clock)
    const second = tasks.save(parseTask({ name: 'Report', prompt: 'Write the report', folder, policy, trigger: { kind: 'after-task', taskId: first.id, onlyIfOk: true } }), clock)
    expect(second.triggerText).toBe('After “Fetch” finishes without an error')
    let ok = true
    const { r, prompts } = runner((_p, emit, turnId) => emit(done(turnId, ok)))
    r.runNow(first.id)
    await settle()
    advance(100)
    r.tick()
    await settle()
    expect(prompts.map((p) => p.task)).toEqual(['Fetch', 'Report'])
    expect(prompts[1]!.prompt).toMatch(/^This run was started because the task “Fetch” finished \(finished\); its result is in the chat “Fetch · /)
    ok = false
    advance(TRIGGER_GAP_MS)
    r.runNow(first.id)
    await settle()
    advance(100)
    r.tick()
    await settle()
    expect(prompts.map((p) => p.task)).toEqual(['Fetch', 'Report', 'Fetch'])
  })

  it('a paused task isn’t started by its trigger', async () => {
    const t = filesTask()
    tasks.setPaused(t.id, true)
    const { r, prompts } = runner()
    r.fileChanged(t.id, 'Inbox', 'Inbox/a.pdf')
    advance(5000)
    r.tick()
    await settle()
    expect(prompts).toEqual([])
    expect(tasks.get(t.id)!.nextRunAt).toBeNull()
  })
})

describe('watching folders', () => {
  it('reports matching files that appear or change, relative to the task’s folder', async () => {
    mkdirSync(join(folder, 'Inbox', 'sub'), { recursive: true })
    const t = tasks.save(parseTask({ name: 'W', prompt: 'p', folder, policy, trigger: { kind: 'files', folder: 'Inbox', patterns: ['*.pdf'] } }), clock)
    const seen: string[] = []
    const w = new TriggerWatcher({ onFile: (id, f, p) => id === t.id && f === 'Inbox' && seen.push(p) })
    w.update(tasks.list())
    expect(w.watched).toEqual([t.id])
    await wait(200)
    writeFileSync(join(folder, 'Inbox', 'a.pdf'), 'x')
    writeFileSync(join(folder, 'Inbox', 'sub', 'b.PDF'), 'y')
    writeFileSync(join(folder, 'Inbox', 'c.txt'), 'z')
    writeFileSync(join(folder, 'Inbox', '.hidden.pdf'), 'z')
    writeFileSync(join(folder, 'outside.pdf'), 'z')
    await wait(1500)
    expect([...new Set(seen)].sort()).toEqual(['Inbox/a.pdf', 'Inbox/sub/b.PDF'])
    // Pausing stops watching.
    tasks.setPaused(t.id, true)
    w.update(tasks.list())
    expect(w.watched).toEqual([])
    w.close()
  })
})
