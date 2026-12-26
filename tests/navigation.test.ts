import { describe, expect, it } from 'vitest'
import { adjacentChat, EMPTY_HISTORY, forget, MAX_PLACES, step, visit, type Place } from '../src/shared/navHistory'
import { ChatStore } from '../src/main/chatStore'

const chat = (id: string): Place => ({ kind: 'chat', chatId: id })

describe('back and forward', () => {
  it('goes back through three chats, and forward again', () => {
    let h = EMPTY_HISTORY
    for (const id of ['a', 'b', 'c']) h = visit(h, chat(id))
    let r = step(h, -1)!
    expect(r.place).toEqual(chat('b'))
    r = step(r.history, -1)!
    expect(r.place).toEqual(chat('a'))
    expect(step(r.history, -1)).toBeNull()
    expect(step(r.history, 1)!.place).toEqual(chat('b'))
  })

  it('drops what was ahead when you go somewhere new, and doesn’t repeat the same place', () => {
    let h = EMPTY_HISTORY
    for (const id of ['a', 'b', 'c']) h = visit(h, chat(id))
    h = step(h, -1)!.history
    h = visit(h, { kind: 'today' })
    expect(h.places).toEqual([chat('a'), chat('b'), { kind: 'today' }])
    expect(visit(h, { kind: 'today' })).toBe(h)
  })

  it('a new chat that gets its first message becomes that chat', () => {
    let h = visit(EMPTY_HISTORY, chat('a'))
    h = visit(h, { kind: 'new', folder: '/f' })
    h = visit(h, chat('z'))
    expect(h.places).toEqual([chat('a'), chat('z')])
  })

  it('skips places that are gone, forgets deleted chats, and keeps at most 100', () => {
    let h = EMPTY_HISTORY
    for (const id of ['a', 'b', 'c']) h = visit(h, chat(id))
    expect(step(h, -1, (p) => p.kind !== 'chat' || p.chatId !== 'b')!.place).toEqual(chat('a'))
    const f = forget(h, (p) => p.kind === 'chat' && p.chatId === 'c')
    expect(f).toEqual({ places: [chat('a'), chat('b')], index: 1 })
    let big = EMPTY_HISTORY
    for (let i = 0; i < 150; i++) big = visit(big, chat(`c${i}`))
    expect(big.places).toHaveLength(MAX_PLACES)
    expect(big.places.at(-1)).toEqual(chat('c149'))
  })

  it('finds the next and previous chat in a list', () => {
    expect(adjacentChat(['a', 'b', 'c'], 'b', 1)).toBe('c')
    expect(adjacentChat(['a', 'b', 'c'], 'a', -1)).toBeNull()
    expect(adjacentChat(['a', 'b'], null, 1)).toBe('a')
    expect(adjacentChat([], 'a', 1)).toBeNull()
  })
})

describe('pinned chats', () => {
  it('are listed from every folder, newest pin first, and marked in their folder’s list', () => {
    const s = new ChatStore(':memory:')
    const modes = { plan: false, safe: false }
    s.createChat({ id: 'a', folder: '/one', title: 'A', modes }, 1)
    s.createChat({ id: 'b', folder: '/two', title: 'B', modes }, 2)
    s.setPinned('a', true, 10)
    s.setPinned('b', true, 20)
    expect(s.pinnedChats().map((c) => [c.id, c.folder])).toEqual([['b', '/two'], ['a', '/one']])
    expect(s.listChats('/one')[0]).toMatchObject({ id: 'a', pinned: true })
    s.setPinned('a', false)
    expect(s.pinnedChats().map((c) => c.id)).toEqual(['b'])
    expect(s.listChats('/one')[0]!.pinned).toBeUndefined()
  })
})
