// Forking a chat (Stage 39): where to cut the SDK's transcript so the new
// chat holds a message and its whole answer. Each message the app sends uses
// the turn's id as its uuid (see session.ts), so a turn runs from its own
// user message up to the next turn's. Kept free of Electron so it can be
// tested.

export interface TranscriptMessage {
  type: 'user' | 'assistant' | 'system'
  uuid: string
  parent_tool_use_id: string | null
}

/** The uuid of the last message of the turn `turnId` (the turn after it is `nextTurnId`, if any), or null if it isn't there. */
export function forkPoint(messages: readonly TranscriptMessage[], turnId: string, nextTurnId: string | null): string | null {
  const start = messages.findIndex((m) => m.uuid === turnId)
  if (start < 0) return null
  const next = nextTurnId ? messages.findIndex((m, i) => i > start && m.uuid === nextTurnId) : -1
  const end = next < 0 ? messages.length : next
  // Helpers' own messages (inside a tool call) aren't on the main line.
  for (let i = end - 1; i > start; i--) if (messages[i]!.parent_tool_use_id === null) return messages[i]!.uuid
  return turnId
}
