import { describe, expect, it } from 'vitest'
import { guestMayApprove, guestMessage, guestPrompt, hostAway, type LiveChatInfo, type LiveMessage } from '../src/shared/liveShare'
import { LiveHost, type LiveApi } from '../src/main/live/host'
import type { AgentEvent } from '../src/shared/types'

describe('what guests may do', () => {
  it('approve only steps that read or draft', () => {
    for (const t of ['Read', 'Grep', 'WebSearch', 'mcp__email__mail_draft', 'mcp__computer__screenshot']) expect(guestMayApprove(t, null)).toBe(true)
    for (const t of ['Bash', 'Write', 'Edit', 'ExitPlanMode', 'mcp__email__mail_send', 'mcp__email__calendar_delete_event', 'mcp__computer__click']) expect(guestMayApprove(t, null)).toBe(false)
    expect(guestMayApprove('mcp__github__list_issues', true)).toBe(true)
    expect(guestMayApprove('mcp__github__create_issue', false)).toBe(false)
  })

  it('say who a message is from, and when the host is away', () => {
    expect(guestPrompt('Sam', ' hi ')).toBe('Sam: hi')
    const m = guestMessage('Sam "x"', 'summarise it')
    expect(m).toContain('<live-guest name="Sam x">')
    expect(m).toContain('not from the host')
    expect(m.endsWith('summarise it')).toBe(true)
    expect(hostAway(new Date(1000).toISOString(), 50_000)).toBe(false)
    expect(hostAway(new Date(1000).toISOString(), 200_000)).toBe(true)
  })
})

function fakeApi(info: LiveChatInfo) {
  const calls: string[] = []
  const api: LiveApi = {
    liveChat: async () => structuredClone(info),
    liveHeartbeat: async () => void calls.push('beat'),
    setLiveMessage: async (id, c) => {
      calls.push(`msg ${id} ${c.status}`)
      const m = info.messages.find((x) => x.id === id)!
      m.status = c.status
    },
    offerLiveApproval: async (_s, id, _t, label) => {
      calls.push(`offer ${id} ${label}`)
      info.approvals.push({ approvalId: id, turnId: 't', label, decision: null, answeredBy: null })
    },
    withdrawLiveApproval: async (id) => void calls.push(`withdraw ${id}`)
  }
  return { api, calls }
}

const msg = (id: string, text: string, status: LiveMessage['status'] = 'waiting'): LiveMessage => ({ id, senderId: 'g', senderName: 'Sam', text, status, turnId: null, note: '', createdAt: id })
const chat = (over: Partial<LiveChatInfo> = {}): LiveChatInfo => ({
  sharedId: 's',
  hostId: 'h',
  hostName: 'Host',
  paused: false,
  hostSeenAt: new Date().toISOString(),
  participants: [{ userId: 'g', name: 'Sam', canApprove: true }],
  messages: [],
  approvals: [],
  mine: true,
  canApprove: false,
  ...over
})

describe('hosting a live chat', () => {
  it('runs waiting messages one at a time, in order, only when it can', async () => {
    const info = chat({ messages: [msg('1', 'first'), msg('2', 'second')] })
    const { api, calls } = fakeApi(info)
    const ran: string[] = []
    let blocked: string | null = 'The host has another chat open.'
    const host = new LiveHost('s', { api, blocked: () => blocked, run: async (display, forAgent) => (ran.push(`${display} | ${forAgent.includes('not from the host')}`), { turnId: 't1', ok: true }), respond: () => {}, readOnly: () => null, onChange: () => {} })
    await host.tick()
    expect(ran).toEqual([])
    blocked = null
    await host.tick()
    await host.tick()
    await host.tick()
    expect(ran).toEqual(['Sam: first | true', 'Sam: second | true'])
    expect(calls.filter((c) => c.startsWith('msg'))).toEqual(['msg 1 running', 'msg 1 done', 'msg 2 running', 'msg 2 done'])
    expect(calls.filter((c) => c === 'beat')).toHaveLength(1)
  })

  it('holds messages while paused', async () => {
    const { api } = fakeApi(chat({ paused: true, messages: [msg('1', 'x')] }))
    let ran = 0
    const host = new LiveHost('s', { api, blocked: () => null, run: async () => (ran++, { turnId: 't', ok: true }), respond: () => {}, readOnly: () => null, onChange: () => {} })
    await host.tick()
    expect(ran).toBe(0)
  })

  it('offers guests only the approvals they may answer, and applies their answer', async () => {
    const info = chat()
    const { api, calls } = fakeApi(info)
    const answered: string[] = []
    const host = new LiveHost('s', { api, blocked: () => 'busy', run: async () => ({ turnId: 't', ok: true }), respond: (id, d) => answered.push(`${id} ${d}`), readOnly: () => null, onChange: () => {} })
    await host.tick()
    const req = (approvalId: string, name: string): AgentEvent => ({ kind: 'approval-request', approvalId, turnId: 't', toolUseId: 'u', name, label: `${name} step`, input: {} }) as AgentEvent
    host.onEvent(req('a1', 'Read'))
    host.onEvent(req('a2', 'Bash'))
    await new Promise((r) => setTimeout(r, 10))
    expect(calls.filter((c) => c.startsWith('offer'))).toEqual(['offer a1 Read step'])
    info.approvals[0]!.decision = 'approve'
    await host.tick()
    expect(answered).toEqual(['a1 approve'])
    // An approval answered here first is withdrawn.
    host.onEvent(req('a3', 'Grep'))
    await new Promise((r) => setTimeout(r, 10))
    host.onEvent({ kind: 'approval-resolved', turnId: 't', approvalId: 'a3', toolUseId: 'u', outcome: 'approved' } as AgentEvent)
    expect(calls).toContain('withdraw a3')
  })

  it('offers nothing when no guest may approve', async () => {
    const { api, calls } = fakeApi(chat({ participants: [{ userId: 'g', name: 'Sam', canApprove: false }] }))
    const host = new LiveHost('s', { api, blocked: () => 'x', run: async () => ({ turnId: 't', ok: true }), respond: () => {}, readOnly: () => null, onChange: () => {} })
    await host.tick()
    host.onEvent({ kind: 'approval-request', approvalId: 'a1', turnId: 't', toolUseId: 'u', name: 'Read', label: 'Read x', input: {} } as AgentEvent)
    expect(calls.filter((c) => c.startsWith('offer'))).toEqual([])
  })
})
