import { describe, expect, it } from 'vitest'
import { cleanComment, findMentions, threadsFor, threadsMissing, type SideThread } from '../src/shared/threads'

const people = [
  { userId: 'a', name: 'Ann' },
  { userId: 'b', name: 'Ann Lee' },
  { userId: 'c', name: 'raj@example.com' }
]

describe('mentions', () => {
  it('match the longest name, any case, each person once', () => {
    expect(findMentions('@ann lee can you check? cc @Ann', people)).toEqual(['b', 'a'])
    expect(findMentions('@ANN LEE and @ann lee again', people)).toEqual(['b'])
  })
  it('match an email’s name part, and skip email addresses and partial words', () => {
    expect(findMentions('thanks @raj', people)).toEqual(['c'])
    expect(findMentions('write to bob@ann.com', people)).toEqual([])
    expect(findMentions('@Annabel hi', people)).toEqual([])
    expect(findMentions('no mentions here', people)).toEqual([])
  })
})

describe('comments and threads', () => {
  it('check what was typed', () => {
    expect(cleanComment('  hello ')).toBe('hello')
    expect(() => cleanComment('   ')).toThrow(/Write something/)
    expect(() => cleanComment('x'.repeat(8001))).toThrow(/under/)
  })
  it('tell a missing database update from other errors', () => {
    expect(threadsMissing('relation "public.side_threads" does not exist')).toBe(true)
    expect(threadsMissing("Could not find the table 'public.private_notes' in the schema cache")).toBe(true)
    expect(threadsMissing('new row violates row-level security policy for table "private_notes"')).toBe(false)
  })
  it('list a message’s open threads first, newest first', () => {
    const t = (id: string, turnId: string, resolved: boolean, createdAt: string): SideThread => ({ id, turnId, resolved, createdAt, canRemove: false, comments: [] })
    const list = [t('1', 'x', false, '2026-01-01'), t('2', 'x', true, '2026-01-03'), t('3', 'x', false, '2026-01-02'), t('4', 'y', false, '2026-01-04')]
    expect(threadsFor(list, 'x').map((r) => r.id)).toEqual(['3', '1', '2'])
  })
})
