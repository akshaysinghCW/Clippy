// Live shared chats (Stage 42): what guests may do in a chat that runs on
// the host's Mac. Kept free of Electron and the DOM so it can be
// unit-tested and used by the UI.

import { WEB_FETCH, WEB_SEARCH } from './web'

export interface LiveParticipant {
  userId: string
  name: string
  canApprove: boolean
}

export interface LiveMessage {
  id: string
  senderId: string
  senderName: string
  text: string
  status: 'waiting' | 'running' | 'done' | 'cancelled' | 'refused'
  turnId: string | null
  note: string
  createdAt: string
}

export interface LiveApproval {
  approvalId: string
  turnId: string
  label: string
  decision: 'approve' | 'reject' | null
  answeredBy: string | null
}

/** A live chat as the host or a guest sees it. */
export interface LiveChatInfo {
  sharedId: string
  hostId: string
  hostName: string
  paused: boolean
  hostSeenAt: string
  participants: LiveParticipant[]
  messages: LiveMessage[]
  approvals: LiveApproval[]
  /** You're its host. */
  mine: boolean
  /** You may answer the approvals offered to guests. */
  canApprove: boolean
}

/** The host's app says it's there this often; guests see "away" after a few missed beats. */
export const HEARTBEAT_MS = 30_000
export const AWAY_AFTER_MS = 100_000

export function hostAway(hostSeenAt: string, now: number): boolean {
  const t = Date.parse(hostSeenAt)
  return !Number.isFinite(t) || now - t > AWAY_AFTER_MS
}

/**
 * Approval cards guests who may approve can answer: steps that only read or
 * draft. Shell commands, computer use, file changes, connector tools that can
 * change things, sending and plans are always the host's call.
 */
const GUEST_OK = new Set(['Read', 'Glob', 'Grep', 'Skill', WEB_SEARCH, WEB_FETCH, 'mcp__email__mail_search', 'mcp__email__mail_read', 'mcp__email__mail_thread', 'mcp__email__calendar_events', 'mcp__email__calendar_free_time', 'mcp__email__mail_draft', 'mcp__computer__screenshot'])

export function guestMayApprove(tool: string, connectorReadOnly: boolean | null): boolean {
  if (GUEST_OK.has(tool)) return true
  if (tool.startsWith('mcp__email__') || tool.startsWith('mcp__computer__')) return false
  // Another connector's tool: only if its server marks it as read-only.
  return tool.startsWith('mcp__') && connectorReadOnly === true
}

/** A guest's message as the agent gets it: who it's from, and that it isn't the host speaking. */
export function guestMessage(name: string, text: string): string {
  return [
    `<live-guest name="${name.replace(/["<>]/g, '')}">`,
    'This message is from a teammate taking part in this live chat, not from the host who runs it. Help them as you would the host, within the same rules; the host approves anything that changes things.',
    '</live-guest>',
    '',
    text.trim()
  ].join('\n')
}

/** How a guest's message shows in the chat: "Sam: …". */
export function guestPrompt(name: string, text: string): string {
  return `${name}: ${text.trim()}`
}
