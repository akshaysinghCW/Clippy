import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Turn } from '../../src/shared/chatState'
import type { Discussion } from '../../src/shared/threads'

;(globalThis as { window?: unknown }).window = { clippy: {} }

const turn = { id: 'turn-1', prompt: 'Total sales by city', items: [], tasks: [], errors: [], status: 'done' } as unknown as Turn

function state(discussion: Discussion | null) {
  return { discussion, people: [{ userId: 'u2', name: 'Ann Lee' }], error: null, act: async () => true, reload: () => {} }
}

const ready: Discussion = {
  status: 'ready',
  threads: [
    {
      id: 't1',
      turnId: 'turn-1',
      resolved: false,
      createdAt: '2026-10-14T10:00:00Z',
      canRemove: true,
      comments: [{ id: 'c1', authorId: 'u2', authorName: 'Ann Lee', body: 'Is Pune’s total right?', createdAt: '2026-10-14T10:00:00Z', edited: false, mine: false }]
    },
    { id: 't2', turnId: 'turn-1', resolved: true, createdAt: '2026-10-13T10:00:00Z', canRemove: false, comments: [] },
    { id: 't3', turnId: 'other', resolved: false, createdAt: '2026-10-13T10:00:00Z', canRemove: false, comments: [] }
  ],
  notes: [{ turnId: 'turn-1', body: 'Ask about Q3', updatedAt: '2026-10-14T10:00:00Z' }]
}

describe('a shared chat’s discussion under a message', async () => {
  const { TurnDiscussion, DiscussionNotice } = await import('../../src/renderer/src/components/Discussion')

  it('counts its threads and shows your note', () => {
    const html = renderToStaticMarkup(<TurnDiscussion sharedId="s" turn={turn} state={state(ready)} />)
    expect(html).toContain('Discussion (1 open, 1 resolved)')
    expect(html).toContain('My note')
    expect(html).toContain('Ask about Q3')
    expect(html).not.toContain('Is Pune')
  })

  it('opens on a mention, with its comments and a reply box', () => {
    const html = renderToStaticMarkup(<TurnDiscussion sharedId="s" turn={turn} state={state(ready)} initiallyOpen />)
    expect(html).toContain('Is Pune’s total right?')
    expect(html).toContain('Remove thread')
    expect(html).toContain('Resolved thread')
    expect(html).toContain('The agent doesn’t.')
  })

  it('shows nothing until loaded, and says when it isn’t set up', () => {
    expect(renderToStaticMarkup(<TurnDiscussion sharedId="s" turn={turn} state={state(null)} />)).toBe('')
    const off = state({ status: 'not-set-up', threads: [], notes: [] })
    expect(renderToStaticMarkup(<TurnDiscussion sharedId="s" turn={turn} state={off} />)).toBe('')
    expect(renderToStaticMarkup(<DiscussionNotice state={off} />)).toContain('Stage 43 database update')
  })
})
