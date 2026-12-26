import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Turn } from '../../src/shared/chatState'

// The components read `window.clippy` when they load.
beforeAll(() => {
  ;(globalThis as { window?: unknown }).window = { clippy: {} }
})

function turn(id: string, over: Partial<Turn> = {}): Turn {
  return { id, prompt: `prompt ${id}`, items: [], tasks: [], status: 'done', errors: [], ...over }
}

describe('changed files under a message', () => {
  it('offers Undo on the last message with changes, and Undo from here on earlier ones', async () => {
    const { ChatView } = await import('../../src/renderer/src/components/ChatView')
    const turns = [turn('a', { changedFiles: ['x.txt', 'y.txt'] }), turn('b'), turn('c', { changedFiles: ['z.txt'] })]
    const out = renderToStaticMarkup(<ChatView turns={turns} folder="/f" onRespond={async () => {}} onUndo={() => {}} />)
    expect(out).toContain('Changed 2 files')
    expect(out).toContain('Undo from here')
    expect(out).toContain('Changed 1 file')
    expect(out.match(/>Undo</g)).toHaveLength(1)
  })

  it('shows undone messages, and no Undo in shared (read-only) chats or while running', async () => {
    const { ChatView } = await import('../../src/renderer/src/components/ChatView')
    const undone = [turn('a', { changedFiles: ['x.txt'], undone: true })]
    expect(renderToStaticMarkup(<ChatView turns={undone} folder="/f" onRespond={async () => {}} onUndo={() => {}} />)).toContain('(undone)')
    const live = [turn('a', { changedFiles: ['x.txt'] })]
    expect(renderToStaticMarkup(<ChatView turns={live} folder="/f" onRespond={async () => {}} onUndo={() => {}} readOnly />)).not.toContain('Undo')
    expect(renderToStaticMarkup(<ChatView turns={live} folder="/f" onRespond={async () => {}} />)).not.toContain('Undo')
  })
})

describe('Changes tab', () => {
  it('shows the Git branch and changed files', async () => {
    const { ChangesView } = await import('../../src/renderer/src/components/ChangesView')
    const git = { kind: 'repo' as const, info: { branch: 'main', detached: false, noCommits: false, truncated: false, files: [{ path: 'a.txt', status: 'modified' as const }, { path: 'b.txt', from: 'old.txt', status: 'renamed' as const }] } }
    const out = renderToStaticMarkup(<ChangesView chatId={null} git={git} refreshKey={0} turnOrder={[]} />)
    expect(out).toContain('main')
    expect(out).toContain('a.txt')
    expect(out).toContain('old.txt → b.txt')
    expect(out).toContain('Compared with the last commit')
  })

  it('leaves out the Git section outside a repository', async () => {
    const { ChangesView } = await import('../../src/renderer/src/components/ChangesView')
    const out = renderToStaticMarkup(<ChangesView chatId={null} git={{ kind: 'none' }} refreshKey={0} turnOrder={[]} />)
    expect(out).not.toContain('Git')
  })
})
