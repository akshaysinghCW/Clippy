import { describe, expect, it } from 'vitest'
import { ApprovalBroker, parseDecision, planFeedbackMessage, rejectionMessage } from '../src/main/agent/approvals'
import type { AgentEvent } from '../src/shared/types'

const T = 'turn-1'

// A stand-in for the folder guard: anything under /outside is refused.
const guard = (_tool: string, input: unknown) => {
  const fp = (input as { file_path?: unknown }).file_path
  return typeof fp === 'string' && fp.startsWith('/outside')
    ? { ok: false as const, reason: 'outside the folder' }
    : { ok: true as const }
}

function setup() {
  const broker = new ApprovalBroker(guard)
  const events: AgentEvent[] = []
  const abort = new AbortController()
  const ask = (name = 'Write', input: Record<string, unknown> = { file_path: '/work/a.md', content: 'hi' }) =>
    broker.request({ turnId: T, toolUseId: `tu-${events.length}`, name, label: `${name} a.md`, input }, abort.signal, (e) =>
      events.push(e)
    )
  const lastRequestId = () => {
    const req = events.filter((e) => e.kind === 'approval-request').at(-1)
    if (!req || req.kind !== 'approval-request') throw new Error('no request')
    return req.approvalId
  }
  return { broker, events, abort, ask, lastRequestId }
}

describe('needsApproval', () => {
  it('asks for writes only in the default mode', () => {
    const b = new ApprovalBroker(guard)
    expect(b.needsApproval('writes', 'Write')).toBe(true)
    expect(b.needsApproval('writes', 'Edit')).toBe(true)
    expect(b.needsApproval('writes', 'Read')).toBe(false)
  })

  it('asks for every file tool in "all" mode, but never for the to-do list', () => {
    const b = new ApprovalBroker(guard)
    expect(b.needsApproval('all', 'Read')).toBe(true)
    expect(b.needsApproval('all', 'Grep')).toBe(true)
    expect(b.needsApproval('all', 'TaskCreate')).toBe(false)
  })

  it('never asks when approvals are off', () => {
    expect(new ApprovalBroker(guard).needsApproval('off', 'Write')).toBe(false)
  })
})

describe('ApprovalBroker', () => {
  it('waits for approval, then allows the original input', async () => {
    const { broker, events, ask, lastRequestId } = setup()
    const result = ask()
    expect(events[0]).toMatchObject({ kind: 'approval-request', name: 'Write', toolUseId: 'tu-0' })
    expect(broker.pendingCount).toBe(1)
    broker.respond(lastRequestId(), { behavior: 'approve' })
    await expect(result).resolves.toEqual({ behavior: 'allow', updatedInput: { file_path: '/work/a.md', content: 'hi' } })
    expect(events[1]).toMatchObject({ kind: 'approval-resolved', outcome: 'approved' })
    expect(broker.pendingCount).toBe(0)
  })

  it('passes the rejection reason to the agent without stopping the run', async () => {
    const { broker, events, ask, lastRequestId } = setup()
    const result = ask()
    broker.respond(lastRequestId(), { behavior: 'reject', reason: '  use notes.md instead  ' })
    const r = await result
    expect(r).toEqual({ behavior: 'deny', message: rejectionMessage('Write', 'use notes.md instead') })
    expect(r).not.toHaveProperty('interrupt')
    expect(events[1]).toMatchObject({ outcome: 'rejected', reason: 'use notes.md instead' })
  })

  it('runs an edited input after checking it with the folder guard', async () => {
    const { broker, events, ask, lastRequestId } = setup()
    const result = ask()
    const id = lastRequestId()
    expect(() => broker.respond(id, { behavior: 'edit', input: { file_path: '/outside/x', content: '' } })).toThrow(
      'outside the folder'
    )
    // Still waiting after a refused edit.
    expect(broker.pendingCount).toBe(1)
    broker.respond(id, { behavior: 'edit', input: { file_path: '/work/b.md', content: 'edited' } })
    await expect(result).resolves.toEqual({ behavior: 'allow', updatedInput: { file_path: '/work/b.md', content: 'edited' } })
    expect(events.at(-1)).toMatchObject({ outcome: 'edited', input: { file_path: '/work/b.md' } })
  })

  it('remembers "always allow" for the chat until it is reset', async () => {
    const { broker, ask, lastRequestId } = setup()
    const result = ask()
    broker.respond(lastRequestId(), { behavior: 'approve', alwaysAllow: true })
    await result
    expect(broker.alwaysAllowed).toEqual(['Write'])
    expect(broker.needsApproval('writes', 'Write')).toBe(false)
    expect(broker.needsApproval('writes', 'Edit')).toBe(true)
    broker.resetChat()
    expect(broker.needsApproval('writes', 'Write')).toBe(true)
  })

  it('cancels waiting approvals when the run stops', async () => {
    const { broker, events, ask } = setup()
    const a = ask()
    const b = ask('Edit', { file_path: '/work/a.md', old_string: 'a', new_string: 'b' })
    broker.cancelAll()
    await expect(a).resolves.toMatchObject({ behavior: 'deny', interrupt: true })
    await expect(b).resolves.toMatchObject({ behavior: 'deny', interrupt: true })
    expect(events.filter((e) => e.kind === 'approval-resolved' && e.outcome === 'cancelled')).toHaveLength(2)
  })

  it('cancels when the SDK aborts the call', async () => {
    const { broker, events, abort, ask } = setup()
    const result = ask()
    abort.abort()
    await expect(result).resolves.toMatchObject({ behavior: 'deny', interrupt: true })
    expect(events.at(-1)).toMatchObject({ outcome: 'cancelled' })
    expect(broker.pendingCount).toBe(0)
  })

  it('refuses answers to unknown or finished approvals', async () => {
    const { broker, ask, lastRequestId } = setup()
    expect(() => broker.respond('nope', { behavior: 'approve' })).toThrow('no longer waiting')
    const result = ask()
    const id = lastRequestId()
    broker.respond(id, { behavior: 'approve' })
    await result
    expect(() => broker.respond(id, { behavior: 'reject', reason: 'late' })).toThrow('no longer waiting')
  })
})

describe('parseDecision', () => {
  it('rejects malformed decisions from the UI', () => {
    expect(() => parseDecision(null)).toThrow()
    expect(() => parseDecision({ behavior: 'allow' })).toThrow()
    expect(() => parseDecision({ behavior: 'edit', input: [1, 2] })).toThrow('JSON object')
    expect(() => parseDecision({ behavior: 'edit', input: 'x' })).toThrow('JSON object')
  })

  it('only treats a literal true as "always allow", and caps reasons', () => {
    expect(parseDecision({ behavior: 'approve', alwaysAllow: 'yes' })).toEqual({ behavior: 'approve', alwaysAllow: false })
    const long = parseDecision({ behavior: 'reject', reason: 'x'.repeat(5000) })
    expect(long.behavior === 'reject' && long.reason.length).toBe(2000)
    expect(parseDecision({ behavior: 'reject', reason: 42 })).toEqual({ behavior: 'reject', reason: '' })
  })
})

describe('plan approvals', () => {
  it('always asks for ExitPlanMode, even when approvals are off or always allowed', () => {
    const b = new ApprovalBroker(guard)
    expect(b.needsApproval('off', 'ExitPlanMode')).toBe(true)
  })

  it('approving the plan leaves plan mode for the rest of the run', async () => {
    const { broker, events, ask, lastRequestId } = setup()
    const result = ask('ExitPlanMode', { plan: '1. Do it' })
    broker.respond(lastRequestId(), { behavior: 'approve', alwaysAllow: true })
    await expect(result).resolves.toEqual({
      behavior: 'allow',
      updatedInput: { plan: '1. Do it' },
      updatedPermissions: [{ type: 'setMode', mode: 'default', destination: 'session' }]
    })
    expect(broker.alwaysAllowed).toEqual([])
    expect(events.at(-1)).toMatchObject({ outcome: 'approved' })
  })

  it('feedback keeps the agent planning, and a plan can\'t be edited', async () => {
    const { broker, ask, lastRequestId } = setup()
    const result = ask('ExitPlanMode', { plan: '1. Do it' })
    const id = lastRequestId()
    expect(() => broker.respond(id, { behavior: 'edit', input: { plan: 'x' } })).toThrow("can't be edited")
    broker.respond(id, { behavior: 'reject', reason: 'add tests' })
    await expect(result).resolves.toEqual({ behavior: 'deny', message: planFeedbackMessage('add tests') })
  })
})

describe('shell and network approvals', () => {
  it('asks before commands whenever writes ask, and not when approvals are off', () => {
    const b = new ApprovalBroker(guard)
    expect(b.needsApproval('writes', 'Bash')).toBe(true)
    expect(b.needsApproval('all', 'Bash')).toBe(true)
    expect(b.needsApproval('off', 'Bash')).toBe(false)
  })

  it('always asks for network access, even when approvals are off', () => {
    expect(new ApprovalBroker(guard).needsApproval('off', 'SandboxNetworkAccess')).toBe(true)
  })

  it('allowing a host passes on the SDK\'s suggested rule for the rest of the run', async () => {
    const broker = new ApprovalBroker(guard)
    const events: AgentEvent[] = []
    const suggestions = [
      { type: 'addRules' as const, rules: [{ toolName: 'WebFetch', ruleContent: 'domain:example.com' }], behavior: 'allow' as const, destination: 'session' as const }
    ]
    const result = broker.request(
      { turnId: T, toolUseId: 'n1', name: 'SandboxNetworkAccess', label: 'Connect to example.com', input: { host: 'example.com' }, suggestions },
      new AbortController().signal,
      (e) => events.push(e)
    )
    const req = events[0]
    if (req?.kind !== 'approval-request') throw new Error('no request')
    expect(() => broker.respond(req.approvalId, { behavior: 'edit', input: {} })).toThrow("can't be edited")
    broker.respond(req.approvalId, { behavior: 'approve', alwaysAllow: true })
    await expect(result).resolves.toEqual({ behavior: 'allow', updatedInput: { host: 'example.com' }, updatedPermissions: suggestions })
    expect(broker.alwaysAllowed).toEqual([])
  })

  it('blocking a host denies the connection', async () => {
    const broker = new ApprovalBroker(guard)
    const events: AgentEvent[] = []
    const result = broker.request(
      { turnId: T, toolUseId: 'n1', name: 'SandboxNetworkAccess', label: 'Connect to x', input: { host: 'x' } },
      new AbortController().signal,
      (e) => events.push(e)
    )
    const req = events[0]
    if (req?.kind !== 'approval-request') throw new Error('no request')
    broker.respond(req.approvalId, { behavior: 'reject', reason: '' })
    await expect(result).resolves.toEqual({ behavior: 'deny', message: 'The user blocked this connection.' })
  })
})

describe('team "always ask"', () => {
  it('overrides approvals being off and "always allow"', async () => {
    const { broker, ask, lastRequestId } = setup()
    expect(broker.needsApproval('off', 'Write', ['Write'])).toBe(true)
    const result = ask()
    broker.respond(lastRequestId(), { behavior: 'approve', alwaysAllow: true })
    await result
    expect(broker.needsApproval('writes', 'Write')).toBe(false)
    expect(broker.needsApproval('writes', 'Write', ['Write'])).toBe(true)
  })
})

describe('connector tools and approvals', () => {
  it('asks before tools that can change things, like writes; read-only ones like reads', () => {
    const b = new ApprovalBroker(guard)
    expect(b.needsApproval('writes', 'mcp__github__close_issue', [], false)).toBe(true)
    expect(b.needsApproval('writes', 'mcp__github__list_issues', [], true)).toBe(false)
    expect(b.needsApproval('all', 'mcp__github__list_issues', [], true)).toBe(true)
    expect(b.needsApproval('off', 'mcp__github__close_issue', [], false)).toBe(false)
    expect(b.needsApproval('off', 'mcp__github__list_issues', ['Connectors'], true)).toBe(true)
    expect(b.needsApproval('off', 'Write', ['Connectors'])).toBe(false)
  })
})


describe('scheduled runs', () => {
  it('let read-only tools through, allowed kinds of change through, and make everything else wait', async () => {
    const { taskNeedsApproval } = await import('../src/main/agent/approvals')
    const readOnly = { allowWrites: false, allowShell: false, allowConnectorChanges: false }
    const writes = { ...readOnly, allowWrites: true }
    expect(taskNeedsApproval(readOnly, 'Read')).toBe(false)
    expect(taskNeedsApproval(readOnly, 'Grep')).toBe(false)
    expect(taskNeedsApproval(readOnly, 'Write')).toBe(true)
    expect(taskNeedsApproval(writes, 'Write')).toBe(false)
    expect(taskNeedsApproval(writes, 'Bash')).toBe(true)
    expect(taskNeedsApproval({ ...readOnly, allowShell: true }, 'Bash')).toBe(false)
    expect(taskNeedsApproval(readOnly, 'mcp__gh__list', [], true)).toBe(false)
    expect(taskNeedsApproval(readOnly, 'mcp__gh__close', [], false)).toBe(true)
    expect(taskNeedsApproval({ ...readOnly, allowConnectorChanges: true }, 'mcp__gh__close', [], false)).toBe(false)
    expect(taskNeedsApproval(writes, 'SandboxNetworkAccess')).toBe(true)
    expect(taskNeedsApproval(writes, 'Write', ['Write'])).toBe(true)
    expect(taskNeedsApproval(readOnly, 'SomethingNew')).toBe(true)
  })
})
