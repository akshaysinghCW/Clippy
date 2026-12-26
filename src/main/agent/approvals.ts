// Pauses tool calls until the user approves, edits or rejects them.
// Kept free of Electron so it can be unit-tested.
//
// The flow: the PreToolUse hook asks `needsApproval()`; if so it returns
// "ask", the SDK calls `canUseTool`, and that calls `request()`, which emits
// an approval card and waits for `respond()` from the UI. Stopping the run
// (or its abort signal) cancels anything still waiting.

import { randomUUID } from 'node:crypto'
import type { PermissionResult, PermissionUpdate } from '@anthropic-ai/claude-agent-sdk'
import type { AgentEvent, ApprovalDecision, ApprovalMode, TaskPolicy } from '@shared/types'
import type { GuardResult } from '../folderGuard'
import { PLAN_TOOL, WRITE_TOOLS } from './modePolicy'
import { NETWORK_REQUEST, SHELL_TOOL } from './sandbox'

/** Tools that touch files. These wait for approval in "all" mode; the to-do list never does. */
export const FILE_TOOLS = new Set(['Read', 'Write', 'Edit', 'Glob', 'Grep'])

/** Tools a scheduled run may always use: they only read (or keep the agent's to-do list). */
const TASK_READ_ONLY = new Set(['Read', 'Glob', 'Grep', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet', 'Skill'])

/**
 * Whether a scheduled run must wait for the user (Stage 16). Nobody is
 * watching, so this replaces the Approvals setting: read-only tools go ahead;
 * writes, commands and connector changes go ahead only if the task allows
 * them; everything else (and anything the team says always asks) waits.
 */
export function taskNeedsApproval(
  policy: TaskPolicy,
  tool: string,
  alwaysAsk: readonly string[] = [],
  connectorReadOnly: boolean | null = null
): boolean {
  if (tool === PLAN_TOOL || tool === NETWORK_REQUEST) return true
  if (alwaysAsk.includes(connectorReadOnly === null ? tool : 'Connectors')) return true
  if (connectorReadOnly !== null) return !connectorReadOnly && !policy.allowConnectorChanges
  if (TASK_READ_ONLY.has(tool)) return false
  if (WRITE_TOOLS.has(tool)) return !policy.allowWrites
  if (tool === SHELL_TOOL) return !policy.allowShell
  return true
}

const MAX_REASON_CHARS = 2000
const MAX_INPUT_CHARS = 1_000_000

type Emit = (event: AgentEvent) => void
type Guard = (tool: string, input: unknown) => GuardResult

export interface ApprovalInfo {
  turnId: string
  toolUseId: string
  name: string
  label: string
  input: Record<string, unknown>
  /** For ExitPlanMode: the plan text the user is approving. */
  plan?: string
  /** Rules the SDK suggests for "don't ask again" (used for network hosts, for the rest of the run). */
  suggestions?: PermissionUpdate[]
  /** The helper asking (Stage 27). */
  agent?: string
}

interface Pending extends ApprovalInfo {
  approvalId: string
  finish: (result: PermissionResult, resolved: Extract<AgentEvent, { kind: 'approval-resolved' }>) => void
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}

/**
 * Check a decision that came from the UI. The UI isn't trusted, so anything
 * malformed is an error rather than a guess.
 */
export function parseDecision(raw: unknown): ApprovalDecision {
  if (!isPlainObject(raw)) throw new Error('Invalid approval decision.')
  switch (raw.behavior) {
    case 'approve':
      return { behavior: 'approve', alwaysAllow: raw.alwaysAllow === true }
    case 'edit': {
      if (!isPlainObject(raw.input)) throw new Error('The edited input must be a JSON object.')
      if (JSON.stringify(raw.input).length > MAX_INPUT_CHARS) throw new Error('The edited input is too large.')
      return { behavior: 'edit', input: raw.input }
    }
    case 'reject': {
      const reason = typeof raw.reason === 'string' ? raw.reason.trim().slice(0, MAX_REASON_CHARS) : ''
      return { behavior: 'reject', reason }
    }
    default:
      throw new Error('Invalid approval decision.')
  }
}

/** What the agent is told when the user asks for changes to its plan. */
export function planFeedbackMessage(feedback: string): string {
  return feedback
    ? `The user didn't approve this plan yet. Their feedback: ${feedback}\nRevise the plan file, then call ExitPlanMode again.`
    : "The user didn't approve this plan. Ask them what they'd like changed before proposing it again."
}

/** What the agent is told when the user rejects a call. */
export function rejectionMessage(tool: string, reason: string): string {
  return reason
    ? `The user rejected this ${tool} call. Their reason: ${reason}`
    : `The user rejected this ${tool} call without giving a reason. Don't retry it; ask the user what they want instead.`
}

export class ApprovalBroker {
  private readonly pending = new Map<string, Pending>()
  private readonly allowed = new Set<string>()

  constructor(private readonly guard: Guard) {}

  /** Tools always allowed for this chat, in the order they were allowed. */
  get alwaysAllowed(): string[] {
    return [...this.allowed]
  }

  get pendingCount(): number {
    return this.pending.size
  }

  /** True if this approval is waiting here (so the app can route an answer to the right run). */
  has(approvalId: string): boolean {
    return this.pending.has(approvalId)
  }

  /**
   * `alwaysAsk` are tools the team says always need approval (they override
   * "always allow" and approvals being off; "Connectors" covers every
   * connector tool). `connectorReadOnly` is set for connector tools: read-only
   * ones ask like reads, the rest like writes.
   */
  needsApproval(mode: ApprovalMode, tool: string, alwaysAsk: readonly string[] = [], connectorReadOnly: boolean | null = null): boolean {
    if (tool === PLAN_TOOL || tool === NETWORK_REQUEST) return true
    if (alwaysAsk.includes(connectorReadOnly === null ? tool : 'Connectors')) return true
    if (this.allowed.has(tool)) return false
    if (connectorReadOnly !== null) return mode === 'all' || (mode === 'writes' && !connectorReadOnly)
    // A shell command can change files, so it asks whenever writes do.
    if (mode === 'all') return FILE_TOOLS.has(tool) || tool === SHELL_TOOL
    if (mode === 'writes') return WRITE_TOOLS.has(tool) || tool === SHELL_TOOL
    return false
  }

  /** Show an approval card and wait for the user's answer (or for the run to stop). */
  request(info: ApprovalInfo, signal: AbortSignal, emit: Emit): Promise<PermissionResult> {
    const approvalId = randomUUID()
    const base = { kind: 'approval-resolved', turnId: info.turnId, approvalId, toolUseId: info.toolUseId } as const

    if (signal.aborted) {
      return Promise.resolve({ behavior: 'deny', message: 'The run was stopped.', interrupt: true })
    }

    return new Promise<PermissionResult>((resolve) => {
      const onAbort = (): void =>
        finish({ behavior: 'deny', message: 'The run was stopped.', interrupt: true }, { ...base, outcome: 'cancelled' })

      const finish: Pending['finish'] = (result, resolved) => {
        if (!this.pending.delete(approvalId)) return
        signal.removeEventListener('abort', onAbort)
        emit(resolved)
        resolve(result)
      }

      this.pending.set(approvalId, { ...info, approvalId, finish })
      signal.addEventListener('abort', onAbort, { once: true })
      emit({ kind: 'approval-request', approvalId, ...info })
    })
  }

  /**
   * Apply the user's answer. Throws (and leaves the request waiting) if the
   * request is unknown or an edited input fails the folder guard.
   */
  respond(approvalId: string, raw: unknown): void {
    const p = this.pending.get(approvalId)
    if (!p) throw new Error('That approval is no longer waiting.')
    const decision = parseDecision(raw)
    const base = { kind: 'approval-resolved', turnId: p.turnId, approvalId, toolUseId: p.toolUseId } as const

    if (p.name === NETWORK_REQUEST) {
      if (decision.behavior === 'edit') throw new Error('A network request can\'t be edited.')
      if (decision.behavior === 'approve') {
        // Allow this host for the rest of the run, as the SDK suggests, rather than asking per connection.
        p.finish(
          { behavior: 'allow', updatedInput: p.input, ...(p.suggestions?.length ? { updatedPermissions: p.suggestions } : {}) },
          { ...base, outcome: 'approved' }
        )
      } else {
        p.finish(
          { behavior: 'deny', message: decision.reason ? `The user blocked this connection: ${decision.reason}` : 'The user blocked this connection.' },
          { ...base, outcome: 'rejected', reason: decision.reason || undefined }
        )
      }
      return
    }

    if (p.name === PLAN_TOOL) {
      if (decision.behavior === 'edit') throw new Error('A plan can\'t be edited here. Ask for changes instead.')
      if (decision.behavior === 'approve') {
        // Leave plan mode for the rest of the run, so the agent can act on the plan.
        p.finish(
          {
            behavior: 'allow',
            updatedInput: p.input,
            updatedPermissions: [{ type: 'setMode', mode: 'default', destination: 'session' }]
          },
          { ...base, outcome: 'approved' }
        )
      } else {
        p.finish(
          { behavior: 'deny', message: planFeedbackMessage(decision.reason) },
          { ...base, outcome: 'rejected', reason: decision.reason || undefined }
        )
      }
      return
    }

    switch (decision.behavior) {
      case 'approve':
        if (decision.alwaysAllow) this.allowed.add(p.name)
        p.finish({ behavior: 'allow', updatedInput: p.input }, { ...base, outcome: 'approved' })
        return
      case 'edit': {
        const verdict = this.guard(p.name, decision.input)
        if (!verdict.ok) throw new Error(verdict.reason)
        p.finish(
          { behavior: 'allow', updatedInput: decision.input },
          { ...base, outcome: 'edited', input: decision.input }
        )
        return
      }
      case 'reject':
        p.finish(
          { behavior: 'deny', message: rejectionMessage(p.name, decision.reason) },
          { ...base, outcome: 'rejected', reason: decision.reason || undefined }
        )
        return
    }
  }

  /** Cancel everything still waiting (the run stopped or ended). */
  cancelAll(): void {
    for (const p of [...this.pending.values()]) {
      p.finish(
        { behavior: 'deny', message: 'The run was stopped.', interrupt: true },
        { kind: 'approval-resolved', turnId: p.turnId, approvalId: p.approvalId, toolUseId: p.toolUseId, outcome: 'cancelled' }
      )
    }
  }

  /** Start over for a new chat: cancel what's waiting and forget "always allow". */
  resetChat(): void {
    this.cancelAll()
    this.allowed.clear()
  }
}
