// Side threads, @mentions and private notes on shared chats (Stage 43).
// People talk about one message of a shared chat; the agent never sees it.

export interface ThreadComment {
  id: string
  authorId: string | null
  authorName: string
  body: string
  createdAt: string
  edited: boolean
  mine: boolean
}

export interface SideThread {
  id: string
  turnId: string
  resolved: boolean
  createdAt: string
  /** Who started it, the chat's owner, or the team's owner or an admin. */
  canRemove: boolean
  comments: ThreadComment[]
}

export interface PrivateNote {
  turnId: string
  body: string
  updatedAt: string
}

/** A shared chat's threads and your own notes, or why there are none. */
export interface Discussion {
  status: 'ready' | 'not-set-up'
  threads: SideThread[]
  notes: PrivateNote[]
}

export interface ThreadNotification {
  id: string
  kind: 'mention' | 'reply'
  sharedId: string
  chatTitle: string
  threadId: string
  turnId: string
  actorName: string
  excerpt: string
  read: boolean
  createdAt: string
}

export interface Mentionable {
  userId: string
  name: string
}

export const MAX_COMMENT = 8000
export const MAX_MENTIONS = 20

const norm = (s: string): string => s.toLowerCase().replace(/\s+/g, ' ').trim()

/**
 * The people a comment mentions: "@Name" for any team member, matching the
 * longest name first (so "@Ann Lee" isn't taken as "@Ann"), or the part of an
 * email before the @. Case doesn't matter. Each person once, in order.
 */
export function findMentions(body: string, people: Mentionable[]): string[] {
  const names = people
    .flatMap((p) => [p.name, p.name.includes('@') ? p.name.split('@')[0]! : ''].filter((n) => n.trim()).map((n) => ({ id: p.userId, n: norm(n) })))
    .sort((a, b) => b.n.length - a.n.length)
  const found: string[] = []
  const text = norm(body)
  for (let i = text.indexOf('@'); i !== -1; i = text.indexOf('@', i + 1)) {
    // "a@b.com" in the text isn't a mention.
    if (i > 0 && /[\p{L}\p{N}._-]/u.test(text[i - 1]!)) continue
    const rest = text.slice(i + 1)
    const hit = names.find(({ n }) => rest.startsWith(n) && !/[\p{L}\p{N}]/u.test(rest[n.length] ?? ''))
    if (hit && !found.includes(hit.id)) found.push(hit.id)
  }
  return found.slice(0, MAX_MENTIONS)
}

/** The comment as typed, checked. */
export function cleanComment(body: unknown): string {
  if (typeof body !== 'string' || !body.trim()) throw new Error('Write something first.')
  if (body.length > MAX_COMMENT) throw new Error(`Keep it under ${MAX_COMMENT.toLocaleString()} characters.`)
  return body.trim()
}

/** True if a database error means the Stage 43 update hasn't been run. */
export function threadsMissing(message: string): boolean {
  return /(side_threads|thread_comments|private_notes|notifications|start_side_thread|add_thread_comment)/.test(message) && /(does not exist|schema cache|could not find)/i.test(message)
}

/** Threads by message, open ones first, then newest. */
export function threadsFor(threads: SideThread[], turnId: string): SideThread[] {
  return threads.filter((t) => t.turnId === turnId).sort((a, b) => Number(a.resolved) - Number(b.resolved) || b.createdAt.localeCompare(a.createdAt))
}
