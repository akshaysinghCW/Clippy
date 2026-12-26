import { describe, expect, it } from 'vitest'
import { EventMapper, resultText } from '../src/main/agent/eventMapper'

const T = 'turn-1'
const FOLDER = '/work'

function streamText(m: EventMapper, msgId: string, index: number, parts: string[]) {
  const out = [...m.map({ type: 'stream_event', event: { type: 'message_start', message: { id: msgId } } })]
  for (const text of parts) {
    out.push(...m.map({ type: 'stream_event', event: { type: 'content_block_delta', index, delta: { type: 'text_delta', text } } }))
  }
  return out
}

describe('EventMapper', () => {
  it('reports the model on init', () => {
    const m = new EventMapper(T, FOLDER)
    expect(m.map({ type: 'system', subtype: 'init', model: 'claude-x' })).toEqual([{ kind: 'started', turnId: T, model: 'claude-x' }])
  })

  it('streams text and does not repeat it when the full message arrives', () => {
    const m = new EventMapper(T, FOLDER)
    const deltas = streamText(m, 'msg_1', 0, ['Hel', 'lo'])
    expect(deltas.map((e) => (e.kind === 'text-delta' ? e.text : ''))).toEqual(['Hel', 'lo'])
    const full = m.map({ type: 'assistant', message: { id: 'msg_1', content: [{ type: 'text', text: 'Hello' }] } })
    expect(full).toEqual([])
  })

  it('emits text that was not streamed', () => {
    const m = new EventMapper(T, FOLDER)
    const out = m.map({ type: 'assistant', message: { id: 'msg_2', content: [{ type: 'text', text: 'Hi' }] } })
    expect(out).toEqual([{ kind: 'text', turnId: T, blockKey: 'msg_2:complete:0', text: 'Hi' }])
  })

  it('shows a final reply once when the CLI sends each block as its own message at position 0', () => {
    // What the real CLI does: a thinking block (index 0) then text (index 1) are streamed, then
    // the complete message arrives as one assistant message per block, each with the block at position 0.
    const m = new EventMapper(T, FOLDER)
    const out = [
      ...m.map({ type: 'stream_event', event: { type: 'message_start', message: { id: 'msg_final' } } }),
      ...m.map({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Hmm.' } } }),
      ...m.map({ type: 'assistant', message: { id: 'msg_final', content: [{ type: 'thinking', thinking: 'Hmm.' }] } }),
      ...m.map({ type: 'stream_event', event: { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Here is ' } } }),
      ...m.map({ type: 'stream_event', event: { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'the answer.' } } }),
      ...m.map({ type: 'assistant', message: { id: 'msg_final', content: [{ type: 'text', text: 'Here is the answer.' }] } })
    ]
    expect(out.filter((e) => e.kind === 'text')).toEqual([])
    expect(out.filter((e) => e.kind === 'text-delta').map((e) => e.kind === 'text-delta' && e.blockKey)).toEqual(['msg_final:1', 'msg_final:1'])
  })

  it('completes text whose streaming was cut short, in place', () => {
    const m = new EventMapper(T, FOLDER)
    m.map({ type: 'stream_event', event: { type: 'message_start', message: { id: 'msg' } } })
    m.map({ type: 'stream_event', event: { type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text: 'Half of' } } })
    expect(m.map({ type: 'assistant', message: { id: 'msg', content: [{ type: 'text', text: 'Half of the reply.' }] } })).toEqual([
      { kind: 'text', turnId: T, blockKey: 'msg:2', text: 'Half of the reply.' }
    ])
  })

  it('shows text that was never streamed once, and two different blocks separately', () => {
    const m = new EventMapper(T, FOLDER)
    const out = [
      ...m.map({ type: 'assistant', message: { id: 'm2', content: [{ type: 'text', text: 'One.' }] } }),
      ...m.map({ type: 'assistant', message: { id: 'm2', content: [{ type: 'text', text: 'Two.' }] } })
    ]
    expect(out).toEqual([
      { kind: 'text', turnId: T, blockKey: 'm2:complete:0', text: 'One.' },
      { kind: 'text', turnId: T, blockKey: 'm2:complete:1', text: 'Two.' }
    ])
  })

  it('labels plan-file steps and the plan proposal', () => {
    const m = new EventMapper(T, FOLDER, '/app/agent-config/plans')
    expect(m.label('Write', { file_path: '/app/agent-config/plans/tidy-plan.md' })).toBe('Write the plan')
    expect(m.label('Edit', { file_path: '/app/agent-config/plans/tidy-plan.md' })).toBe('Revise the plan')
    expect(m.label('Write', { file_path: `${FOLDER}/a.md` })).toBe('Write a.md')
    expect(m.label('ExitPlanMode', {})).toBe('Propose the plan')
  })

  it('labels skills and reads of skill files', () => {
    const m = new EventMapper(T, FOLDER, undefined, '/app/skills')
    expect(m.label('Skill', { skill: 'clippy-skills:docx' })).toBe('Use the docx skill')
    expect(m.label('Read', { file_path: '/app/skills/skills/docx/SKILL.md' })).toBe('Read skill file docx/SKILL.md')
    expect(m.label('Read', { file_path: `${FOLDER}/a.md` })).toBe('Read a.md')
  })

  it('labels reads and edits of the memory file', () => {
    const m = new EventMapper(T, FOLDER, undefined, undefined, '/app/memory.md')
    expect(m.label('Read', { file_path: '/app/memory.md' })).toBe('Read memory')
    expect(m.label('Edit', { file_path: '/app/memory.md' })).toBe('Update memory')
  })

  it('labels shell commands and network requests', () => {
    const m = new EventMapper(T, FOLDER)
    expect(m.label('Bash', { command: 'ls   -la\n' })).toBe('Run ls -la')
    expect(m.label('Bash', { command: 'x'.repeat(200) })).toBe(`Run ${'x'.repeat(120)}…`)
    expect(m.label('SandboxNetworkAccess', { host: 'example.com', port: 443 })).toBe('Connect to example.com:443')
  })

  it('labels tool calls with folder-relative paths', () => {
    const m = new EventMapper(T, FOLDER)
    const out = m.map({
      type: 'assistant',
      message: {
        id: 'msg_3',
        content: [
          { type: 'tool_use', id: 'tu_1', name: 'Read', input: { file_path: '/work/docs/a.md' } },
          { type: 'tool_use', id: 'tu_2', name: 'Grep', input: { pattern: 'TODO', path: '/work/src' } },
          { type: 'tool_use', id: 'tu_3', name: 'Read', input: { file_path: '/etc/hosts' } }
        ]
      }
    })
    expect(out.map((e) => (e.kind === 'tool-call' ? e.label : ''))).toEqual([
      'Read docs/a.md',
      'Search for "TODO" in src',
      'Read /etc/hosts'
    ])
  })

  it('maps tool results, including errors and block content', () => {
    const m = new EventMapper(T, FOLDER)
    const out = m.map({
      type: 'user',
      message: {
        content: [
          { type: 'tool_result', tool_use_id: 'tu_1', content: 'file text' },
          { type: 'tool_result', tool_use_id: 'tu_2', is_error: true, content: [{ type: 'text', text: 'denied' }] }
        ]
      }
    })
    expect(out).toEqual([
      { kind: 'tool-result', turnId: T, toolUseId: 'tu_1', isError: false, text: 'file text' },
      { kind: 'tool-result', turnId: T, toolUseId: 'tu_2', isError: true, text: 'denied' }
    ])
  })

  it('tracks tasks from TaskCreate, TaskUpdate and TaskList', () => {
    const m = new EventMapper(T, FOLDER)
    const call = (id: string, name: string, input: object) =>
      m.map({ type: 'assistant', message: { id: `m_${id}`, content: [{ type: 'tool_use', id, name, input }] } })
    const result = (id: string, structured: object) =>
      m.map({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] }, tool_use_result: structured })
    const tasksOf = (events: ReturnType<typeof result>) => events.find((e) => e.kind === 'tasks')

    call('a', 'TaskCreate', { subject: 'Read files', description: '' })
    expect(tasksOf(result('a', { task: { id: '1', subject: 'Read files' } }))).toMatchObject({
      tasks: [{ id: '1', subject: 'Read files', status: 'pending' }]
    })
    call('b', 'TaskUpdate', { taskId: '1', status: 'completed' })
    expect(tasksOf(result('b', { success: true, taskId: '1', updatedFields: ['status'] }))).toMatchObject({
      tasks: [{ id: '1', status: 'completed' }]
    })
    call('c', 'TaskList', {})
    expect(tasksOf(result('c', { tasks: [{ id: '2', subject: 'Write', status: 'in_progress', blockedBy: [] }] }))).toMatchObject({
      tasks: [{ id: '2', subject: 'Write', status: 'in_progress' }]
    })
  })

  it('summarises the result message', () => {
    const m = new EventMapper(T, FOLDER)
    const [done] = m.map({
      type: 'result',
      subtype: 'success',
      is_error: false,
      duration_ms: 1500,
      num_turns: 3,
      total_cost_usd: 0.0123,
      usage: { input_tokens: 100, cache_read_input_tokens: 50, cache_creation_input_tokens: 10, output_tokens: 40 }
    })
    expect(done).toEqual({
      kind: 'done', turnId: T, ok: true, stopped: false, durationMs: 1500, numTurns: 3,
      inputTokens: 160, outputTokens: 40, costUsd: 0.0123, errors: []
    })
  })

  it('reports error results', () => {
    const m = new EventMapper(T, FOLDER)
    const [done] = m.map({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['boom'], usage: {} })
    expect(done).toMatchObject({ kind: 'done', ok: false, errors: ['boom'] })
  })
})

describe('resultText', () => {
  it('truncates very long results', () => {
    const text = resultText('x'.repeat(25_000))
    expect(text.length).toBeLessThan(21_000)
    expect(text).toContain('more characters')
  })
  it('marks images', () => {
    expect(resultText([{ type: 'image' }, { type: 'text', text: 'a' }])).toBe('[image]\na')
  })
})

describe('helpers (Stage 27)', () => {
  it('maps a helper’s messages as nested steps, and the hand-back with what the helper did', async () => {
    const { EventMapper } = await import('../src/main/agent/eventMapper')
    const m = new EventMapper('t', '/f')
    const call = m.map({ type: 'assistant', message: { id: 'm1', content: [{ type: 'tool_use', id: 'a1', name: 'Agent', input: { subagent_type: 'reviewer', description: 'Review the note' } }] } })
    expect(call[0]).toMatchObject({ kind: 'tool-call', label: 'Ask the reviewer: Review the note' })
    expect(m.map({ type: 'stream_event', parent_tool_use_id: 'a1', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'x' } } })).toEqual([])
    const nested = m.map({ type: 'assistant', parent_tool_use_id: 'a1', subagent_type: 'reviewer', message: { id: 'm2', content: [{ type: 'text', text: 'Looking.' }, { type: 'tool_use', id: 'r1', name: 'Read', input: { file_path: '/f/a.md' } }] } })
    expect(nested).toEqual([
      { kind: 'text', turnId: 't', blockKey: 'm2:helper:0', text: 'Looking.', parent: 'a1' },
      expect.objectContaining({ kind: 'tool-call', toolUseId: 'r1', parent: 'a1', agent: 'reviewer' })
    ])
    const back = m.map({
      type: 'user',
      message: { content: [{ type: 'tool_result', tool_use_id: 'a1', content: 'Fine.' }] },
      tool_use_result: { agentId: 'x', agentType: 'reviewer', resolvedModel: 'claude-haiku-5-5', totalTokens: 120, totalToolUseCount: 1, totalDurationMs: 900, usage: {} }
    })
    expect(back[0]).toMatchObject({ kind: 'tool-result', helper: { name: 'reviewer', model: 'claude-haiku-5-5', tokens: 120, toolUses: 1, durationMs: 900 } })
  })
})
