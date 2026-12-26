import { describe, expect, it } from 'vitest'
import { ChatStore, titleFrom } from '../src/main/chatStore'
import { ChatRecorder } from '../src/main/chatRecorder'
import type { Turn } from '../src/shared/chatState'

const OFF = { plan: false, safe: false }

function turn(id: string, over: Partial<Turn> = {}): Turn {
  return { id, prompt: `prompt ${id}`, items: [], tasks: [], status: 'done', errors: [], ...over }
}

describe('titleFrom', () => {
  it('uses the first line, tidied and shortened', () => {
    expect(titleFrom('  Summarise   the files\nand more')).toBe('Summarise the files')
    expect(titleFrom('x'.repeat(200))).toHaveLength(80)
    expect(titleFrom('   ')).toBe('New chat')
  })
})

describe('ChatStore', () => {
  it('lists chats per folder, most recently used first', () => {
    const s = new ChatStore(':memory:')
    s.createChat({ id: 'a', folder: '/f1', title: 'A', modes: OFF }, 1)
    s.createChat({ id: 'b', folder: '/f1', title: 'B', modes: OFF }, 2)
    s.createChat({ id: 'c', folder: '/f2', title: 'C', modes: OFF }, 3)
    expect(s.listChats('/f1').map((c) => c.id)).toEqual(['b', 'a'])
    s.saveTurn('a', 0, turn('t1'), 10)
    expect(s.listChats('/f1').map((c) => c.id)).toEqual(['a', 'b'])
    expect(s.listChats('/f2').map((c) => c.id)).toEqual(['c'])
  })

  it('round-trips turns in order, with the session id and modes', () => {
    const s = new ChatStore(':memory:')
    s.createChat({ id: 'a', folder: '/f', title: 'A', modes: OFF })
    s.saveTurn('a', 1, turn('t2'))
    s.saveTurn('a', 0, turn('t1'))
    s.saveTurn('a', 0, turn('t1', { prompt: 'edited' })) // replaces, doesn't duplicate
    s.setSessionId('a', 'sdk-123')
    s.setModes('a', { plan: true, safe: false })
    const saved = s.getChat('a')!
    expect(saved.turns.map((t) => [t.id, t.prompt])).toEqual([['t1', 'edited'], ['t2', 'prompt t2']])
    expect(saved.sdkSessionId).toBe('sdk-123')
    expect(saved.modes).toEqual({ plan: true, safe: false })
    expect(saved.folder).toBe('/f')
  })

  it('shows a turn that was running when the app quit as stopped', () => {
    const s = new ChatStore(':memory:')
    s.createChat({ id: 'a', folder: '/f', title: 'A', modes: OFF })
    s.saveTurn('a', 0, turn('t1', { status: 'running', items: [{ type: 'step', id: 's', name: 'Write', label: 'Write a', status: 'awaiting' }] }))
    const t = s.getChat('a')!.turns[0]!
    expect(t.status).toBe('stopped')
    expect(t.items[0]).toMatchObject({ status: 'cancelled' })
  })

  it('deletes a chat with its turns', () => {
    const s = new ChatStore(':memory:')
    s.createChat({ id: 'a', folder: '/f', title: 'A', modes: OFF })
    s.saveTurn('a', 0, turn('t1'))
    s.deleteChat('a')
    expect(s.getChat('a')).toBeNull()
    expect(s.listChats('/f')).toEqual([])
  })
})

describe('ChatRecorder', () => {
  it('saves a new chat on its first message, then each finished turn and the session id', () => {
    const store = new ChatStore(':memory:')
    const r = new ChatRecorder(store, '/f')
    expect(r.chatId).toBeNull()
    r.userSent('t1', 'Write SUMMARY.md\nplease', { plan: true, safe: false })
    const id = r.chatId!
    expect(store.listChats('/f')).toEqual([expect.objectContaining({ id, title: 'Write SUMMARY.md' })])
    expect(store.getChat(id)!.modes).toEqual({ plan: true, safe: false })

    r.event({ kind: 'text', turnId: 't1', blockKey: 'm:0', text: 'Done.' }, 'sdk-1')
    r.event(
      { kind: 'done', turnId: 't1', ok: true, stopped: false, durationMs: 5, numTurns: 1, inputTokens: 1, outputTokens: 1, costUsd: 0, errors: [] },
      'sdk-1'
    )
    const saved = store.getChat(id)!
    expect(saved.sdkSessionId).toBe('sdk-1')
    expect(saved.turns).toHaveLength(1)
    expect(saved.turns[0]).toMatchObject({ status: 'done', items: [{ type: 'text', text: 'Done.' }] })
  })

  it('continues a reopened chat, and starts over after reset', () => {
    const store = new ChatStore(':memory:')
    const first = new ChatRecorder(store, '/f')
    first.userSent('t1', 'hello', OFF)
    const id = first.chatId!

    const reopened = new ChatRecorder(store, '/f')
    reopened.open(store.getChat(id)!)
    reopened.userSent('t2', 'again', OFF)
    expect(store.getChat(id)!.turns.map((t) => t.id)).toEqual(['t1', 't2'])
    expect(store.listChats('/f')).toHaveLength(1)

    reopened.reset()
    reopened.userSent('t3', 'new one', OFF)
    expect(reopened.chatId).not.toBe(id)
    expect(store.listChats('/f')).toHaveLength(2)
  })
})

describe('ChatStore schema upgrades', () => {
  it('upgrades a database from before sharing, keeping its chats', async () => {
    const { DatabaseSync } = await import('node:sqlite')
    const { mkdtempSync, rmSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const dir = mkdtempSync(join(tmpdir(), 'clippy-chatstore-'))
    const file = join(dir, 'chats.sqlite')
    const v1 = new DatabaseSync(file)
    v1.exec(`
      CREATE TABLE chats (id TEXT PRIMARY KEY, folder TEXT NOT NULL, title TEXT NOT NULL, sdk_session_id TEXT,
        modes TEXT NOT NULL DEFAULT '{"plan":false,"safe":false}', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
      CREATE TABLE turns (chat_id TEXT NOT NULL REFERENCES chats (id) ON DELETE CASCADE, turn_id TEXT NOT NULL,
        seq INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (chat_id, turn_id));
      INSERT INTO chats (id, folder, title, created_at, updated_at) VALUES ('old', '/f', 'Before', 1, 1);
      PRAGMA user_version = 1;
    `)
    v1.close()
    const s = new ChatStore(file)
    expect(s.listChats('/f')).toEqual([{ id: 'old', title: 'Before', updatedAt: 1, shared: false }])
    s.setShare('old', { sharedId: 'sh1', teamId: 'team1' })
    expect(s.getShare('old')).toEqual({ sharedId: 'sh1', teamId: 'team1' })
    expect(s.getChat('old')?.share).toEqual({ sharedId: 'sh1', teamId: 'team1' })
    s.clearShares((sh) => sh.teamId !== 'team1')
    expect(s.getShare('old')).toBeNull()
    s.close()
    rmSync(dir, { recursive: true, force: true })
  })
})


describe('ChatStore usage', () => {
  it('records each run once, and adds up spending by team, day and chat', async () => {
    const { monthStart } = await import('../src/main/chatStore')
    const s = new ChatStore(':memory:')
    s.createChat({ id: 'c1', folder: '/f', title: 'Notes', modes: OFF })
    const day = new Date(2026, 9, 14, 10).getTime()
    s.recordUsage({ runId: 'r1', chatId: 'c1', teamId: 'T', costUsd: 0.5, inputTokens: 100, outputTokens: 10, at: day })
    s.recordUsage({ runId: 'r1', chatId: 'c1', teamId: 'T', costUsd: 0.5, inputTokens: 100, outputTokens: 10, at: day })
    s.recordUsage({ runId: 'r2', chatId: 'gone', teamId: null, costUsd: 0.25, inputTokens: 50, outputTokens: 5, at: day + 3600_000 })
    s.recordUsage({ runId: 'r3', chatId: 'c1', teamId: 'T', costUsd: 1, inputTokens: 1, outputTokens: 1, at: new Date(2026, 8, 30).getTime() })
    const oct = monthStart(new Date(2026, 9, 20))
    expect(s.spendSince(oct, 'T')).toBe(0.5)
    expect(s.spendSince(oct, null)).toBe(0.75)
    expect(s.usageByDay(oct)).toEqual([{ day: '2026-10-14', costUsd: 0.75, inputTokens: 150, outputTokens: 15, runs: 2 }])
    expect(s.usageByChat(oct)).toEqual([
      { chatId: 'c1', title: 'Notes', costUsd: 0.5, runs: 1 },
      { chatId: 'gone', title: 'A deleted chat', costUsd: 0.25, runs: 1 }
    ])
    expect(s.unsyncedUsage('T').map((u) => u.runId)).toEqual(['r3', 'r1'])
    s.markUsageSynced(['r1', 'r3'])
    expect(s.unsyncedUsage('T')).toEqual([])
  })
})

describe('upgrading an older chat database', () => {
  it('runs every step after its version, up to the newest', async () => {
    const { readFileSync } = await import('node:fs')
    const { DatabaseSync } = await import('node:sqlite')
    const { mkdtempSync, rmSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    // The newest version the code knows is the one a new database gets.
    const src = readFileSync(join(__dirname, '..', 'src', 'main', 'chatStore.ts'), 'utf8')
    const newest = Math.max(...[...src.matchAll(/user_version = (\d+)/g)].map((m) => Number(m[1])))
    const dir = mkdtempSync(join(tmpdir(), 'clippy-upgrade-'))
    const file = join(dir, 'chats.sqlite')
    new ChatStore(file).close()
    const raw = new DatabaseSync(file)
    expect((raw.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(newest)
    // Make it look like a database from Stage 31 (version 12).
    raw.exec('DROP TABLE IF EXISTS workflows; DROP TABLE IF EXISTS profile_versions; DROP TABLE IF EXISTS workflow_versions; DROP TABLE IF EXISTS experiments; DROP TABLE IF EXISTS team_pins; ALTER TABLE tasks DROP COLUMN team_task_id; ALTER TABLE tasks DROP COLUMN workflow; PRAGMA user_version = 12')
    raw.close()
    new ChatStore(file).close()
    const after = new DatabaseSync(file)
    expect((after.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(newest)
    const tables = (after.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name)
    expect(tables).toEqual(expect.arrayContaining(['workflows', 'profile_versions', 'workflow_versions', 'experiments', 'team_pins']))
    const cols = (after.prepare('PRAGMA table_info(tasks)').all() as { name: string }[]).map((c) => c.name)
    expect(cols).toEqual(expect.arrayContaining(['team_task_id', 'workflow']))
    after.close()
    rmSync(dir, { recursive: true, force: true })
  })
})

describe('forking a chat', () => {
  it('copies the turns up to a message into a new chat that remembers where it came from', async () => {
    const { forkPoint } = await import('../src/main/agent/forking')
    const store = new ChatStore(':memory:')
    const turn = (id: string, text: string): Turn => ({ id, prompt: text, items: [{ type: 'text', key: 'a', text: `answer ${text}` }], tasks: [], status: 'done', errors: [], changedFiles: ['a.md'] })
    store.createChat({ id: 'c1', folder: '/f', title: 'Plan', modes: { plan: false, safe: false }, profileRef: 'mine:p' })
    ;['t1', 't2', 't3'].forEach((t, i) => store.saveTurn('c1', i, turn(t, t)))
    const f = store.forkChat('c1', 't2', 'c2', 'sdk-fork')
    expect(f.turns.map((t) => t.id)).toEqual(['t1', 't2'])
    expect(f.turns.every((t) => t.fromFork)).toBe(true)
    expect(f).toMatchObject({ sdkSessionId: 'sdk-fork', profileRef: 'mine:p', forkedFrom: { chatId: 'c1', turnId: 't2', title: 'Plan' }, summary: { title: 'Plan (fork)' } })
    expect(store.forkedFrom('c2')).toEqual({ chatId: 'c1', turnId: 't2', title: 'Plan' })
    expect(store.getChat('c1')!.turns).toHaveLength(3)
    expect(store.forkedFrom('c1')).toBeNull()
    expect(() => store.forkChat('c1', 'nope', 'c3', 's')).toThrow(/isn’t in the chat/)
    // Where to cut the transcript: the last message of the turn on the main line (not a helper's).
    const m = (uuid: string, type: 'user' | 'assistant' = 'assistant', parent: string | null = null) => ({ type, uuid, parent_tool_use_id: parent })
    const transcript = [m('t1', 'user'), m('a1'), m('t2', 'user'), m('a2'), m('h1', 'assistant', 'tool-1'), m('tr', 'user'), m('a3'), m('t3', 'user'), m('a4')]
    expect(forkPoint(transcript, 't2', 't3')).toBe('a3')
    expect(forkPoint(transcript, 't3', null)).toBe('a4')
    expect(forkPoint([m('t1', 'user')], 't1', null)).toBe('t1')
    expect(forkPoint(transcript, 'missing', null)).toBeNull()
  })
})

describe('the model chosen in the message box', () => {
  it('is saved with the chat, read back, and kept by a fork', () => {
    const store = new ChatStore(':memory:')
    store.createChat({ id: 'c1', folder: '/f', title: 'Quick', modes: OFF })
    expect(store.getChat('c1')!.model).toBeNull()
    store.setChatModel('c1', 'claude-haiku-5-5')
    expect(store.getChat('c1')!.model).toBe('claude-haiku-5-5')
    store.saveTurn('c1', 0, turn('t1'))
    expect(store.forkChat('c1', 't1', 'c2', 'sdk-fork').model).toBe('claude-haiku-5-5')
    store.setChatModel('c1', null)
    expect(store.getChat('c1')!.model).toBeNull()
  })
})
