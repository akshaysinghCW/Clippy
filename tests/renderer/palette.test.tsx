import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import type { AppState } from '../../src/shared/types'

beforeAll(() => {
  ;(globalThis as { window?: unknown }).window = { clippy: {} }
})

const noop = (): void => {}
const actions = { openChat: noop, openShared: noop, newChat: noop, newChatIn: noop, chooseFolder: noop, openProject: noop, runTask: noop, runWorkflow: noop, show: noop }

function app(over: Partial<AppState> = {}): AppState {
  return {
    folder: '/work/site',
    chatId: null,
    shared: [],
    projects: [{ id: 'p', teamId: 't', name: 'Website', instructions: '', canEdit: true, localFolder: '/work/site' }],
    tasks: [{ id: 'k', name: 'Morning summary', prompt: 'x', folder: '/work/site', paused: false, cadenceText: 'Every day at 09:00', nextRunAt: null, lastRun: null } as never],
    connectors: [],
    backgroundChatIds: [],
    pinnedChats: [{ id: 'p1', title: 'Quarterly plan', folder: '/work/books', updatedAt: 1 }],
    workflows: [{ ref: 'team:w', id: 'w', scope: 'team', published: true, publishedChanged: false, def: { name: 'Research and write', description: '', inputs: [], steps: [{ name: 'a', prompt: 'a', profileRef: null, gate: null }, { name: 'b', prompt: 'b', profileRef: null, gate: null }] } }],
    account: { configured: true, signedIn: false, teams: [] } as never,
    ...over
  } as AppState
}

describe('command palette', () => {
  it('offers new chats, projects, tasks and places to go', async () => {
    const { Palette } = await import('../../src/renderer/src/components/Palette')
    const out = renderToStaticMarkup(<Palette app={app()} locked={false} actions={actions} onClose={noop} />)
    for (const text of ['Pinned', 'Quarterly plan', 'books', 'New chat', 'New chat in another folder', 'Website', 'Run Morning summary now', 'Run Research and write', 'workflow · 2 steps · team', 'Agent Studio: workflows', 'Settings', 'Memory', 'Tasks and watchers', 'Sign in']) {
      expect(out).toContain(text)
    }
  })

  it('leaves out leaving the chat while the agent runs', async () => {
    const { Palette } = await import('../../src/renderer/src/components/Palette')
    const out = renderToStaticMarkup(<Palette app={app()} locked actions={actions} onClose={noop} />)
    expect(out).not.toContain('New chat in another folder')
    expect(out).not.toContain('Projects')
    expect(out).toContain('Settings')
  })

  it('marks matches in snippets as text, never HTML', async () => {
    const { Snippet, matches } = await import('../../src/renderer/src/components/Palette')
    const out = renderToStaticMarkup(<Snippet text={'the \u0002invoices\u0003 <b>total</b>'} />)
    expect(out).toContain('<mark>invoices</mark>')
    expect(out).toContain('&lt;b&gt;')
    expect(matches('Run task Morning summary', 'morn sum')).toBe(true)
    expect(matches('Settings', 'memory')).toBe(false)
  })
})
