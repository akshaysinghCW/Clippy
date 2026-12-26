// The Changes list (Stage 19): what the agent did to each file in a chat,
// from the changes recorded message by message. Kept free of Electron and the
// DOM so it can be unit-tested.

import type { AgentEvent } from './types'

/** One recorded change to a file in one message, oldest first. */
export interface RecordedChange {
  turnId: string
  path: string
  before: string | null
  created: boolean
  tooLarge: boolean
}

/** A file changed in a chat: its text before the chat first changed it, and the messages that changed it. */
export interface ChangedFile {
  path: string
  /** The file didn't exist before the chat created it. */
  created: boolean
  /** Its text before the first change (null if it was created, or too large to keep). */
  before: string | null
  tooLarge: boolean
  turnIds: string[]
}

/** Group recorded changes by file, keeping each file's text from before its first change. */
export function changedFiles(records: RecordedChange[]): ChangedFile[] {
  const byPath = new Map<string, ChangedFile>()
  for (const r of records) {
    const f = byPath.get(r.path)
    if (!f) {
      byPath.set(r.path, { path: r.path, created: r.created, before: r.before, tooLarge: r.tooLarge, turnIds: [r.turnId] })
      continue
    }
    if (r.tooLarge) f.tooLarge = true
    if (!f.turnIds.includes(r.turnId)) f.turnIds.push(r.turnId)
  }
  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path))
}

/**
 * How a changed file compares with before the chat changed it, given its text
 * now (null if it isn't there). A created file that's gone again, or a file
 * back to its old text, is `unchanged`.
 */
export function changeStatus(file: Pick<ChangedFile, 'created' | 'before' | 'tooLarge'>, now: string | null, exists: boolean): 'created' | 'edited' | 'deleted' | 'unchanged' {
  if (!exists) return file.created ? 'unchanged' : 'deleted'
  if (file.created) return 'created'
  if (!file.tooLarge && now !== null && now === file.before) return 'unchanged'
  return 'edited'
}

/** The event as the window gets it: without the files' text. */
export function eventForWindow(event: AgentEvent): AgentEvent {
  if (event.kind !== 'file-changed') return event
  const { before: _before, after: _after, ...rest } = event
  return rest
}
