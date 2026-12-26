import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ChatStore } from '../src/main/chatStore'
import { TaskRunner } from '../src/main/tasks/runner'
import { parseTask, TaskStore } from '../src/main/tasks/taskStore'
import {
  followUpPrompt,
  pageItems,
  parseLayout,
  parseTemplate,
  parseWidgetResult,
  trend,
  widgetSchema
} from '../src/shared/widgets'
import type { AgentEvent } from '../src/shared/types'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'

describe('widget answers', () => {
  it('have a schema for each kind', () => {
    for (const k of ['number', 'list', 'table', 'chart'] as const) expect(widgetSchema(k)).toMatchObject({ type: 'object', required: expect.any(Array) })
  })

  it('are checked and trimmed', () => {
    expect(parseWidgetResult('number', { value: '12', label: 'Files added' })).toEqual({ result: { kind: 'number', value: 12, label: 'Files added', unit: '', note: '' } })
    expect(parseWidgetResult('number', { label: 'x' })).toEqual({ error: 'The answer has no number.' })
    expect(parseWidgetResult('list', { items: [{ title: 'Why is X?', detail: 'notes/a.md' }, { title: '' }, 'Plain'] })).toEqual({
      result: { kind: 'list', items: [{ title: 'Why is X?', detail: 'notes/a.md' }, { title: 'Plain', detail: '' }] }
    })
    expect(parseWidgetResult('table', { columns: ['Name', 'Size'], rows: [['a', 3, 'extra'], ['b'], 'bad'] })).toEqual({
      result: { kind: 'table', columns: ['Name', 'Size'], rows: [['a', 3], ['b', '']] }
    })
    expect(parseWidgetResult('chart', { type: 'bar', x: 'day', series: [{ key: 'n' }], data: [{ day: 'Mon', n: 2 }] })).toMatchObject({ result: { kind: 'chart' } })
    expect(parseWidgetResult('chart', { type: 'pie', x: 'd', series: [], data: [] })).toHaveProperty('error')
    expect(parseWidgetResult('list', null)).toHaveProperty('error')
  })

  it('show how a number changed', () => {
    expect(trend(12, 10)).toEqual({ direction: 'up', text: '+20%' })
    expect(trend(5, 10)).toEqual({ direction: 'down', text: '−50%' })
    expect(trend(3, 0)).toEqual({ direction: 'up', text: '+3' })
    expect(trend(4, 4)).toEqual({ direction: 'flat', text: 'no change' })
    expect(trend(4, null)).toBeNull()
  })

  it('start follow-up chats about an item', () => {
    expect(followUpPrompt('Open questions', 'Why is the build slow?', 'notes/build.md')).toBe(
      'From the Today widget “Open questions”: Why is the build slow? (notes/build.md)\n\nTell me more about this.'
    )
  })
})

describe('the page layout', () => {
  it('keeps the saved order, adds new widget tasks, and drops ones that are gone', () => {
    const layout = parseLayout([{ key: `task:${B}`, wide: true }, { key: 'builtin:spend-by-day' }, { key: 'task:gone' }, { key: 'builtin:nope' }, { key: `task:${B}` }])
    expect(layout).toEqual([{ key: `task:${B}`, wide: true }, { key: 'builtin:spend-by-day', wide: false }])
    expect(pageItems(layout, [A, B])).toEqual([{ key: `task:${B}`, wide: true }, { key: 'builtin:spend-by-day', wide: false }, { key: `task:${A}`, wide: false }])
    expect(pageItems(layout, [A])).toEqual([{ key: 'builtin:spend-by-day', wide: false }, { key: `task:${A}`, wide: false }])
  })

  it('templates need a name and usable widgets', () => {
    const t = parseTemplate({ name: 'Morning', widgets: [{ name: 'Qs', kind: 'list', prompt: 'List questions', cadence: { kind: 'daily', at: '08:00' } }], builtins: [{ id: 'spend-by-day', wide: true }, { id: 'evil' }] })
    expect(t).toEqual({ name: 'Morning', widgets: [{ name: 'Qs', kind: 'list', prompt: 'List questions', cadence: { kind: 'daily', at: '08:00' }, wide: false }], builtins: [{ id: 'spend-by-day', wide: true }] })
    expect(() => parseTemplate({ name: '', widgets: [] })).toThrow(/name/)
    expect(() => parseTemplate({ name: 'x', widgets: [{ name: 'a', kind: 'video', prompt: 'p' }] })).toThrow(/kind/)
    expect(() => parseTemplate({ name: 'x' })).toThrow(/at least one/)
  })
})

describe('widget tasks', () => {
  let folder: string
  let tasks: TaskStore
  beforeEach(() => {
    folder = realpathSync(mkdtempSync(join(tmpdir(), 'clippy-widgets-')))
    tasks = new TaskStore(new ChatStore(':memory:').database)
  })
  afterEach(() => rmSync(folder, { recursive: true, force: true }))

  const done = (turnId: string, output?: unknown, ok = true): AgentEvent => ({
    kind: 'done', turnId, ok, stopped: false, durationMs: 1, numTurns: 1, inputTokens: 1, outputTokens: 1, costUsd: 0, errors: [], ...(output !== undefined ? { output } : {})
  })

  function runner(outputs: unknown[]) {
    let n = 0
    let chats = 0
    return new TaskRunner({
      store: tasks,
      open: () => {
        let id: string | null = null
        return {
          session: { run: async (_t, _k, emit, turnId) => emit(done(turnId, outputs[n++])) },
          recorder: { get chatId() { return id }, userSent: () => { id = `chat-${++chats}` } }
        }
      },
      apiKey: () => 'k',
      blocked: () => null,
      onEvent: () => {},
      onRun: () => {},
      onChange: () => {}
    })
  }
  const settle = () => new Promise((r) => setTimeout(r, 200))

  it('keep each run’s structured answer, newest first, and queue refreshes one at a time', async () => {
    const t = tasks.save(parseTask({ name: 'Files added', prompt: 'Count', folder, cadence: { kind: 'daily', at: '09:00' }, widget: 'number' }))
    const other = tasks.save(parseTask({ name: 'Qs', prompt: 'List', folder, cadence: { kind: 'daily', at: '09:00' }, widget: 'list' }))
    expect(t.widget).toBe('number')
    const r = runner([{ value: 3, label: 'files' }, { items: [] }, { value: 5, label: 'files' }])
    r.queueRun(t.id)
    r.queueRun(other.id) // waits for the first
    expect(r.waiting).toEqual([other.id])
    await settle()
    await settle()
    r.queueRun(t.id)
    await settle()
    const results = tasks.results(t.id)
    expect(results.map((x) => x.result)).toEqual([{ value: 5, label: 'files' }, { value: 3, label: 'files' }])
    expect(results[0]!.chatId).toMatch(/^chat-/)
    expect(tasks.results(other.id).map((x) => x.result)).toEqual([{ items: [] }])
    tasks.setWidget(t.id, null)
    expect(tasks.get(t.id)!.widget).toBeNull()
    expect(() => parseTask({ name: 'x', prompt: 'p', folder, cadence: { kind: 'daily', at: '09:00' }, widget: 'video' })).toThrow(/widget/)
  })

  it('a failed run keeps the last result', async () => {
    const t = tasks.save(parseTask({ name: 'N', prompt: 'Count', folder, cadence: { kind: 'daily', at: '09:00' }, widget: 'number' }))
    let n = 0
    const r = new TaskRunner({
      store: tasks,
      open: () => ({
        session: { run: async (_t, _k, emit, turnId) => emit(n++ === 0 ? done(turnId, { value: 1, label: 'x' }) : done(turnId, { value: 9, label: 'x' }, false)) },
        recorder: { get chatId() { return 'c' }, userSent: () => {} }
      }),
      apiKey: () => 'k', blocked: () => null, onEvent: () => {}, onRun: () => {}, onChange: () => {}
    })
    r.queueRun(t.id)
    await settle()
    r.queueRun(t.id)
    await settle()
    expect(tasks.results(t.id).map((x) => x.result)).toEqual([{ value: 1, label: 'x' }])
    expect(tasks.get(t.id)!.lastRun!.status).toBe('error')
  })
})
