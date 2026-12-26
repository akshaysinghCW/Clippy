// Hosting a live shared chat (Stage 42): on the host's Mac, guests' messages
// are taken one at a time and run in the chat (only while it's open here and
// the agent is free), approvals guests may answer are offered to them, and
// their answers applied. A heartbeat tells guests the host is there. Kept
// free of Electron (Supabase and the session are passed in) so it can be
// tested.

import { guestMayApprove, guestMessage, guestPrompt, HEARTBEAT_MS, type LiveChatInfo } from '@shared/liveShare'
import type { AgentEvent } from '@shared/types'

export interface LiveApi {
  liveChat(sharedId: string): Promise<LiveChatInfo | null>
  liveHeartbeat(sharedId: string, paused?: boolean): Promise<void>
  setLiveMessage(id: string, change: { status: 'waiting' | 'running' | 'done' | 'cancelled' | 'refused'; turnId?: string; note?: string }): Promise<void>
  offerLiveApproval(sharedId: string, approvalId: string, turnId: string, label: string): Promise<void>
  withdrawLiveApproval(approvalId: string): Promise<void>
}

export interface LiveHostDeps {
  api: LiveApi
  /** Why a guest's message can't run now (the chat isn't open, the agent is busy, no key…), or null. */
  blocked(): string | null
  /** Run one message in the chat: shown as `display`, sent to the agent as `forAgent`. Resolves when the run ends. */
  run(display: string, forAgent: string): Promise<{ turnId: string; ok: boolean }>
  /** Answer an approval card waiting on this Mac. */
  respond(approvalId: string, decision: 'approve' | 'reject', reason: string): void
  /** Whether a connector tool only reads (null for other tools). */
  readOnly(tool: string): boolean | null
  onChange(info: LiveChatInfo | null): void
  now?: () => number
}

export class LiveHost {
  private running = false
  private lastBeat = 0
  /** Approvals offered to guests, still waiting here. */
  private readonly offered = new Set<string>()
  info: LiveChatInfo | null = null

  constructor(
    readonly sharedId: string,
    private readonly deps: LiveHostDeps
  ) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  /** Say we're here, apply guests' answers, and run the next message if we can. */
  async tick(): Promise<void> {
    const api = this.deps.api
    if (this.now() - this.lastBeat >= HEARTBEAT_MS) {
      this.lastBeat = this.now()
      await api.liveHeartbeat(this.sharedId).catch(() => {})
    }
    this.info = await api.liveChat(this.sharedId)
    this.deps.onChange(this.info)
    if (!this.info) return
    for (const a of this.info.approvals) {
      if (a.decision && this.offered.has(a.approvalId)) {
        this.offered.delete(a.approvalId)
        try {
          this.deps.respond(a.approvalId, a.decision, a.decision === 'reject' ? 'A teammate in the live chat said no.' : '')
        } catch {
          // Already answered here.
        }
      }
    }
    if (this.running || this.info.paused) return
    const next = this.info.messages.find((m) => m.status === 'waiting')
    if (!next || this.deps.blocked()) return
    this.running = true
    try {
      await api.setLiveMessage(next.id, { status: 'running' })
      const r = await this.deps.run(guestPrompt(next.senderName, next.text), guestMessage(next.senderName, next.text))
      await api.setLiveMessage(next.id, { status: r.ok ? 'done' : 'refused', turnId: r.turnId, note: r.ok ? '' : 'The run ended with an error.' })
    } catch (err) {
      await api.setLiveMessage(next.id, { status: 'refused', note: (err as Error).message }).catch(() => {})
    } finally {
      this.running = false
    }
  }

  /** An event of the live chat's run: offer approvals guests may answer, and withdraw them once answered here. */
  onEvent(e: AgentEvent): void {
    if (e.kind === 'approval-request' && this.info?.participants.some((p) => p.canApprove) && guestMayApprove(e.name, this.deps.readOnly(e.name))) {
      this.offered.add(e.approvalId)
      void this.deps.api.offerLiveApproval(this.sharedId, e.approvalId, e.turnId, e.label).catch(() => this.offered.delete(e.approvalId))
    } else if (e.kind === 'approval-resolved' && this.offered.has(e.approvalId)) {
      this.offered.delete(e.approvalId)
      void this.deps.api.withdrawLiveApproval(e.approvalId).catch(() => {})
    }
  }
}
