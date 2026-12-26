import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { ChatStore, ftsQuery, searchText } from '../src/main/chatStore'
import type { Turn } from '../src/shared/chatState'
import { findSkill, parseSlash, suggestCommands, suggestSkills } from '../src/shared/slashCommands'
import { memoryRequest } from '../src/shared/memoryRequest'

const OFF = { plan: false, safe: false }

function turn(id: string, prompt: string, reply = ''): Turn {
  return {
    id,
    prompt,
    items: [
      ...(reply ? [{ type: 'text' as const, key: `${id}:0`, text: reply }] : []),
      { type: 'step' as const, id: `${id}-s`, name: 'Read', label: 'Read hiddenword.txt', status: 'ok' as const, input: { file_path: 'hiddenword.txt' } }
    ],
    tasks: [],
    status: 'done',
    errors: []
  }
}

function store(): ChatStore {
  const s = new ChatStore(':memory:')
  s.createChat({ id: 'a', folder: '/work/site', title: 'Website copy', modes: OFF }, 1)
  s.createChat({ id: 'b', folder: '/work/books', title: 'Quarterly numbers', modes: OFF }, 2)
  s.saveTurn('a', 0, turn('t1', 'Rewrite the café page', 'Done: the café page now mentions opening hours.'), 3)
  s.saveTurn('b', 0, turn('t2', 'Total the invoices', 'The invoices come to 4,200 euros.'), 4)
  s.saveTurn('b', 1, turn('t3', 'And the invoices from March?', 'March invoices: 900 euros.'), 5)
  return s
}

describe('searching saved chats', () => {
  it('finds chats in every folder by their messages and replies, one hit per chat, with marked snippets', () => {
    const s = store()
    const hits = s.searchChats('invoice')
    expect(hits.map((h) => [h.chatId, h.folder])).toEqual([['b', '/work/books']])
    expect(hits[0]!.snippet).toMatch(/\u0002invoices\u0003/)
    expect(s.searchChats('euros march').map((h) => h.chatId)).toEqual(['b'])
    // Accents don't matter, and words match the start of longer words.
    expect(s.searchChats('cafe').map((h) => h.chatId)).toEqual(['a'])
    expect(s.searchChats('open').map((h) => h.chatId)).toEqual(['a'])
  })

  it('searches titles, not tool steps', () => {
    const s = store()
    expect(s.searchChats('quarterly').map((h) => [h.chatId, h.snippet])).toEqual([['b', '']])
    expect(s.searchChats('hiddenword')).toEqual([])
  })

  it('treats the query as words, never as search syntax', () => {
    const s = store()
    for (const q of ['"', 'invoice*', 'NEAR(a b)', '-invoices', 'a OR b', "'; DROP TABLE chats; --", '%', '_']) {
      expect(() => s.searchChats(q)).not.toThrow()
    }
    expect(s.searchChats('"invoices"').map((h) => h.chatId)).toEqual(['b'])
    expect(s.searchChats('%')).toEqual([])
    expect(ftsQuery('  ')).toBeNull()
    expect(ftsQuery('Café "x" OR y')).toBe('"café"* "x"* "or"* "y"*')
  })

  it('updates when a turn changes, and forgets deleted chats', () => {
    const s = store()
    s.saveTurn('a', 0, turn('t1', 'Rewrite the bakery page'), 6)
    expect(s.searchChats('cafe')).toEqual([])
    expect(s.searchChats('bakery').map((h) => h.chatId)).toEqual(['a'])
    s.deleteChat('b')
    expect(s.searchChats('invoices')).toEqual([])
  })

  it('lists folders with chats, most recent first', () => {
    expect(store().chatFolders()).toEqual(['/work/books', '/work/site'])
  })

  it('indexes chats saved before search existed', () => {
    const dir = mkdtempSync(join(tmpdir(), 'clippy-search-'))
    try {
      const path = join(dir, 'chats.sqlite')
      const s = new ChatStore(path)
      s.createChat({ id: 'a', folder: '/f', title: 'Old', modes: OFF }, 1)
      s.saveTurn('a', 0, turn('t1', 'Measure the garden in metres'), 2)
      s.close()
      // Back to version 5, without the index.
      const raw = new DatabaseSync(path)
      raw.exec('DROP TABLE chat_search; PRAGMA user_version = 5')
      raw.close()
      const again = new ChatStore(path)
      expect(again.searchChats('garden').map((h) => h.chatId)).toEqual(['a'])
      again.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('uses the message and the agent’s text', () => {
    expect(searchText(turn('t', 'Hello', 'World'))).toBe('Hello\nWorld')
  })
})

describe('slash commands', () => {
  const skills = [
    { id: 'pdf-tools', name: 'PDF tools' },
    { id: 'brand', name: 'Brand guidelines' }
  ]

  it('plan and safe apply to one message', () => {
    expect(parseSlash('/plan Reorganise the folder', skills)).toEqual({ kind: 'send', text: 'Reorganise the folder', plan: true })
    expect(parseSlash('/safe What is here?', skills)).toEqual({ kind: 'send', text: 'What is here?', safe: true })
    expect(parseSlash('/plan', skills)).toMatchObject({ kind: 'problem' })
  })

  it('remember sends the usual, visible memory request', () => {
    expect(parseSlash('/remember I prefer metric units', skills)).toEqual({ kind: 'send', text: memoryRequest('I prefer metric units') })
    expect(parseSlash('/remember', skills)).toEqual({ kind: 'send', text: memoryRequest('') })
  })

  it('skill names a skill that is on', () => {
    expect(parseSlash('/skill pdf-tools merge a.pdf and b.pdf', skills)).toEqual({ kind: 'send', text: 'Use the “PDF tools” skill: merge a.pdf and b.pdf' })
    expect(parseSlash('/skill PDFtools', skills)).toEqual({ kind: 'send', text: 'Use the “PDF tools” skill.' })
    expect(parseSlash('/skill nope do it', skills)).toMatchObject({ kind: 'problem', message: expect.stringContaining('PDF tools, Brand guidelines') })
    expect(parseSlash('/skill x', [])).toMatchObject({ kind: 'problem', message: expect.stringContaining('No skills are on') })
    expect(findSkill(skills, 'brand guidelines')?.id).toBe('brand')
  })

  it('task, share and new', () => {
    expect(parseSlash('/task Summarise new files every morning', skills)).toEqual({ kind: 'task', prompt: 'Summarise new files every morning' })
    expect(parseSlash('/task', skills)).toEqual({ kind: 'task', prompt: '' })
    expect(parseSlash('/share', skills)).toEqual({ kind: 'share' })
    expect(parseSlash('/new Hello there', skills)).toEqual({ kind: 'new', text: 'Hello there' })
  })

  it('leaves ordinary messages alone, and // sends a leading slash', () => {
    expect(parseSlash('Hello /plan', skills)).toBeNull()
    expect(parseSlash('/usr/local/bin is on my PATH', skills)).toBeNull()
    expect(parseSlash('//plan is a word', skills)).toEqual({ kind: 'send', text: '/plan is a word' })
    expect(parseSlash('/frobnicate', skills)).toMatchObject({ kind: 'problem' })
  })

  it('suggests commands and skills as you type', () => {
    expect(suggestCommands('/').length).toBe(8)
    expect(suggestCommands('/s').map((c) => c.name)).toEqual(['safe', 'skill', 'share'])
    expect(suggestCommands('/plan x')).toEqual([])
    expect(suggestCommands('hello')).toEqual([])
    expect(suggestSkills('/skill b', skills).map((s) => s.id)).toEqual(['brand'])
    expect(suggestSkills('/skill brand go', skills)).toEqual([])
  })
})
