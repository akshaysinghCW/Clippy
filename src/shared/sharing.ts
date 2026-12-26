// Preparing chats for sharing (Stage 13). Kept free of Electron and the DOM
// so it can be unit-tested.

import type { Turn, TurnItem } from './chatState'

/** Longest step result kept in a shared turn; the rest is cut with a note. */
export const SHARED_RESULT_CHARS = 4000
/** Longest step input kept, as JSON. */
export const SHARED_INPUT_CHARS = 2000
/** A shared turn must stay under the database's 1 MB limit; this leaves room. */
export const SHARED_TURN_BYTES = 900_000
/** Longest summary put into the message box by "Continue as my own chat". */
export const CONTINUE_CHARS = 12_000

const byteLength = (s: string): number => new TextEncoder().encode(s).length

function cut(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}\n… (${text.length - max} more characters not shared)` : text
}

function capInput(input: unknown): unknown {
  if (input === undefined) return undefined
  const json = JSON.stringify(input) ?? ''
  return json.length > SHARED_INPUT_CHARS ? { note: `Input not shared in full (${json.length} characters).`, preview: json.slice(0, SHARED_INPUT_CHARS) } : input
}

/** A copy of a turn that's safe to upload: long results and inputs shortened, and always under the size limit. */
export function turnForSharing(turn: Turn): Turn {
  const items: TurnItem[] = turn.items.map((i) =>
    i.type === 'text'
      ? i
      : {
          ...i,
          input: capInput(i.input),
          editedInput: i.editedInput && (capInput(i.editedInput) as Record<string, unknown>),
          result: i.result === undefined ? undefined : cut(i.result, SHARED_RESULT_CHARS)
        }
  )
  const shared: Turn = { ...turn, items }
  if (byteLength(JSON.stringify(shared)) <= SHARED_TURN_BYTES) return shared
  // Still too big (for example, many large steps): keep only what was said and which steps ran.
  return {
    ...shared,
    attachments: shared.attachments?.slice(0, 2),
    items: items.map((i) =>
      i.type === 'text'
        ? { ...i, text: cut(i.text, 50_000) }
        : { ...i, input: undefined, editedInput: undefined, result: i.result === undefined ? undefined : '(not shared: this turn was too large)' }
    )
  }
}

/** The last part of a folder path (never the full path, which says where things are on someone's Mac). */
export function folderName(path: string): string {
  return path.split('/').filter(Boolean).pop() ?? ''
}

/**
 * The message "Continue as my own chat" types into the box: what was asked,
 * what the agent said and which steps it took. It's an ordinary message the
 * user reads, edits and sends; nothing is hidden. If it's long, the newest
 * part is kept.
 */
export function continueMessage(opts: { title: string; sharedBy: string; turns: Turn[] }): string {
  const lines: string[] = []
  for (const t of opts.turns) {
    lines.push(`They asked: ${t.prompt}`)
    for (const i of t.items) {
      if (i.type === 'text' && i.text.trim()) lines.push(`The agent said: ${i.text.trim()}`)
      else if (i.type === 'step') lines.push(`Step: ${i.label} (${i.status})`)
    }
  }
  let body = lines.join('\n')
  if (body.length > CONTINUE_CHARS) body = `(earlier part left out)\n${body.slice(body.length - CONTINUE_CHARS)}`
  const intro =
    opts.sharedBy === 'I'
      ? `I'm continuing a chat I shared with my team, "${opts.title}".`
      : `I'm continuing a chat that ${opts.sharedBy} shared with me, "${opts.title}".`
  return (
    `${intro} Here's what happened in it:\n\n` +
    `${body}\n\nNext, please: `
  )
}
