// Chat state as a pure reducer (no DOM, no Electron), so it can be unit-tested.
// The UI uses it to show the live timeline; the main process runs the same
// reducer over the same events to save chats.

import type { AgentEvent, AgentTask, ApprovalOutcome, ChatModes, HelperStats, ModelCost } from './types'

export type StepStatus = 'awaiting' | 'running' | 'ok' | 'error' | 'refused' | 'rejected' | 'cancelled'

export interface StepApproval {
  id: string
  state: 'pending' | ApprovalOutcome
}

export type TurnItem =
  | { type: 'text'; key: string; text: string }
  | {
      type: 'step'
      id: string
      name: string
      label: string
      input?: unknown
      status: StepStatus
      result?: string
      reason?: string
      approval?: StepApproval
      /** The input the user changed it to, when they edited it before approving. */
      editedInput?: Record<string, unknown>
      /** For a plan approval: the plan the agent proposed. */
      plan?: string
      /** A helper's step (Stage 27): the step that asked the helper, and the helper's name. */
      parent?: string
      agent?: string
      /** For a step that asked a helper: what the helper wrote along the way, and what it did. */
      notes?: string[]
      helper?: HelperStats
    }

export interface TurnSummary {
  /** This run's cost by model, when known (helpers on another model show separately). */
  models?: Record<string, ModelCost>
  durationMs: number
  numTurns: number
  inputTokens: number
  outputTokens: number
  costUsd: number
}

export interface Turn {
  id: string
  prompt: string
  items: TurnItem[]
  tasks: AgentTask[]
  status: 'running' | 'done' | 'stopped' | 'error'
  /** The chat's modes when this message was sent. */
  modes?: ChatModes
  /** Screenshots sent with this message (thumbnails only). */
  attachments?: { name: string; thumbnail: string }[]
  model?: string
  /** The agent profile's name, when the message used one (Stage 21). */
  profile?: string
  /** Files in the working folder this message created or edited (Stage 19). */
  changedFiles?: string[]
  /** Its file changes were undone. */
  undone?: boolean
  summary?: TurnSummary
  errors: string[]
  /** Stage 39: copied into a forked chat (its file changes can't be undone there). */
  fromFork?: boolean
  /** Stage 35: what the workflow decided after this step. */
  workflowNote?: { text: string; outcome: 'passed' | 'stopped' | 'skipped' | 'failed' }
}

export interface ChatState {
  turns: Turn[]
}

export type ChatAction =
  | {
      type: 'user-sent'
      turnId: string
      prompt: string
      modes?: ChatModes
      attachments?: { name: string; thumbnail: string }[]
      /** The agent profile's name, if one is used. */
      profile?: string
    }
  | { type: 'send-failed'; turnId: string; message: string }
  | { type: 'event'; event: AgentEvent }
  | { type: 'reset' }
  /** Show a saved chat. */
  | { type: 'load'; turns: Turn[] }

export const initialChat: ChatState = { turns: [] }

type Step = Extract<TurnItem, { type: 'step' }>

/** Statuses a tool result can't override: the call never ran as asked. */
const FINAL_STATUSES = new Set<StepStatus>(['refused', 'rejected', 'cancelled'])

function rejectedReason(isPlan: boolean, isNetwork: boolean, reason: string | undefined): string {
  if (isPlan) return reason ? `You asked for changes: ${reason}` : 'You didn\u2019t approve this plan.'
  if (isNetwork) return reason ? `You blocked this connection: ${reason}` : 'You blocked this connection.'
  return reason ? `You rejected this: ${reason}` : 'You rejected this.'
}

function resolvedStatus(outcome: ApprovalOutcome, name: string | undefined): StepStatus {
  if (outcome === 'rejected') return 'rejected'
  if (outcome === 'cancelled') return 'cancelled'
  // A network request has no tool result to wait for: approving it is the end of the step.
  return name === 'SandboxNetworkAccess' ? 'ok' : 'running'
}

function updateTurn(state: ChatState, turnId: string, fn: (t: Turn) => Turn): ChatState {
  let found = false
  const turns = state.turns.map((t) => {
    if (t.id !== turnId) return t
    found = true
    return fn(t)
  })
  return found ? { turns } : state
}

function upsertStep(items: TurnItem[], id: string, fn: (s: Step | undefined) => Step): TurnItem[] {
  const idx = items.findIndex((i) => i.type === 'step' && i.id === id)
  if (idx === -1) return [...items, fn(undefined)]
  const next = items.slice()
  next[idx] = fn(items[idx] as Step)
  return next
}

function applyEvent(t: Turn, e: AgentEvent): Turn {
  switch (e.kind) {
    case 'started':
      return { ...t, model: e.model ?? t.model }
    case 'text-delta':
    case 'text': {
      if (e.kind === 'text' && e.parent) {
        // A helper's message: a note on the step that asked it, not part of the answer.
        const parent = e.parent
        return { ...t, items: t.items.map((i) => (i.type === 'step' && i.id === parent ? { ...i, notes: [...(i.notes ?? []), e.text] } : i)) }
      }
      const idx = t.items.findIndex((i) => i.type === 'text' && i.key === e.blockKey)
      if (idx === -1) return { ...t, items: [...t.items, { type: 'text', key: e.blockKey, text: e.text }] }
      const items = t.items.slice()
      const cur = items[idx] as Extract<TurnItem, { type: 'text' }>
      items[idx] = { ...cur, text: e.kind === 'text' ? e.text : cur.text + e.text }
      return { ...t, items }
    }
    case 'tool-call':
      return {
        ...t,
        items: upsertStep(t.items, e.toolUseId, (s) => ({
          ...s,
          type: 'step',
          id: e.toolUseId,
          name: e.name,
          label: e.label,
          input: e.input,
          ...(e.parent ? { parent: e.parent, agent: e.agent } : {}),
          status: s?.status ?? 'running',
          result: s?.result,
          reason: s?.reason,
          approval: s?.approval,
          editedInput: s?.editedInput
        }))
      }
    case 'refused':
      return {
        ...t,
        items: upsertStep(t.items, e.toolUseId, (s) => ({
          ...s,
          type: 'step',
          id: e.toolUseId,
          name: s?.name ?? e.name,
          label: s?.label ?? e.name,
          input: s?.input,
          status: 'refused',
          reason: e.reason,
          result: s?.result
        }))
      }
    case 'approval-request':
      return {
        ...t,
        items: upsertStep(t.items, e.toolUseId, (s) => ({
          ...s,
          type: 'step',
          id: e.toolUseId,
          name: s?.name ?? e.name,
          label: s?.label ?? e.label,
          input: s?.input ?? e.input,
          status: 'awaiting',
          approval: { id: e.approvalId, state: 'pending' },
          plan: e.plan ?? s?.plan
        }))
      }
    case 'approval-resolved':
      return {
        ...t,
        items: upsertStep(t.items, e.toolUseId, (s) => ({
          ...s,
          type: 'step',
          id: e.toolUseId,
          name: s?.name ?? 'Tool',
          label: s?.label ?? 'Tool',
          // A result can arrive first if the run ended; don't move a finished step backwards.
          status: s && s.status !== 'awaiting' && s.status !== 'running' ? s.status : resolvedStatus(e.outcome, s?.name),
          approval: { id: e.approvalId, state: e.outcome },
          editedInput: e.input ?? s?.editedInput,
          reason: e.outcome === 'rejected' ? rejectedReason(s?.name === 'ExitPlanMode', s?.name === 'SandboxNetworkAccess', e.reason) : s?.reason
        }))
      }
    case 'tool-result':
      return {
        ...t,
        items: upsertStep(t.items, e.toolUseId, (s) => ({
          ...s,
          type: 'step',
          id: e.toolUseId,
          name: s?.name ?? 'Tool',
          label: s?.label ?? 'Tool',
          input: s?.input,
          ...(e.helper ? { helper: e.helper } : {}),
          status: s && FINAL_STATUSES.has(s.status) ? s.status : e.isError ? 'error' : 'ok',
          reason: s?.reason,
          result: e.text,
          approval: s?.approval,
          editedInput: s?.editedInput
        }))
      }
    case 'tasks':
      return { ...t, tasks: e.tasks }
    case 'file-changed':
      return t.changedFiles?.includes(e.path) ? t : { ...t, changedFiles: [...(t.changedFiles ?? []), e.path] }
    case 'files-undone':
      return t.changedFiles?.length ? { ...t, undone: true } : t
    case 'error':
      return { ...t, errors: [...t.errors, e.message] }
    case 'workflow-note':
      return { ...t, workflowNote: { text: e.text, outcome: e.outcome } }
    case 'done': {
      const items = t.items.map((i) =>
        i.type === 'step' && (i.status === 'running' || i.status === 'awaiting') ? { ...i, status: 'cancelled' as const } : i
      )
      const status: Turn['status'] = e.stopped ? 'stopped' : e.ok ? 'done' : 'error'
      const summary: TurnSummary | undefined =
        e.durationMs || e.numTurns
          ? {
              ...(e.modelCosts && Object.keys(e.modelCosts).length ? { models: e.modelCosts } : {}),
              durationMs: e.durationMs,
              numTurns: e.numTurns,
              inputTokens: e.inputTokens,
              outputTokens: e.outputTokens,
              costUsd: e.costUsd
            }
          : undefined
      return { ...t, items, status, summary, errors: [...t.errors, ...e.errors] }
    }
  }
}

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case 'user-sent':
      return {
        turns: [
          ...state.turns,
          {
            id: action.turnId,
            prompt: action.prompt,
            items: [],
            tasks: [],
            status: 'running',
            errors: [],
            ...(action.modes ? { modes: action.modes } : {}),
            ...(action.attachments?.length ? { attachments: action.attachments } : {}),
            ...(action.profile ? { profile: action.profile } : {})
          }
        ]
      }
    case 'send-failed':
      return updateTurn(state, action.turnId, (t) => ({ ...t, status: 'error', errors: [...t.errors, action.message] }))
    case 'event': {
      const event = action.event
      if (event.kind === 'files-undone') {
        // Undoing a message undoes every later message's changes too.
        const from = state.turns.findIndex((t) => t.id === event.turnId)
        if (from === -1) return state
        return { turns: state.turns.map((t, i) => (i >= from ? applyEvent(t, event) : t)) }
      }
      return updateTurn(state, event.turnId, (t) => applyEvent(t, event))
    }
    case 'reset':
      return initialChat
    case 'load':
      return { turns: action.turns }
  }
}

/**
 * Remove the doubled final replies that turns saved before Stage 14 contain
 * (the same text from the same message, straight after itself; see
 * EventMapper). Text repeated anywhere else is left alone.
 */
export function dropDoubledReplies(t: Turn): Turn {
  const messageOf = (key: string): string => key.slice(0, key.lastIndexOf(':'))
  const items: TurnItem[] = []
  for (const item of t.items) {
    const prev = items[items.length - 1]
    if (item.type === 'text' && prev?.type === 'text' && prev.text === item.text && messageOf(prev.key) === messageOf(item.key)) continue
    items.push(item)
  }
  return items.length === t.items.length ? t : { ...t, items }
}

/**
 * A saved turn that was still running when the app quit can't continue:
 * show it as stopped, with unfinished steps cancelled.
 */
export function settleTurn(t: Turn): Turn {
  if (t.status !== 'running') return t
  const items = t.items.map((i) =>
    i.type === 'step' && (i.status === 'running' || i.status === 'awaiting') ? { ...i, status: 'cancelled' as const } : i
  )
  return { ...t, items, status: 'stopped' }
}
