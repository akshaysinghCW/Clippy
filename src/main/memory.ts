// The agent's memory: one Markdown file the agent loads in every chat. The
// user can read and edit it in the Memory panel, and the agent may edit it
// (it's the one file outside the working folder the agent can change, and
// those changes go through the usual approvals). Kept free of Electron so it
// can be unit-tested.

import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { MemoryState } from '@shared/types'

/** The most of the memory file the agent is shown; the rest is left out with a note. */
export const MAX_MEMORY_PROMPT_CHARS = 24_000
/** The largest memory file the panel will save. */
export const MAX_MEMORY_FILE_CHARS = 200_000

export class MemoryFile {
  constructor(readonly path: string) {}

  read(): MemoryState {
    if (!existsSync(this.path)) return { path: this.path, text: '', updatedAt: null }
    return { path: this.path, text: readFileSync(this.path, 'utf8'), updatedAt: statSync(this.path).mtimeMs }
  }

  /**
   * Save the user's edit. `baseUpdatedAt` is when the file was last changed
   * when the user started editing; if it has changed since (the agent edited
   * it), the save is refused so neither change is lost silently.
   */
  write(text: string, baseUpdatedAt: number | null): MemoryState {
    if (typeof text !== 'string') throw new Error('Invalid memory text.')
    if (text.length > MAX_MEMORY_FILE_CHARS) throw new Error('The memory is too long to save.')
    const current = this.read().updatedAt
    if (current !== baseUpdatedAt) {
      throw new Error('The memory file changed since you opened it (the agent may have updated it). Reload it, then make your edit again.')
    }
    mkdirSync(dirname(this.path), { recursive: true })
    const tmp = `${this.path}.tmp`
    writeFileSync(tmp, text.endsWith('\n') || text === '' ? text : `${text}\n`, { mode: 0o600 })
    renameSync(tmp, this.path)
    return this.read()
  }

  /** The system-prompt section that gives the agent its memory. */
  promptSection(): string {
    const text = this.read().text.trim()
    const shown = text.length > MAX_MEMORY_PROMPT_CHARS ? `${text.slice(0, MAX_MEMORY_PROMPT_CHARS)}\n…` : text
    return [
      '# Memory',
      `The user keeps a memory file at ${this.path}. It's loaded into every chat, so treat it as standing ` +
        'preferences and facts from the user, and follow it unless they say otherwise in this conversation.',
      'When the user asks you to remember or forget something, or to update your memory, Read that file and then ' +
        'change it with the Edit or Write tool (create it with Write if it doesn\'t exist yet). Keep it short: a ' +
        'Markdown list of notes, grouped under headings if it grows. Only record what the user wants remembered, ' +
        'never secrets or passwords.',
      text.length > MAX_MEMORY_PROMPT_CHARS
        ? `The file is longer than can be shown here; this is its first ${MAX_MEMORY_PROMPT_CHARS} characters.`
        : '',
      shown ? `Its current contents:\n<memory>\n${shown}\n</memory>` : 'The memory file is empty.'
    ]
      .filter(Boolean)
      .join('\n')
  }
}
