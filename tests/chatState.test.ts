import { describe, expect, it } from 'vitest'
import { chatReducer, initialChat, type ChatState } from '../src/shared/chatState'
import type { AgentEvent } from '../src/shared/types'

const T = 'turn-1'
const ev = (state: ChatState, event: AgentEvent) => chatReducer(state, { type: 'event', event })

function started(): ChatState {
  return chatReducer(initialChat, { type: 'user-sent', turnId: T, prompt: 'hello' })
}

describe('chatReducer', () => {
  it('adds a running turn when the user sends', () => {
    const s = started()
    expect(s.turns).toHaveLength(1)
    expect(s.turns[0]).toMatchObject({ id: T, prompt: 'hello', status: 'running' })
  })

  it('appends streamed text to the same block', () => {
    let s = started()
    s = ev(s, { kind: 'text-delta', turnId: T, blockKey: 'm:0', text: 'Hel' })
    s = ev(s, { kind: 'text-delta', turnId: T, blockKey: 'm:0', text: 'lo' })
    expect(s.turns[0]?.items).toEqual([{ type: 'text', key: 'm:0', text: 'Hello' }])
  })

  it('shows a step running, then done', () => {
    let s = started()
    s = ev(s, { kind: 'tool-call', turnId: T, toolUseId: 'tu', name: 'Read', label: 'Read a.md', input: {} })
    expect(s.turns[0]?.items[0]).toMatchObject({ type: 'step', status: 'running' })
    s = ev(s, { kind: 'tool-result', turnId: T, toolUseId: 'tu', isError: false, text: 'x' })
    expect(s.turns[0]?.items[0]).toMatchObject({ status: 'ok', result: 'x' })
  })

  it('keeps a refusal visible even if the refusal arrives before the tool call', () => {
    let s = started()
    s = ev(s, { kind: 'refused', turnId: T, toolUseId: 'tu', name: 'Read', reason: 'outside' })
    s = ev(s, { kind: 'tool-call', turnId: T, toolUseId: 'tu', name: 'Read', label: 'Read /etc/hosts', input: {} })
    s = ev(s, { kind: 'tool-result', turnId: T, toolUseId: 'tu', isError: true, text: 'denied' })
    expect(s.turns[0]?.items[0]).toMatchObject({ status: 'refused', label: 'Read /etc/hosts', reason: 'outside' })
  })

  it('marks unfinished steps cancelled and records the stop', () => {
    let s = started()
    s = ev(s, { kind: 'tool-call', turnId: T, toolUseId: 'tu', name: 'Read', label: 'Read a', input: {} })
    s = ev(s, {
      kind: 'done', turnId: T, ok: false, stopped: true, durationMs: 0, numTurns: 0,
      inputTokens: 0, outputTokens: 0, costUsd: 0, errors: []
    })
    expect(s.turns[0]).toMatchObject({ status: 'stopped' })
    expect(s.turns[0]?.items[0]).toMatchObject({ status: 'cancelled' })
  })

  it('ignores events for unknown turns', () => {
    const s = started()
    expect(ev(s, { kind: 'text', turnId: 'other', blockKey: 'k', text: 'x' })).toBe(s)
  })

  it('records send failures', () => {
    const s = chatReducer(started(), { type: 'send-failed', turnId: T, message: 'no key' })
    expect(s.turns[0]).toMatchObject({ status: 'error', errors: ['no key'] })
  })

  it('shows an approval card, then the step runs after approval', () => {
    let s = started()
    s = ev(s, { kind: 'tool-call', turnId: T, toolUseId: 'tu', name: 'Write', label: 'Write a.md', input: { file_path: 'a.md' } })
    s = ev(s, {
      kind: 'approval-request', turnId: T, approvalId: 'ap', toolUseId: 'tu', name: 'Write', label: 'Write a.md',
      input: { file_path: 'a.md' }
    })
    expect(s.turns[0]?.items[0]).toMatchObject({ status: 'awaiting', approval: { id: 'ap', state: 'pending' } })
    s = ev(s, { kind: 'approval-resolved', turnId: T, approvalId: 'ap', toolUseId: 'tu', outcome: 'approved' })
    expect(s.turns[0]?.items[0]).toMatchObject({ status: 'running', approval: { state: 'approved' } })
    s = ev(s, { kind: 'tool-result', turnId: T, toolUseId: 'tu', isError: false, text: 'written' })
    expect(s.turns[0]?.items[0]).toMatchObject({ status: 'ok', label: 'Write a.md', approval: { state: 'approved' } })
  })

  it('keeps a rejection and its reason even after the error result arrives', () => {
    let s = started()
    s = ev(s, {
      kind: 'approval-request', turnId: T, approvalId: 'ap', toolUseId: 'tu', name: 'Write', label: 'Write a.md', input: {}
    })
    s = ev(s, { kind: 'approval-resolved', turnId: T, approvalId: 'ap', toolUseId: 'tu', outcome: 'rejected', reason: 'not now' })
    s = ev(s, { kind: 'tool-result', turnId: T, toolUseId: 'tu', isError: true, text: 'The user rejected this' })
    expect(s.turns[0]?.items[0]).toMatchObject({ status: 'rejected', reason: 'You rejected this: not now' })
  })

  it('records the edited input next to the original', () => {
    let s = started()
    s = ev(s, { kind: 'tool-call', turnId: T, toolUseId: 'tu', name: 'Write', label: 'Write a.md', input: { file_path: 'a.md' } })
    s = ev(s, {
      kind: 'approval-request', turnId: T, approvalId: 'ap', toolUseId: 'tu', name: 'Write', label: 'Write a.md',
      input: { file_path: 'a.md' }
    })
    s = ev(s, {
      kind: 'approval-resolved', turnId: T, approvalId: 'ap', toolUseId: 'tu', outcome: 'edited', input: { file_path: 'b.md' }
    })
    expect(s.turns[0]?.items[0]).toMatchObject({ input: { file_path: 'a.md' }, editedInput: { file_path: 'b.md' } })
  })

  it('cancels a card that is still waiting when the turn ends', () => {
    let s = started()
    s = ev(s, {
      kind: 'approval-request', turnId: T, approvalId: 'ap', toolUseId: 'tu', name: 'Write', label: 'Write a.md', input: {}
    })
    s = ev(s, {
      kind: 'done', turnId: T, ok: false, stopped: true, durationMs: 0, numTurns: 0,
      inputTokens: 0, outputTokens: 0, costUsd: 0, errors: []
    })
    expect(s.turns[0]?.items[0]).toMatchObject({ status: 'cancelled' })
  })

  it('records the modes a message was sent with', () => {
    const s = chatReducer(initialChat, { type: 'user-sent', turnId: T, prompt: 'hi', modes: { plan: true, safe: false } })
    expect(s.turns[0]?.modes).toEqual({ plan: true, safe: false })
  })

  it('keeps the plan on the step and words plan feedback as a request for changes', () => {
    let s = started()
    s = ev(s, { kind: 'tool-call', turnId: T, toolUseId: 'tu', name: 'ExitPlanMode', label: 'Propose the plan', input: {} })
    s = ev(s, {
      kind: 'approval-request', turnId: T, approvalId: 'ap', toolUseId: 'tu', name: 'ExitPlanMode',
      label: 'Propose the plan', input: {}, plan: '1. Read\n2. Write'
    })
    expect(s.turns[0]?.items[0]).toMatchObject({ status: 'awaiting', plan: '1. Read\n2. Write' })
    s = ev(s, { kind: 'approval-resolved', turnId: T, approvalId: 'ap', toolUseId: 'tu', outcome: 'rejected', reason: 'add tests' })
    expect(s.turns[0]?.items[0]).toMatchObject({ status: 'rejected', reason: 'You asked for changes: add tests', plan: '1. Read\n2. Write' })
  })

  it('finishes a network step when it is allowed (there is no tool result to wait for)', () => {
    let s = started()
    s = ev(s, {
      kind: 'approval-request', turnId: T, approvalId: 'ap', toolUseId: 'n1', name: 'SandboxNetworkAccess',
      label: 'Connect to example.com', input: { host: 'example.com' }
    })
    s = ev(s, { kind: 'approval-resolved', turnId: T, approvalId: 'ap', toolUseId: 'n1', outcome: 'approved' })
    expect(s.turns[0]?.items[0]).toMatchObject({ status: 'ok' })
  })

  it('words a blocked host as a blocked connection', () => {
    let s = started()
    s = ev(s, {
      kind: 'approval-request', turnId: T, approvalId: 'ap', toolUseId: 'n1', name: 'SandboxNetworkAccess',
      label: 'Connect to x', input: { host: 'x' }
    })
    s = ev(s, { kind: 'approval-resolved', turnId: T, approvalId: 'ap', toolUseId: 'n1', outcome: 'rejected' })
    expect(s.turns[0]?.items[0]).toMatchObject({ status: 'rejected', reason: 'You blocked this connection.' })
  })

  it('loads a saved chat in place of the current one', () => {
    const saved = started().turns
    const s = chatReducer(chatReducer(initialChat, { type: 'user-sent', turnId: 'other', prompt: 'x' }), { type: 'load', turns: saved })
    expect(s.turns.map((t) => t.id)).toEqual([T])
  })

  it('drops a reply doubled by the old timeline, and nothing else', async () => {
    const { dropDoubledReplies } = await import('../src/shared/chatState')
    const base = started().turns[0]!
    const doubled = {
      ...base,
      items: [
        { type: 'text' as const, key: 'msg_a:0', text: 'Let me look.' },
        { type: 'step' as const, id: 's', name: 'Read', label: 'Read a', status: 'ok' as const },
        { type: 'text' as const, key: 'msg_final:1', text: 'All done.' },
        { type: 'text' as const, key: 'msg_final:0', text: 'All done.' }
      ]
    }
    expect(dropDoubledReplies(doubled).items.map((i) => (i.type === 'text' ? i.key : i.id))).toEqual(['msg_a:0', 's', 'msg_final:1'])
    // The same words in different messages are real repetition: kept.
    const repeated = { ...base, items: [{ type: 'text' as const, key: 'm1:0', text: 'Yes.' }, { type: 'text' as const, key: 'm2:0', text: 'Yes.' }] }
    expect(dropDoubledReplies(repeated)).toBe(repeated)
  })
})

