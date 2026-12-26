// Side threads, @mentions and private notes on a shared chat (Stage 43).
// People talk about a message here; the agent never sees it.

import { useCallback, useEffect, useState } from 'react'
import { threadsFor, type Discussion, type Mentionable, type SideThread, type ThreadNotification } from '@shared/threads'
import type { Turn } from '@shared/chatState'
import { errorMessage } from '../errors'

const api = window.clippy

/** How often to reload threads when live updates don't arrive. */
const POLL_MS = 20_000

function when(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
}

/** A shared chat's discussion: loaded, kept fresh, and changed through `act`. */
export function useDiscussion(sharedId: string): {
  discussion: Discussion | null
  people: Mentionable[]
  error: string | null
  act: (fn: () => Promise<Discussion>) => Promise<boolean>
  reload: () => void
} {
  const [discussion, setDiscussion] = useState<Discussion | null>(null)
  const [people, setPeople] = useState<Mentionable[]>([])
  const [error, setError] = useState<string | null>(null)
  const reload = useCallback(() => {
    void api.discussion(sharedId).then(setDiscussion, (e) => setError(errorMessage(e)))
  }, [sharedId])
  useEffect(() => {
    reload()
    void api.mentionable().then(setPeople, () => setPeople([]))
    const t = setInterval(reload, POLL_MS)
    return () => clearInterval(t)
  }, [reload])
  const act = async (fn: () => Promise<Discussion>): Promise<boolean> => {
    setError(null)
    try {
      setDiscussion(await fn())
      return true
    } catch (e) {
      setError(errorMessage(e))
      return false
    }
  }
  return { discussion, people, error, act, reload }
}

/** A text box for a comment, with @name suggestions from the team. */
function CommentBox({ people, placeholder, initial = '', onSubmit, onCancel, submitLabel }: { people: Mentionable[]; placeholder: string; initial?: string; onSubmit: (text: string) => Promise<boolean>; onCancel?: () => void; submitLabel: string }): React.JSX.Element {
  const [text, setText] = useState(initial)
  const [busy, setBusy] = useState(false)
  // The "@nam" being typed at the end, if any.
  const typing = /(?:^|\s)@([\p{L}\p{N}._-]*)$/u.exec(text)?.[1]
  const matches = typing !== undefined ? people.filter((p) => p.name.toLowerCase().includes(typing.toLowerCase())).slice(0, 6) : []
  const submit = (): void => {
    if (!text.trim() || busy) return
    setBusy(true)
    void onSubmit(text).then((ok) => {
      setBusy(false)
      if (ok) setText('')
    })
  }
  return (
    <div className="thread-compose">
      <textarea
        value={text}
        rows={2}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            submit()
          } else if (e.key === 'Escape' && onCancel) onCancel()
        }}
        aria-label={placeholder}
      />
      {matches.length > 0 && (
        <div className="mention-picks" role="listbox" aria-label="Mention someone">
          {matches.map((p) => (
            <button key={p.userId} className="link" onClick={() => setText(text.replace(/@([\p{L}\p{N}._-]*)$/u, `@${p.name} `))}>
              @{p.name}
            </button>
          ))}
        </div>
      )}
      <div className="thread-buttons">
        <button className="approve" disabled={!text.trim() || busy} onClick={submit} title="⌘Enter">
          {submitLabel}
        </button>
        {onCancel && <button onClick={onCancel}>Cancel</button>}
      </div>
    </div>
  )
}

function ThreadView({ sharedId, thread, people, act }: { sharedId: string; thread: SideThread; people: Mentionable[]; act: ReturnType<typeof useDiscussion>['act'] }): React.JSX.Element {
  const [editing, setEditing] = useState<string | null>(null)
  const [open, setOpen] = useState(!thread.resolved)
  if (!open) {
    return (
      <div className="side-thread resolved">
        <button className="link" onClick={() => setOpen(true)}>
          Resolved thread: {thread.comments[0]?.body.slice(0, 60) ?? ''}
          {(thread.comments[0]?.body.length ?? 0) > 60 ? '…' : ''} ({thread.comments.length})
        </button>
      </div>
    )
  }
  return (
    <div className={`side-thread${thread.resolved ? ' resolved' : ''}`}>
      {thread.comments.map((c) => (
        <div key={c.id} className="thread-comment">
          <div className="thread-meta">
            <strong>{c.authorName}</strong> <span className="muted">{when(c.createdAt)}{c.edited ? ' · edited' : ''}</span>
            {c.mine && editing !== c.id && (
              <>
                <button className="link inline-link" onClick={() => setEditing(c.id)}>
                  Edit
                </button>
                <button className="link inline-link danger" onClick={() => void act(() => api.removeComment(sharedId, c.id))}>
                  Delete
                </button>
              </>
            )}
          </div>
          {editing === c.id ? (
            <CommentBox
              people={people}
              initial={c.body}
              placeholder="Change your comment"
              submitLabel="Save"
              onCancel={() => setEditing(null)}
              onSubmit={async (text) => {
                const ok = await act(() => api.editComment(sharedId, c.id, text))
                if (ok) setEditing(null)
                return ok
              }}
            />
          ) : (
            <div className="thread-body">{c.body}</div>
          )}
        </div>
      ))}
      <CommentBox people={people} placeholder="Reply (@name to mention someone)" submitLabel="Reply" onSubmit={(text) => act(() => api.replyToThread(sharedId, thread.id, text))} />
      <div className="thread-actions">
        <button
          className="link"
          onClick={() =>
            void act(() => api.resolveThread(sharedId, thread.id, !thread.resolved)).then((ok) => {
              if (ok && !thread.resolved) setOpen(false)
            })
          }
        >
          {thread.resolved ? 'Reopen' : 'Resolve'}
        </button>
        {thread.canRemove && (
          <button className="link danger" onClick={() => void act(() => api.removeThread(sharedId, thread.id))}>
            Remove thread
          </button>
        )}
      </div>
    </div>
  )
}

/** Under a message of a shared chat: its threads and your note. */
export function TurnDiscussion({ sharedId, turn, state, initiallyOpen }: { sharedId: string; turn: Turn; state: ReturnType<typeof useDiscussion>; initiallyOpen?: boolean }): React.JSX.Element | null {
  const { discussion, people, act } = state
  const [open, setOpen] = useState<'threads' | 'note' | null>(initiallyOpen ? 'threads' : null)
  const [note, setNote] = useState<string | null>(null)
  useEffect(() => {
    if (initiallyOpen) setOpen('threads')
  }, [initiallyOpen])
  if (!discussion || discussion.status !== 'ready') return null
  const threads = threadsFor(discussion.threads, turn.id)
  const openCount = threads.filter((t) => !t.resolved).length
  const myNote = discussion.notes.find((n) => n.turnId === turn.id)
  return (
    <div className="turn-discussion no-print">
      <div className="discussion-links">
        <button className="link inline-link" onClick={() => setOpen(open === 'threads' ? null : 'threads')} aria-expanded={open === 'threads'}>
          {threads.length ? `Discussion (${openCount} open${threads.length > openCount ? `, ${threads.length - openCount} resolved` : ''})` : 'Discuss'}
        </button>
        {' · '}
        <button
          className="link inline-link"
          onClick={() => {
            setNote(myNote?.body ?? '')
            setOpen(open === 'note' ? null : 'note')
          }}
          aria-expanded={open === 'note'}
          title="Only you can see your notes"
        >
          {myNote ? 'My note' : 'Add a private note'}
        </button>
        {myNote && open !== 'note' && <span className="muted private-note-preview"> · {myNote.body.length > 80 ? `${myNote.body.slice(0, 80)}…` : myNote.body}</span>}
      </div>
      {open === 'threads' && (
        <div className="discussion-panel">
          <small className="muted">Only people in the team who can see this chat see this. The agent doesn’t.</small>
          {threads.map((t) => (
            <ThreadView key={t.id} sharedId={sharedId} thread={t} people={people} act={act} />
          ))}
          <CommentBox people={people} placeholder="Start a thread about this message (@name to mention someone)" submitLabel="Start thread" onSubmit={(text) => act(() => api.startThread(sharedId, turn.id, text))} />
        </div>
      )}
      {open === 'note' && (
        <div className="discussion-panel">
          <small className="muted">A private note: only you can see it.</small>
          <textarea value={note ?? ''} rows={3} onChange={(e) => setNote(e.target.value)} aria-label="Your private note" />
          <div className="thread-buttons">
            <button
              className="approve"
              onClick={() =>
                void act(() => api.saveNote(sharedId, turn.id, note ?? '')).then((ok) => {
                  if (ok) setOpen(null)
                })
              }
            >
              {note?.trim() ? 'Save note' : myNote ? 'Remove note' : 'Save note'}
            </button>
            <button onClick={() => setOpen(null)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  )
}

/** Above a shared chat: why there are no threads, or a problem. */
export function DiscussionNotice({ state }: { state: ReturnType<typeof useDiscussion> }): React.JSX.Element | null {
  if (state.error) return <p className="approval-error memory-banner" role="alert">{state.error}</p>
  if (state.discussion?.status === 'not-set-up') return <p className="muted discussion-off">Side threads and private notes: not set up (they need the Stage 43 database update, see docs/SUPABASE.md).</p>
  return null
}

/** Your mentions and replies in the team, newest first. */
export function MentionsInbox({ onOpen, onClose, onState }: { onOpen: (sharedId: string, turnId: string) => void; onClose: () => void; onState: (s: Awaited<ReturnType<typeof api.markNotificationsRead>>) => void }): React.JSX.Element {
  const [list, setList] = useState<ThreadNotification[] | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    void api.notifications().then(setList, (e) => setError(errorMessage(e)))
  }, [])
  const unread = (list ?? []).filter((n) => !n.read)
  return (
    <div className="mentions-inbox" role="dialog" aria-label="Mentions and replies">
      <div className="panel-head">
        <span className="panel-title">Mentions and replies</span>
        {unread.length > 0 && (
          <button
            className="link"
            onClick={() =>
              void api.markNotificationsRead(null).then((s) => {
                onState(s)
                setList((l) => l?.map((n) => ({ ...n, read: true })))
              })
            }
          >
            Mark all read
          </button>
        )}
        <button className="link" onClick={onClose}>
          Close
        </button>
      </div>
      {error && <p className="approval-error">{error}</p>}
      {list === undefined && <p className="panel-empty">Loading…</p>}
      {list === null && <p className="panel-empty">Not set up (the Stage 43 database update, see docs/SUPABASE.md).</p>}
      {list && list.length === 0 && <p className="panel-empty">Nothing yet. When someone @mentions you or replies in your thread, it shows here.</p>}
      {list && list.length > 0 && (
        <ul>
          {list.map((n) => (
            <li key={n.id} className={n.read ? undefined : 'unread'}>
              <button
                className="chat-item"
                onClick={() => {
                  if (!n.read) void api.markNotificationsRead([n.id]).then(onState)
                  onOpen(n.sharedId, n.turnId)
                }}
              >
                <span className="chat-title">
                  {n.actorName} {n.kind === 'mention' ? 'mentioned you' : 'replied'} in “{n.chatTitle}”
                </span>
                <span className="chat-when">
                  {n.excerpt} · {when(n.createdAt)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
