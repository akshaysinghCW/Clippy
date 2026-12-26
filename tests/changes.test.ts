import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chatReducer, initialChat } from '../src/shared/chatState'
import { changedFiles, changeStatus, eventForWindow } from '../src/shared/fileChanges'
import { ChatStore, MAX_CHANGE_TEXT } from '../src/main/chatStore'
import { ChatRecorder } from '../src/main/chatRecorder'
import { fileChangeFrom } from '../src/main/agent/fileChange'
import { checkToolCall } from '../src/main/folderGuard'
import { findGit, gitFileDiff, gitState, parsePorcelain, setGitPath } from '../src/main/git'

const OFF = { plan: false, safe: false }
const T1 = '11111111-1111-4111-8111-111111111111'
const T2 = '22222222-2222-4222-8222-222222222222'

let base: string
beforeAll(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'clippy-changes-')))
})
afterAll(() => rmSync(base, { recursive: true, force: true }))

describe('recorded file changes', () => {
  it('keeps the text before a message first changed a file, and the latest text after', () => {
    const s = new ChatStore(':memory:')
    s.createChat({ id: 'c', folder: '/f', title: 'C', modes: OFF })
    s.recordFileChange('c', { turnId: T1, path: 'a.txt', before: 'one', after: 'two', created: false }, 1)
    s.recordFileChange('c', { turnId: T1, path: 'a.txt', before: 'two', after: 'three', created: false }, 2)
    s.recordFileChange('c', { turnId: T1, path: 'new.txt', before: null, after: 'hi', created: true }, 3)
    const rows = s.fileChanges('c')
    expect(rows).toEqual([
      { turnId: T1, path: 'a.txt', before: 'one', after: 'three', created: false, tooLarge: false },
      { turnId: T1, path: 'new.txt', before: null, after: 'hi', created: true, tooLarge: false }
    ])
  })

  it('drops the text of very large files, and forgets undone messages', () => {
    const s = new ChatStore(':memory:')
    s.createChat({ id: 'c', folder: '/f', title: 'C', modes: OFF })
    s.recordFileChange('c', { turnId: T1, path: 'big', before: 'x'.repeat(MAX_CHANGE_TEXT + 1), after: 'y', created: false }, 1)
    s.recordFileChange('c', { turnId: T2, path: 'a', before: 'a', after: 'b', created: false }, 2)
    expect(s.fileChanges('c')[0]).toMatchObject({ path: 'big', before: null, after: null, tooLarge: true })
    s.markChangesUndone('c', [T2])
    expect(s.fileChanges('c').map((r) => r.path)).toEqual(['big'])
    s.deleteChat('c')
    expect(s.fileChanges('c')).toEqual([])
  })

  it('groups changes by file, keeping the text from before the first one', () => {
    const files = changedFiles([
      { turnId: T1, path: 'b.txt', before: 'b0', created: false, tooLarge: false },
      { turnId: T1, path: 'a.txt', before: null, created: true, tooLarge: false },
      { turnId: T2, path: 'b.txt', before: 'b1', created: false, tooLarge: false }
    ])
    expect(files).toEqual([
      { path: 'a.txt', created: true, before: null, tooLarge: false, turnIds: [T1] },
      { path: 'b.txt', created: false, before: 'b0', tooLarge: false, turnIds: [T1, T2] }
    ])
  })

  it('says how a file compares with before', () => {
    const edited = { created: false, before: 'old', tooLarge: false }
    const created = { created: true, before: null, tooLarge: false }
    expect(changeStatus(edited, 'new', true)).toBe('edited')
    expect(changeStatus(edited, 'old', true)).toBe('unchanged')
    expect(changeStatus(edited, null, false)).toBe('deleted')
    expect(changeStatus(created, 'hi', true)).toBe('created')
    expect(changeStatus(created, null, false)).toBe('unchanged')
    expect(changeStatus({ ...edited, tooLarge: true }, null, true)).toBe('edited')
  })

  it('sends the window file events without the files’ text', () => {
    const e = { kind: 'file-changed' as const, turnId: T1, path: 'a', created: false, before: 'secret', after: 'more' }
    expect(eventForWindow(e)).toEqual({ kind: 'file-changed', turnId: T1, path: 'a', created: false })
  })
})

describe('changes in the chat timeline', () => {
  it('lists each file a message changed once, and undo marks that message and later ones', () => {
    let s = chatReducer(initialChat, { type: 'user-sent', turnId: T1, prompt: 'one' })
    s = chatReducer(s, { type: 'event', event: { kind: 'file-changed', turnId: T1, path: 'a', created: false } })
    s = chatReducer(s, { type: 'event', event: { kind: 'file-changed', turnId: T1, path: 'a', created: false } })
    s = chatReducer(s, { type: 'event', event: { kind: 'file-changed', turnId: T1, path: 'b', created: true } })
    s = chatReducer(s, { type: 'user-sent', turnId: T2, prompt: 'two' })
    s = chatReducer(s, { type: 'event', event: { kind: 'file-changed', turnId: T2, path: 'c', created: true } })
    expect(s.turns[0]!.changedFiles).toEqual(['a', 'b'])
    const later = chatReducer(s, { type: 'event', event: { kind: 'files-undone', turnId: T2, files: ['c'] } })
    expect(later.turns.map((t) => t.undone)).toEqual([undefined, true])
    const all = chatReducer(s, { type: 'event', event: { kind: 'files-undone', turnId: T1, files: ['a', 'b', 'c'] } })
    expect(all.turns.map((t) => t.undone)).toEqual([true, true])
  })

  it('the recorder saves the changes and the undo', () => {
    const store = new ChatStore(':memory:')
    const r = new ChatRecorder(store, '/f')
    r.userSent(T1, 'edit', OFF)
    r.event({ kind: 'file-changed', turnId: T1, path: 'a', created: false, before: 'x', after: 'y' }, null)
    r.event({ kind: 'done', turnId: T1, ok: true, stopped: false, durationMs: 1, numTurns: 1, inputTokens: 1, outputTokens: 1, costUsd: 0, errors: [] }, 'sid')
    const id = r.chatId!
    expect(store.fileChanges(id)).toHaveLength(1)
    expect(store.getChat(id)!.turns[0]!.changedFiles).toEqual(['a'])
    r.event({ kind: 'files-undone', turnId: T1, files: ['a'] }, 'sid')
    expect(store.fileChanges(id)).toEqual([])
    expect(store.getChat(id)!.turns[0]!.undone).toBe(true)
  })
})

describe('fileChangeFrom', () => {
  it('reads a Write or Edit result for a file in the folder', () => {
    const dir = join(base, 'fc')
    mkdirSync(join(dir, 'sub'), { recursive: true })
    writeFileSync(join(dir, 'sub', 'a.txt'), 'after')
    expect(fileChangeFrom(dir, 'Edit', { filePath: join(dir, 'sub', 'a.txt'), originalFile: 'before' })).toEqual({
      path: 'sub/a.txt',
      created: false,
      before: 'before',
      after: 'after'
    })
    expect(fileChangeFrom(dir, 'Write', { type: 'create', filePath: join(dir, 'sub', 'a.txt'), originalFile: null })).toMatchObject({
      created: true,
      before: null
    })
  })

  it('ignores other tools and files outside the folder (plans, memory)', () => {
    const dir = join(base, 'fc2')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(base, 'outside.md'), 'x')
    expect(fileChangeFrom(dir, 'Read', { filePath: join(dir, 'a') })).toBeNull()
    expect(fileChangeFrom(dir, 'Write', { filePath: join(base, 'outside.md'), originalFile: null })).toBeNull()
    expect(fileChangeFrom(dir, 'Write', { filePath: 'relative.txt' })).toBeNull()
    expect(fileChangeFrom(dir, 'Write', null)).toBeNull()
  })
})

describe('the agent and .git folders', () => {
  it('refuses writes and edits inside .git, but allows reading it', () => {
    const dir = join(base, 'guard')
    mkdirSync(join(dir, '.git', 'hooks'), { recursive: true })
    mkdirSync(join(dir, 'sub', '.git'), { recursive: true })
    expect(checkToolCall(dir, 'Write', { file_path: join(dir, '.git', 'hooks', 'pre-commit'), content: '' }).ok).toBe(false)
    expect(checkToolCall(dir, 'Edit', { file_path: join(dir, 'sub', '.git', 'config') }).ok).toBe(false)
    expect(checkToolCall(dir, 'Read', { file_path: join(dir, '.git', 'config') }).ok).toBe(true)
    expect(checkToolCall(dir, 'Write', { file_path: join(dir, '.gitignore'), content: '' }).ok).toBe(true)
  })
})

describe('git', () => {
  it('finds git, skipping the /usr/bin stub unless Apple’s tools are installed', () => {
    const has = (paths: string[]) => (p: string) => paths.includes(p)
    expect(findGit('/usr/bin:/opt/homebrew/bin', () => false, has(['/usr/bin/git', '/opt/homebrew/bin/git']))).toBe('/opt/homebrew/bin/git')
    expect(findGit('/usr/bin', () => false, has(['/usr/bin/git']))).toBeNull()
    expect(findGit('/usr/bin', () => true, has(['/usr/bin/git']))).toBe('/usr/bin/git')
  })

  it('parses porcelain status, including renames', () => {
    const out = [' M a.txt', '?? new file.txt', 'R  b.txt', 'old b.txt', 'D  gone', 'UU both', 'A  added', ''].join('\0')
    expect(parsePorcelain(out)).toEqual([
      { path: 'a.txt', status: 'modified' },
      { path: 'new file.txt', status: 'untracked' },
      { path: 'b.txt', from: 'old b.txt', status: 'renamed' },
      { path: 'gone', status: 'deleted' },
      { path: 'both', status: 'conflicted' },
      { path: 'added', status: 'added' }
    ])
  })

  const hasGit = (() => {
    try {
      execFileSync('git', ['--version'], { stdio: 'ignore' })
      return true
    } catch {
      return false
    }
  })()

  it.skipIf(!hasGit)('reads the branch, changed files and diffs, without running the repository’s fsmonitor', async () => {
    setGitPath(execFileSync('/usr/bin/which', ['git']).toString().trim())
    const repo = join(base, 'repo')
    const folder = join(repo, 'work')
    mkdirSync(folder, { recursive: true })
    const g = (...args: string[]): void => void execFileSync('git', ['-C', repo, ...args], { stdio: 'ignore' })
    g('init', '-q', '-b', 'main')
    g('config', 'user.email', 't@example.com')
    g('config', 'user.name', 'T')
    writeFileSync(join(folder, 'a.txt'), 'one\n')
    writeFileSync(join(repo, 'outside.txt'), 'x\n')
    g('add', '.')
    g('commit', '-q', '-m', 'first')
    // A hostile fsmonitor: the app's git must not run it.
    const marker = join(base, 'fsmonitor-ran')
    const hook = join(base, 'fsmonitor.sh')
    writeFileSync(hook, `#!/bin/sh\ntouch '${marker}'\n`)
    chmodSync(hook, 0o755)
    g('config', 'core.fsmonitor', hook)
    writeFileSync(join(folder, 'a.txt'), 'two\n')
    writeFileSync(join(folder, 'b.txt'), 'new\n')
    writeFileSync(join(repo, 'outside.txt'), 'changed\n')

    const state = await gitState(folder)
    expect(state.kind).toBe('repo')
    if (state.kind !== 'repo') return
    expect(state.info.branch).toBe('main')
    expect(state.info.detached).toBe(false)
    // Only files in the working folder, relative to it.
    expect(state.info.files).toEqual([
      { path: 'a.txt', status: 'modified' },
      { path: 'b.txt', status: 'untracked' }
    ])
    expect(await gitFileDiff(folder, 'a.txt')).toEqual({ before: 'one\n', after: 'two\n', noDiff: false })
    expect(await gitFileDiff(folder, 'b.txt')).toEqual({ before: null, after: 'new\n', noDiff: false })
    await expect(gitFileDiff(folder, '../outside.txt')).rejects.toThrow(/outside/)
    expect(existsSync(marker)).toBe(false)
    expect(existsSync(join(repo, '.git', 'index.lock'))).toBe(false)

    const plain = join(base, 'plain')
    mkdirSync(plain)
    expect((await gitState(plain)).kind).toBe('none')
    setGitPath(undefined)
  })
})
