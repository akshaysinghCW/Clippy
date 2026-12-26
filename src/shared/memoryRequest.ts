/** The chat message "Ask the agent to update memory" sends. It's an ordinary, visible message. */
export function memoryRequest(note: string): string {
  const n = note.trim()
  return n
    ? `Please update your memory file: ${n}`
    : 'Please review this chat and update your memory file with anything worth remembering in future chats, such as my preferences. Tell me what you changed.'
}
